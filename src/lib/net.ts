import type { Color, Effect, SerializedGame } from './game/engine';

export interface RoomInfo {
  code: string;
  mode: 'dragon' | 'phoenix';
  status: 'waiting' | 'playing' | 'over';
  players: {
    red: { name: string; online: boolean } | null;
    blue: { name: string; online: boolean } | null;
  };
  you: Color | null;
  overInfo: { winner: Color | null; reason: string; draw?: boolean } | null;
  chat: { id: string; from: Color | 'system'; name: string; text: string; ts: number }[];
  styles?: { red?: string | null; blue?: string | null };
}

export type ServerMsg =
  | { t: 'init'; you: Color; pid: string; room: RoomInfo; game: SerializedGame; seq: number }
  | { t: 'state'; seq: number; mid?: string; game: SerializedGame; room: RoomInfo; effects: Effect[]; by: Color | null; you: Color }
  | { t: 'chat'; msg: { id: string; from: Color | 'system'; name: string; text: string; ts: number } }
  | { t: 'presence'; room: RoomInfo }
  | { t: 'room'; room: RoomInfo }
  | { t: 'reject'; message: string }
  | { t: 'error'; message: string }
  | { t: 'rematch_vote'; by: Color }
  | { t: 'pong'; ts: number };

const API_HOST = 'dpc.hiweny.kdns.fr';

function wsBase(): string {
  const host = location.hostname;
  if (host === API_HOST) {
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
  }
  // 本地开发、GitHub Pages 等场景：联机服务统一走 Cloudflare
  return `wss://${API_HOST}`;
}

export interface ConnectOptions {
  code: string;
  pid: string;
  name: string;
  mode: 'dragon' | 'phoenix';
  onMessage: (msg: ServerMsg) => void;
  onOpen: () => void;
  onClose: () => void;
  onError: (err: string) => void;
}

export class RoomClient {
  private ws: WebSocket | null = null;
  private opts: ConnectOptions;
  private heartbeat: number | null = null;
  private retries = 0;
  private closedByUser = false;
  state: 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed' = 'idle';

  constructor(opts: ConnectOptions) {
    this.opts = opts;
  }

  connect() {
    this.closedByUser = false;
    this.state = 'connecting';
    const url = `${wsBase()}/ws?code=${encodeURIComponent(this.opts.code)}&pid=${encodeURIComponent(
      this.opts.pid,
    )}&name=${encodeURIComponent(this.opts.name)}&mode=${this.opts.mode}`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.opts.onError('无法建立连接');
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.state = 'open';
      this.retries = 0;
      this.opts.onOpen();
      this.startHeartbeat();
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as ServerMsg;
        this.opts.onMessage(msg);
      } catch {
        /* ignore */
      }
    };

    ws.onclose = () => {
      this.stopHeartbeat();
      if (this.closedByUser) {
        this.state = 'closed';
        this.opts.onClose();
        return;
      }
      if (this.retries < 6) {
        this.state = 'reconnecting';
        const delay = Math.min(800 * Math.pow(1.6, this.retries), 8000);
        this.retries++;
        setTimeout(() => this.connect(), delay);
        this.opts.onClose();
      } else {
        this.state = 'closed';
        this.opts.onClose();
      }
    };

    ws.onerror = () => {
      /* onclose 会接着触发 */
    };
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeat = window.setInterval(() => this.send({ t: 'ping' }), 25000);
  }

  private stopHeartbeat() {
    if (this.heartbeat !== null) {
      clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
  }

  send(obj: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  close() {
    this.closedByUser = true;
    this.stopHeartbeat();
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
  }
}

export async function fetchNewCode(): Promise<string> {
  try {
    const res = await fetch(`https://${API_HOST}/api/newcode`);
    const data = await res.json();
    if (data?.code) return data.code;
  } catch {
    /* ignore */
  }
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}
