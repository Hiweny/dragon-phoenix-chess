/**
 * 龙凤棋 · 联机房间（Cloudflare Durable Object）
 * 服务端权威：所有走子/吃子都由服务端引擎校验，客户端只发送意图。
 */
import { Game, type SerializedGame } from '../src/lib/game/engine';
import { ASSETS } from './assets.generated';

function buildAssetResponse(pathname: string): Response | null {
  let key = pathname;
  let a = ASSETS[key];
  if (!a) {
    if (pathname === '/' || !pathname.includes('.')) {
      key = '/index.html';
      a = ASSETS[key];
    }
  }
  if (!a) return null;
  const bin = Uint8Array.from(atob(a.b), (c) => c.charCodeAt(0));
  const isHtml = a.t.startsWith('text/html');
  return new Response(bin, {
    headers: {
      'content-type': a.t,
      'cache-control': isHtml ? 'public, max-age=60, must-revalidate' : 'public, max-age=31536000, immutable',
    },
  });
}

async function serveAsset(pathname: string, ctx: any): Promise<Response> {
  // 边缘缓存：HTML 等静态资源命中缓存后 TTFB 极低
  const cache = (globalThis as any).caches?.default;
  const key = new Request('https://asset.local' + pathname, { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) return hit;
    } catch {
      /* ignore */
    }
  }
  const res = buildAssetResponse(pathname);
  if (!res) return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  if (cache) {
    try {
      ctx.waitUntil(cache.put(key, res.clone()));
    } catch {
      /* ignore */
    }
  }
  return res;
}

export type Color = 'red' | 'blue';
export type Mode = 'dragon' | 'phoenix';

export interface PlayerInfo {
  id: string;
  name: string;
  joinedAt: number;
  online: boolean;
}

export interface ChatMsg {
  id: string;
  from: 'red' | 'blue' | 'system';
  name: string;
  text: string;
  ts: number;
}

interface RoomData {
  code: string;
  mode: Mode;
  createdAt: number;
  players: { red?: PlayerInfo; blue?: PlayerInfo };
  game: SerializedGame | null;
  status: 'waiting' | 'playing' | 'over';
  chat: ChatMsg[];
  rematch: { red?: boolean; blue?: boolean };
  seq: number;
  overInfo?: { winner: Color | null; reason: string; draw?: boolean } | null;
  /** 双方各自选择的棋子样式（key 来自客户端允许列表） */
  styles?: { red?: string | null; blue?: string | null };
}

const MAX_CHAT = 60;

const other = (c: Color): Color => (c === 'red' ? 'blue' : 'red');

function cleanName(v: unknown, fallback = '无名棋客'): string {
  const s = typeof v === 'string' ? v.trim().slice(0, 16) : '';
  return s || fallback;
}

function randomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export class Room {
  private state: any;
  private env: any;
  private data: RoomData | null = null;

  constructor(state: any, env: any) {
    this.state = state;
    this.env = env;
    this.state.blockConcurrencyWhile(async () => {
      this.data = (await this.state.storage.get('room')) || null;
    });
  }

  private async ensure(code: string, mode: Mode): Promise<RoomData> {
    if (this.data) return this.data;
    const saved = await this.state.storage.get('room');
    if (saved) {
      this.data = saved as RoomData;
      return this.data;
    }
    const g = new Game(mode);
    this.data = {
      code,
      mode,
      createdAt: Date.now(),
      players: {},
      game: g.serialize(),
      status: 'waiting',
      chat: [],
      rematch: {},
      seq: 0,
      overInfo: null,
      styles: { red: null, blue: null },
    };
    await this.persist();
    return this.data;
  }

  private async persist() {
    if (this.data) await this.state.storage.put('room', this.data);
  }

  private engine(): Game {
    const g = new Game(this.data!.mode);
    g.load(this.data!.game!);
    return g;
  }

  private saveEngine(g: Game) {
    this.data!.game = g.serialize();
    this.data!.seq++;
    if (g.getPhase() === 'gameover') {
      this.data!.status = 'over';
      this.data!.overInfo = { winner: g.winner, reason: 'normal', draw: g.draw };
    }
  }

  private publicRoom(you?: Color) {
    const d = this.data!;
    return {
      code: d.code,
      mode: d.mode,
      status: d.status,
      players: {
        red: d.players.red ? { name: d.players.red.name, online: d.players.red.online } : null,
        blue: d.players.blue ? { name: d.players.blue.name, online: d.players.blue.online } : null,
      },
      you: you ?? null,
      overInfo: d.overInfo ?? null,
      chat: d.chat,
      styles: d.styles || { red: null, blue: null },
    };
  }

  private send(ws: any, obj: unknown) {
    try {
      ws.send(JSON.stringify(obj));
    } catch {
      /* ignore */
    }
  }

  /** 房间信息必须按每个 ws 自己的颜色发送（否则 you 会变成 null） */
  private broadcastRoom(kind: 'room' | 'presence') {
    for (const ws of this.state.getWebSockets()) {
      const you = this.colorOf(ws);
      this.send(ws, { t: kind, room: this.publicRoom(you ?? undefined) });
    }
  }

  private broadcast(obj: unknown, except?: any) {
    for (const ws of this.state.getWebSockets()) {
      if (ws === except) continue;
      this.send(ws, obj);
    }
  }

  private broadcastState(effects: unknown[] = [], by: Color | null = null, mid = '') {
    const payload = {
      t: 'state',
      seq: this.data!.seq,
      mid,
      game: this.data!.game,
      room: this.publicRoom(),
      effects,
      by,
    };
    for (const ws of this.state.getWebSockets()) {
      const att = ws.deserializeAttachment ? ws.deserializeAttachment() : null;
      const you = att?.color ?? null;
      this.send(ws, { ...payload, room: this.publicRoom(you), you });
    }
  }

  private findFreeColor(): Color | null {
    const d = this.data!;
    if (!d.players.red) return 'red';
    if (!d.players.blue) return 'blue';
    return null;
  }

  private colorOf(ws: any): Color | null {
    const att = ws.deserializeAttachment ? ws.deserializeAttachment() : null;
    return att?.color ?? null;
  }

  private playerOf(color: Color) {
    return this.data!.players[color];
  }

  async fetch(request: Request): Promise<Response> {
    try {
      return await this._fetch(request);
    } catch (e: any) {
      return new Response('DO_ERR: ' + (e && (e.stack || e.message) || e), {
        status: 500,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
  }

  async _fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const code = (url.searchParams.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const mode: Mode = url.searchParams.get('mode') === 'dragon' ? 'dragon' : 'phoenix';
    const pid = (url.searchParams.get('pid') || '').slice(0, 40) || `p_${Math.random().toString(36).slice(2, 10)}`;
    const name = cleanName(url.searchParams.get('name'));

    if (url.pathname === '/info') {
      const d = await this.ensure(code || 'AAAA', mode);
      return new Response(JSON.stringify({ ok: true, room: this.publicRoom() }), {
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    const upgrade = request.headers.get('Upgrade');
    if (upgrade !== 'websocket') {
      return new Response('expected websocket', { status: 426 });
    }

    const d = await this.ensure(code || randomCode(), mode);

    // 重连：同一个 pid 恢复原颜色；否则分配空位
    let color: Color | null = null;
    for (const c of ['red', 'blue'] as Color[]) {
      const p = d.players[c];
      if (p && p.id === pid) color = c;
    }
    if (!color) color = this.findFreeColor();
    if (!color) {
      return new Response(
        JSON.stringify({ t: 'error', message: '房间已满（2/2）' }),
        { status: 409, headers: { 'content-type': 'application/json; charset=utf-8' } },
      );
    }

    // 顶掉旧连接
    for (const ws of this.state.getWebSockets()) {
      const att = ws.deserializeAttachment ? ws.deserializeAttachment() : null;
      if (att?.pid === pid) {
        try {
          ws.close(4001, 'replaced');
        } catch {
          /* ignore */
        }
      }
    }

    d.players[color] = { id: pid, name, joinedAt: Date.now(), online: true };
    if (d.status === 'waiting' && d.players.red && d.players.blue) {
      d.status = 'playing';
      this.pushSystem(`${d.players.red.name} 对 ${d.players.blue.name}，对局开始`);
    }
    await this.persist();

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ pid, color, name });

    this.send(server, {
      t: 'init',
      you: color,
      pid,
      room: this.publicRoom(color),
      game: d.game,
      seq: d.seq,
    });
    this.broadcastState([], null);
    return new Response(null, { status: 101, webSocket: client });
  }

  private pushSystem(text: string) {
    const d = this.data!;
    d.chat = [...d.chat, { id: `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, from: 'system', name: '系统', text, ts: Date.now() }].slice(-MAX_CHAT);
  }

  async webSocketMessage(ws: any, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string') return;
    let msg: any;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!this.data) await this.ensure('', 'phoenix');
    const color = this.colorOf(ws);

    if (msg.t === 'ping') {
      this.send(ws, { t: 'pong', ts: Date.now() });
      return;
    }

    if (!color) {
      this.send(ws, { t: 'error', message: '你不在这个房间中' });
      return;
    }

    if (msg.t === 'sync') {
      this.send(ws, { t: 'init', you: color, room: this.publicRoom(color), game: this.data!.game, seq: this.data!.seq });
      return;
    }

    if (msg.t === 'style') {
      const okStyles: Record<Color, string[]> = {
        red: ['star', 'sun', 'apple', 'gothic', 'bone'],
        blue: ['star', 'moon', 'orbit', 'rose', 'burst'],
      };
      const key = String(msg.style || '');
      if (!okStyles[color].includes(key)) return;
      if (!this.data!.styles) this.data!.styles = { red: null, blue: null };
      this.data!.styles[color] = key;
      this.broadcastRoom('presence');
      await this.persist();
      return;
    }

    if (msg.t === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 200);
      if (!text) return;
      const d = this.data!;
      const m: ChatMsg = {
        id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        from: color,
        name: d.players[color]?.name || '棋客',
        text,
        ts: Date.now(),
      };
      d.chat = [...d.chat, m].slice(-MAX_CHAT);
      this.broadcast({ t: 'chat', msg: m });
      await this.persist();
      return;
    }

    if (msg.t === 'resign') {
      if (this.data!.status === 'over') return;
      const g = this.engine();
      g.winner = other(color);
      g.phase = 'gameover';
      g.draw = false;
      this.saveEngine(g);
      this.data!.overInfo = { winner: other(color), reason: 'resign' };
      this.pushSystem(`${this.data!.players[color]?.name || '对手'} 认输`);
      await this.persist();
      this.broadcastState([{ type: 'win', color: other(color), text: '认输' }], color);
      this.broadcastRoom('room');
      return;
    }

    if (msg.t === 'rematch') {
      const d = this.data!;
      d.rematch[color] = true;
      const both = d.rematch.red && d.rematch.blue;
      if (both) {
        const g = new Game(d.mode);
        d.game = g.serialize();
        d.status = 'playing';
        d.overInfo = null;
        d.rematch = {};
        d.seq++;
        this.pushSystem('双方重新开局');
        await this.persist();
        this.broadcastState([{ type: 'rematch' }], null);
      } else {
        await this.persist();
        this.broadcast({ t: 'rematch_vote', by: color });
      }
      return;
    }

    if (msg.t === 'leave') {
      const d = this.data!;
      if (d.players[color] && d.players[color].id === (ws.deserializeAttachment?.()?.pid ?? '')) {
        d.players[color] = undefined;
      }
      if (d.status === 'playing') {
        const g = this.engine();
        g.winner = other(color);
        g.phase = 'gameover';
        this.saveEngine(g);
        d.overInfo = { winner: other(color), reason: 'leave' };
      }
      await this.persist();
      this.broadcastState([], null);
      try {
        ws.close(1000, 'leave');
      } catch {
        /* ignore */
      }
      return;
    }

    if (msg.t === 'move') {
      const d = this.data!;
      if (d.status === 'over') {
        this.send(ws, { t: 'error', message: '对局已结束' });
        return;
      }
      if (!d.players.red || !d.players.blue) {
        this.send(ws, { t: 'error', message: '等待对手加入' });
        return;
      }
      const g = this.engine();
      if (g.getCurrent() !== color) {
        this.send(ws, { t: 'error', message: '还没轮到你' });
        return;
      }
      const mv = msg.move || {};
      let res;
      if (mv.type === 'place') res = g.placeAt(String(mv.node));
      else if (mv.type === 'move') res = g.moveFrom(String(mv.from), String(mv.to));
      else if (mv.type === 'select') res = g.click(String(mv.node));
      else if (mv.type === 'eat') {
        // 成凤吃两颗普通子时一次提交，省掉一次往返
        const n1 = String(mv.node);
        const n2 = mv.node2 ? String(mv.node2) : null;
        let r = g.eatAt(n1);
        let fx = [...(r.effects || [])];
        if (r.ok && n2) {
          const r2 = g.eatAt(n2);
          if (r2.ok) {
            fx = fx.concat(r2.effects || []);
            r = r2;
          }
        }
        res = { ...r, effects: fx };
      }
      else if (mv.type === 'skipEat') res = g.skipEat();
      else {
        this.send(ws, { t: 'error', message: '未知操作' });
        return;
      }
      if (!res.ok) {
        this.send(ws, { t: 'reject', message: res.message, effects: res.effects });
        return;
      }
      this.data!.game = g.serialize();
      this.data!.seq++;
      if (g.getPhase() === 'gameover') {
        this.data!.status = 'over';
        this.data!.overInfo = { winner: g.winner, reason: 'normal', draw: g.draw };
        this.pushSystem(g.draw ? '和棋' : `${g.winner === 'red' ? '粉方' : '蓝方'}获胜`);
      }
      // 先广播再落盘：避免 DO storage 写入把落子延迟推高
      this.broadcastState(res.effects, color, String(msg.mid || ''));
      await this.persist();
      if (res.kind === 'select' || res.kind === 'deselect') {
        // 选择只影响本人，附带一个轻量提示
      }
      return;
    }
  }

  async webSocketClose(ws: any, code: number, reason: string, wasClean: boolean) {
    try {
      ws.close(code, reason);
    } catch {
      /* ignore */
    }
    const att = ws.deserializeAttachment ? ws.deserializeAttachment() : null;
    const color = att?.color as Color | undefined;
    if (!color || !this.data) return;
    // 仅当没有同色的其他连接时标记离线
    let stillOnline = false;
    for (const other of this.state.getWebSockets()) {
      const a = other.deserializeAttachment ? other.deserializeAttachment() : null;
      if (a?.pid === att.pid) stillOnline = true;
    }
    if (!stillOnline && this.data.players[color]?.id === att.pid) {
      this.data.players[color]!.online = false;
      await this.persist();
      this.broadcastRoom('presence');
    }
  }

  async webSocketError(ws: any) {
    try {
      ws.close(1011, 'error');
    } catch {
      /* ignore */
    }
  }
}

export default {
  async fetch(request: Request, env: any, ctx: any): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/ws') {
      const code = (url.searchParams.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (!code) {
        return new Response(JSON.stringify({ t: 'error', message: '缺少房间码' }), {
          status: 400,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        });
      }
      const id = env.ROOMS.idFromName(code);
      const stub = env.ROOMS.get(id);
      return stub.fetch(request);
    }
    if (url.pathname === '/api/health') {
      return new Response(JSON.stringify({ ok: true, ts: Date.now() }), {
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }
    if (url.pathname === '/api/newcode') {
      return new Response(JSON.stringify({ ok: true, code: randomCode() }), {
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }
    return serveAsset(url.pathname, ctx);
  },
};
