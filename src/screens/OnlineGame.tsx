import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Game, type Color, type Effect, type Mode } from '../lib/game/engine';
import { Board } from '../components/Board';
import { ChatBox, type ChatMsg } from '../components/ChatBox';
import type { Settings } from '../lib/store';
import { getPlayerId } from '../lib/store';
import { sound } from '../lib/sound';
import { RoomClient, fetchNewCode, type RoomInfo, type ServerMsg } from '../lib/net';
import type { FxItem } from '../components/Effects';
import { X, Copy, Check, LogIn, Plus, Flag, MessageSquare, RefreshCw, WifiOff, Palette, Link2, KeyRound } from '../components/icons';
import { HandDots } from '../components/HandDots';
import { StylePicker } from '../components/Pieces';

let fxId = 1;

interface Props {
  mode: Mode;
  settings: Settings;
  toast: (s: string) => void;
  onExit: () => void;
  onUpdate: (patch: Partial<Settings>) => void;
  onRules: () => void;
}

type Stage = 'lobby' | 'connecting' | 'room';

export function OnlineGame({ mode, settings, toast, onExit, onUpdate, onRules }: Props) {
  const [stage, setStage] = useState<Stage>('lobby');
  const [name, setName] = useState(settings.playerName || '');
  const [joinCode, setJoinCode] = useState('');
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [fx, setFx] = useState<FxItem[]>([]);
  const [connState, setConnState] = useState<'idle' | 'connecting' | 'open' | 'closed'>('idle');
  const [chatOpen, setChatOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [unread, setUnread] = useState(0);
  const [look, setLook] = useState(false);
  const chatOpenRef = useRef(false);
  const [result, setResult] = useState<{ winner: Color | null; draw: boolean; reason: string } | null>(null);
  const [, force] = useState(0);
  const rerender = () => force((v) => v + 1);

  /** 合并本地乐观聊天（tmp_ 前缀）与服务端房间状态 */
  const mergeRoom = useCallback((prev: RoomInfo | null, next: RoomInfo): RoomInfo => {
    if (!prev) return next;
    const tmps = prev.chat.filter((c) => c.id.startsWith('tmp_') && Date.now() - c.ts < 30000);
    if (!tmps.length) return next;
    const keep = tmps.filter((t) => !next.chat.some((c) => c.text === t.text && c.from === t.from));
    return keep.length ? { ...next, chat: [...next.chat, ...keep] } : next;
  }, []);

  const clientRef = useRef<RoomClient | null>(null);
  const gameRef = useRef<Game | null>(null);
  const selRef = useRef<string | null>(null);
  const roomRef = useRef<RoomInfo | null>(null);
  const pidRef = useRef(getPlayerId());
  const lastSeqRef = useRef(0);
  const pendingRef = useRef<Map<string, number>>(new Map());
  /** 成凤吃两颗：本地先选中第一颗（不提交） */
  const pickRef = useRef<string | null>(null);

  /** 统一的特效 / 音效播放入口 */
  const playEffects = useCallback((effects: Effect[] | undefined, me: Color | null) => {
    const items: FxItem[] = [];
    let k = 0;
    const later = (ms: number, fn: () => void) => (ms ? setTimeout(fn, ms) : fn());
    for (const e of effects || []) {
      if ((e.type === 'dragon' || e.type === 'phoenix') && e.lines?.length) {
        const d = k * 360;
        for (const line of e.lines) items.push({ id: fxId++, kind: e.type, line, color: e.color || 'red', delay: d });
        later(d, () => sound.play(e.type as 'dragon' | 'phoenix'));
        k++;
        continue;
      }
      if (e.type === 'place') sound.play(me && e.color === me ? 'place' : 'placeOpp');
      if (e.type === 'move') sound.play('move');
      if (e.type === 'capture') sound.play('capture');
      if (e.type === 'win') sound.play(e.color === me ? 'win' : 'lose');
    }
    if (items.length) setFx((prev) => [...prev, ...items]);
  }, []);

  /** 本地先落子（乐观渲染），服务端确认后再对齐 */
  const applyLocal = useCallback(
    (mv: { type: 'place' | 'move' | 'eat'; node?: string; node2?: string; from?: string; to?: string }): string | null => {
      const gg = gameRef.current;
      const r = roomRef.current;
      if (!gg || !r) return null;
      const g2 = gg.clone();
      let res;
      if (mv.type === 'place') res = g2.placeAt(mv.node!);
      else if (mv.type === 'move') res = g2.moveFrom(mv.from!, mv.to!);
      else if (mv.node2) {
        const r1 = g2.eatAt(mv.node!);
        const r2 = r1.ok ? g2.eatAt(mv.node2) : r1;
        res = r2.ok ? { ...r2, effects: [...(r1.effects || []), ...(r2.effects || [])] } : r1;
      } else res = g2.eatAt(mv.node!);
      if (!res.ok) {
        sound.play('error');
        toast(res.message || '无效走法');
        return null;
      }
      g2.selected = null;
      selRef.current = null;
      gameRef.current = g2;
      setGame(g2);
      const mid = 'm' + Math.random().toString(36).slice(2, 9);
      pendingRef.current.set(mid, Date.now());
      // 吃子的"选中/切换"瞬间缺少音效，这里补上反馈
      if (res.kind === 'select') sound.play('select');
      playEffects(res.effects, r.you);
      return mid;
    },
    [toast, playEffects],
  );

  const handleMsg = useCallback((msg: ServerMsg) => {
    switch (msg.t) {
      case 'init': {
        const g = new Game(msg.room.mode);
        g.load(msg.game);
        gameRef.current = g;
        setGame(g);
        setRoom(msg.room);
        roomRef.current = msg.room;
        selRef.current = null;
        lastSeqRef.current = (msg as any).seq ?? 0;
        pendingRef.current.clear();
        setStage('room');
        setResult(
          msg.room.overInfo
            ? { winner: msg.room.overInfo.winner, draw: !!msg.room.overInfo.draw, reason: msg.room.overInfo.reason }
            : null,
        );
        sound.play('join');
        break;
      }
      case 'state': {
        const seq = msg.seq ?? 0;
        setRoom((r) => mergeRoom(r, msg.room));
        roomRef.current = msg.room;
        // 乱序旧包直接丢弃
        if (seq < lastSeqRef.current) break;
        // 超时未确认的动作自动清理，避免永久卡住
        const nowTs = Date.now();
        for (const [k, ts] of pendingRef.current) if (nowTs - ts > 5000) pendingRef.current.delete(k);
        // 服务端已确认我的某个动作
        if (msg.mid && pendingRef.current.has(msg.mid)) pendingRef.current.delete(msg.mid);
        // 还有自己的动作在途 → 先不应用权威状态，避免棋子回跳闪烁
        if (pendingRef.current.size > 0) break;
        lastSeqRef.current = seq;
        if (msg.game.phase !== 'eating') pickRef.current = null;
        const g = gameRef.current || new Game(msg.room.mode);
        g.load(msg.game);
        g.selected = selRef.current;
        gameRef.current = g;
        setGame(g);
        // 自己刚提交的动作本地已即时播放过，避免二次音效/特效
        if (msg.by !== msg.you) playEffects(msg.effects, msg.you ?? null);
        if (msg.room.status === 'over' && msg.room.overInfo) {
          setResult({ winner: msg.room.overInfo.winner, draw: !!msg.room.overInfo.draw, reason: msg.room.overInfo.reason });
        } else {
          setResult(null);
        }
        break;
      }
      case 'chat':
        setRoom((r) => {
          if (!r) return r;
          if (r.you && msg.msg.from === r.you) {
            const idx = r.chat.findIndex((c) => c.id.startsWith('tmp_') && c.text === msg.msg.text);
            if (idx >= 0) {
              const chat = r.chat.slice();
              chat[idx] = msg.msg;
              return { ...r, chat };
            }
          }
          return { ...r, chat: [...r.chat, msg.msg] };
        });
        if (msg.msg.from !== 'system' && msg.msg.from !== roomRef.current?.you) {
          sound.play('select');
          if (!chatOpenRef.current) setUnread((u) => u + 1);
        }
        break;
      case 'presence':
      case 'room':
        setRoom((r) => mergeRoom(r, msg.room));
        roomRef.current = msg.room;
        break;
      case 'reject':
        sound.play('error');
        toast(msg.message);
        // 本地乐观可能已生效，向服务端取一次权威状态
        if (pendingRef.current.size > 0) {
          pendingRef.current.clear();
          clientRef.current?.send({ t: 'sync' });
        }
        break;
      case 'error':
        toast(msg.message);
        break;
      case 'rematch_vote':
        toast('对手请求再来一局');
        break;
      default:
        break;
    }
    rerender();
  }, [toast, playEffects]);

  const connect = useCallback(
    (code: string) => {
      clientRef.current?.close();
      setStage('connecting');
      setConnState('connecting');
      const cli = new RoomClient({
        code: code.toUpperCase(),
        pid: pidRef.current,
        name: name.trim() || '棋客',
        mode,
        onMessage: handleMsg,
        onOpen: () => {
          setConnState('open');
        },
        onClose: () => setConnState('closed'),
        onError: (e) => toast(e),
      });
      clientRef.current = cli;
      cli.connect();
    },
    [name, mode, handleMsg, toast],
  );

  const createRoom = useCallback(async () => {
    sound.init();
    const code = await fetchNewCode();
    connect(code);
  }, [connect]);

  const joinRoom = useCallback(() => {
    const c = joinCode.trim().toUpperCase();
    if (c.length < 4) {
      toast('请输入房间码');
      return;
    }
    sound.init();
    connect(c);
  }, [joinCode, connect, toast]);

  useEffect(() => {
    return () => {
      clientRef.current?.close();
    };
  }, []);

  const autoJoinRef = useRef(false);
  useEffect(() => {
    if (autoJoinRef.current) return;
    const q = new URLSearchParams(location.search).get('room');
    if (q && q.length >= 4) {
      autoJoinRef.current = true;
      setJoinCode(q.toUpperCase());
      connect(q.toUpperCase());
    }
  }, [connect]);

  const styleSentRef = useRef(false);
  useEffect(() => {
    if (stage !== 'room' || !room?.you || styleSentRef.current) return;
    styleSentRef.current = true;
    const mine = room.you === 'red' ? settings.redPiece : settings.bluePiece;
    clientRef.current?.send({ t: 'style', style: mine });
  }, [stage, room?.you, settings.redPiece, settings.bluePiece]);

  const you = room?.you ?? null;
  const myPieceStyle = you === 'red' ? room?.styles?.red || settings.redPiece : room?.styles?.blue || settings.bluePiece;
  const g = game;
  const myTurn = !!(g && you && g.current === you && g.phase !== 'gameover');

  const handleNode = useCallback(
    (id: string) => {
      const gg = gameRef.current;
      const r = roomRef.current;
      if (!gg || !r || !r.you) return;
      if (gg.phase === 'gameover' || r.status !== 'playing') return;
      if (gg.current !== r.you) {
        toast('还没轮到你');
        return;
      }
      if (gg.phase === 'moving') {
        const sel = selRef.current;
        if (!sel) {
          if (gg.board.get(id) !== r.you) return;
          const tos = (gg.geom.adj[id] || []).filter((t) => !gg.board.get(t));
          if (!tos.length) {
            toast('该棋子无处可走');
            return;
          }
          selRef.current = id;
          gg.selected = id;
          sound.play('select');
          rerender();
          return;
        }
        if (id === sel) {
          selRef.current = null;
          gg.selected = null;
          rerender();
          return;
        }
        if (gg.board.get(id) === r.you) {
          selRef.current = id;
          gg.selected = id;
          sound.play('select');
          rerender();
          return;
        }
        if (!(gg.geom.adj[sel] || []).includes(id) || gg.board.get(id)) {
          sound.play('error');
          toast('只能移动到相邻空位');
          return;
        }
        selRef.current = null;
        gg.selected = null;
        const midMove = applyLocal({ type: 'move', from: sel, to: id });
        if (!midMove) return;
        clientRef.current?.send({ t: 'move', mid: midMove, move: { type: 'move', from: sel, to: id } });
        return;
      }
      if (gg.phase === 'eating') {
        if (!gg.getEatTargets().includes(id)) {
          sound.play('error');
          toast('这颗棋子不能吃');
          return;
        }
        const pick = pickRef.current;
        if (pick === id) {
          pickRef.current = null;
          sound.play('click');
          rerender();
          return;
        }
        // 先用本地副本试吃：返回 select 说明只是"选中第一颗"，无需惊动服务端
        if (!pick) {
          const probe = gg.clone();
          const pr = probe.eatAt(id);
          if (pr.ok && pr.kind === 'select') {
            pickRef.current = id;
            sound.play('select');
            rerender();
            return;
          }
          pickRef.current = null;
          const midEat = applyLocal({ type: 'eat', node: id });
          if (!midEat) return;
          clientRef.current?.send({ t: 'move', mid: midEat, move: { type: 'eat', node: id } });
          return;
        }
        // 已选第一颗：第二颗（或改吃龙子）
        const role = gg.getPieces().find((p) => p.node === id)?.role;
        pickRef.current = null;
        if (role === 'dragon') {
          const midD = applyLocal({ type: 'eat', node: id });
          if (!midD) return;
          clientRef.current?.send({ t: 'move', mid: midD, move: { type: 'eat', node: id } });
          return;
        }
        const mid2 = applyLocal({ type: 'eat', node: pick, node2: id });
        if (!mid2) return;
        clientRef.current?.send({ t: 'move', mid: mid2, move: { type: 'eat', node: pick, node2: id } });
        return;
      }
      const midPlace = applyLocal({ type: 'place', node: id });
      if (!midPlace) return;
      clientRef.current?.send({ t: 'move', mid: midPlace, move: { type: 'place', node: id } });
    },
    [toast, applyLocal],
  );

  const sendChat = useCallback((text: string) => {
    const r = roomRef.current;
    if (r?.you) {
      const tmp = {
        id: 'tmp_' + Date.now() + Math.random().toString(36).slice(2, 5),
        from: r.you,
        name: r.players[r.you]?.name || '我',
        text,
        ts: Date.now(),
      };
      setRoom((prev) => (prev ? { ...prev, chat: [...prev.chat, tmp] } : prev));
    }
    clientRef.current?.send({ t: 'chat', text });
  }, []);

  const resign = useCallback(() => {
    clientRef.current?.send({ t: 'resign' });
  }, []);

  const rematch = useCallback(() => {
    clientRef.current?.send({ t: 'rematch' });
    setResult(null);
  }, []);

  const copyCode = useCallback(async () => {
    if (!room) return;
    const shareUrl = `${location.origin}${location.pathname}?room=${room.code}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      toast('邀请链接已复制');
    } catch {
      try {
        await navigator.clipboard.writeText(room.code);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch {
        toast(`房间码：${room.code}`);
      }
    }
  }, [room, toast]);

  const copyRoomCode = useCallback(async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      toast('房间码已复制');
    } catch {
      toast(`房间码：${room.code}`);
    }
  }, [room, toast]);

  const openChat = useCallback(() => {
    setChatOpen(true);
    chatOpenRef.current = true;
    setUnread(0);
  }, []);
  const closeChat = useCallback(() => {
    setChatOpen(false);
    chatOpenRef.current = false;
  }, []);

  const messages: ChatMsg[] = useMemo(() => {
    if (!room) return [];
    return room.chat.map((c) => {
      const d = new Date(c.ts || Date.now());
      const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      if (c.from === 'system') return { id: c.id, role: 'system' as const, text: c.text };
      return {
        id: c.id,
        role: c.from === room.you ? ('me' as const) : ('other' as const),
        text: c.text,
        name: c.name,
        time,
      };
    });
  }, [room]);

  // ── 大厅 ──────────────────────────────────────────
  if (stage === 'lobby' || stage === 'connecting') {
    return (
      <div className="game fade-in">
        <div className="topbar">
          <button className="tb-btn" onClick={onExit} aria-label="返回">
            <X size={20} />
          </button>
          <div className="tb-title">联 机 对 弈 · {mode === 'dragon' ? '龙 棋' : '凤 棋'}</div>
          <span style={{ width: 38 }} />
        </div>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="glass" style={{ width: 'min(100%, 420px)', padding: 24 }}>
            <div className="field">
              <label>你的称号</label>
              <input
                className="input"
                value={name}
                maxLength={12}
                placeholder="给自己起个名字"
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <button className="btn btn-primary" style={{ width: '100%', marginBottom: 14 }} onClick={createRoom} disabled={stage === 'connecting'}>
              <Plus size={16} /> 创建房间
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '4px 0 14px', color: 'var(--ink-3)', fontSize: 11 }}>
              <div style={{ flex: 1, height: 1, background: 'var(--panel-line)' }} />
              或加入
              <div style={{ flex: 1, height: 1, background: 'var(--panel-line)' }} />
            </div>

            <div className="row">
              <input
                className="input"
                value={joinCode}
                placeholder="房间码"
                maxLength={8}
                style={{ textTransform: 'uppercase', letterSpacing: '.2em', textAlign: 'center' }}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => e.key === 'Enter' && joinRoom()}
              />
              <button className="btn" onClick={joinRoom} disabled={stage === 'connecting'}>
                <LogIn size={16} /> 加入
              </button>
            </div>

            <div className="hint" style={{ marginTop: 16 }}>
              {stage === 'connecting' ? '正在连接服务器…' : '创建后把房间码或邀请链接发给对手，对方打开即可加入。支持断线自动重连。'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!g || !room) {
    return (
      <div className="game fade-in">
        <div className="topbar">
          <button className="tb-btn" onClick={onExit}>
            <X size={20} />
          </button>
          <div className="tb-title">联机对弈</div>
          <span style={{ width: 38 }} />
        </div>
        <div className="center" style={{ padding: 40, color: 'var(--ink-3)' }}>
          正在进入房间…
        </div>
      </div>
    );
  }

  const oppColor: Color = you === 'red' ? 'blue' : 'red';
  const oppName = room.players[oppColor]?.name || '等待对手';
  const myName = room.players[you || 'red']?.name || '我';
  const waiting = room.status === 'waiting' || !room.players[oppColor];

  return (
    <div className="game fade-in">
      <div className="topbar">
        <button
          className="tb-btn"
          onClick={() => {
            clientRef.current?.send({ t: 'leave' });
            clientRef.current?.close();
            onExit();
          }}
          aria-label="离开"
        >
          <X size={20} />
        </button>
        <button className="tb-title" data-code={room.code} onClick={copyRoomCode} title="点击复制房间码">
          房间 <b>{room.code}</b>
        </button>
        <div className="tb-tools">
          <button className="tb-btn" onClick={copyCode} aria-label="复制邀请链接" title="复制邀请链接">
            {copied ? <Check size={17} /> : <Link2 size={17} />}
          </button>
          <button className="tb-btn" onClick={copyRoomCode} aria-label="复制房间码" title="复制房间码">
            <KeyRound size={17} />
          </button>
          <button className="tb-btn" onClick={() => setLook(true)} aria-label="外观" title="外观">
            <Palette size={17} />
          </button>
          <button className="tb-btn only-mobile tb-chat" onClick={openChat} aria-label="对话">
            <MessageSquare size={17} />
            {unread > 0 && <span className="badge">{unread > 9 ? '9+' : unread}</span>}
          </button>
        </div>
      </div>

      <div className="play-area">
        <div className="board-col">
          <div className="players">
            <div className={`player-chip ${you} ${g.current === you && g.phase !== 'gameover' ? 'active' : ''}`}>
              <div className="pc-dot" />
              <div className="pc-info">
                <div className="pc-name">{myName}（你）</div>
                <div className="pc-meta">
                  {g.phase === 'placing'
                    ? `手 ${you === 'red' ? g.hand.red : g.hand.blue} · 场 ${g.getOnBoardCount(you || 'red')}`
                    : `场上 ${g.getOnBoardCount(you || 'red')} 子`}
                </div>
                <HandDots n={you === 'red' ? g.hand.red : g.hand.blue} total={mode === 'dragon' ? 9 : 12} />
              </div>
            </div>
            <div
              className={`player-chip ${oppColor} right ${g.current === oppColor && g.phase !== 'gameover' ? 'active' : ''}`}
            >
              <div className="pc-dot" style={room.players[oppColor] && !room.players[oppColor]!.online ? { opacity: 0.35 } : undefined} />
              <div className="pc-info">
                <div className="pc-name">{oppName}</div>
                <div className="pc-meta">
                  {g.phase === 'placing'
                    ? `手 ${oppColor === 'red' ? g.hand.red : g.hand.blue} · 场 ${g.getOnBoardCount(oppColor)}`
                    : `场上 ${g.getOnBoardCount(oppColor)} 子`}
                </div>
                <HandDots n={oppColor === 'red' ? g.hand.red : g.hand.blue} total={mode === 'dragon' ? 9 : 12} />
              </div>
            </div>
          </div>

          <div className="board-wrap">
            <Board
              game={g}
              onNode={handleNode}
              redStyle={room.styles?.red || settings.redPiece}
              blueStyle={room.styles?.blue || settings.bluePiece}
              eatPickOverride={pickRef.current}
              effects={fx}
              onEffectDone={(id) => setFx((prev) => prev.filter((x) => x.id !== id))}
              disabled={!myTurn || waiting}
            />
          </div>

          {waiting ? (
            <div className="status-bar">
              <span className="dot" />
              <span>
                等待对手加入… 房间码 <b style={{ color: 'var(--gold)' }}>{room.code}</b>
              </span>
              <button className="btn btn-sm" onClick={copyRoomCode} style={{ marginLeft: 6 }}>
                <KeyRound size={12} /> 房间码
              </button>
              <button className="btn btn-sm" onClick={copyCode}>
                <Link2 size={12} /> 邀请
              </button>
            </div>
          ) : (
            <div className="status-bar">
              {connState !== 'open' ? <WifiOff size={14} /> : <span className="dot" />}
              <span>
                {connState !== 'open'
                  ? '连接中断，正在重连…'
                  : room.players[oppColor] && !room.players[oppColor]!.online
                    ? '对手已离线，等待重连…'
                    : g.getStatusText()}
              </span>
            </div>
          )}

          <div className="dock">
            <button
              className="btn btn-sm only-mobile"
              onClick={openChat}
            >
              <MessageSquare size={14} /> 对话
              {unread > 0 && <span className="badge">{unread > 9 ? '9+' : unread}</span>}
            </button>
            {room.status === 'playing' && g.phase === 'eating' && you === g.current && (
              <button
                className="btn btn-sm"
                onClick={() => {
                  pickRef.current = null;
                  clientRef.current?.send({ t: 'move', move: { type: 'skipEat' } });
                }}
              >
                放弃吃子
              </button>
            )}
            <button className="btn btn-sm" onClick={onRules}>
              棋规
            </button>
            {room.status === 'over' ? (
              <button className="btn btn-sm btn-primary" onClick={rematch}>
                <RefreshCw size={14} /> 再来一局
              </button>
            ) : (
              <button className="btn btn-sm" onClick={() => setConfirmResign(true)} disabled={waiting}>
                <Flag size={14} /> 认输
              </button>
            )}
          </div>
        </div>

        <aside className="side glass" style={{ padding: 14 }}>
          <div
            style={{
              fontSize: 13,
              color: 'var(--gold-soft)',
              fontFamily: 'var(--font-serif)',
              letterSpacing: '.1em',
              marginBottom: 6,
              display: 'flex',
              justifyContent: 'space-between',
            }}
          >
            <span>对局对话</span>
            <span style={{ color: 'var(--ink-3)', fontSize: 11, letterSpacing: 0 }}>{room.code}</span>
          </div>
          <ChatBox messages={messages} onSend={sendChat} placeholder="和对手聊两句…" height="calc(60vh - 120px)" />
        </aside>
      </div>

      {chatOpen && (
        <div
          className="modal-mask"
          onClick={closeChat}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>对局对话</h3>
            <ChatBox messages={messages} onSend={sendChat} placeholder="和对手聊两句…" height="44vh" />
            <div className="modal-actions">
              <button className="btn" onClick={closeChat}>
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {look && (
        <div className="modal-mask" onClick={() => setLook(false)}>
          <div className="modal" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <h3>外 观</h3>
            <div className="field">
              <label>主题</label>
              <div className="theme-grid">
                {([
                  ['jade', '玄玉', 'sw-jade'],
                  ['paper', '宣纸', 'sw-paper'],
                  ['night', '夜澜', 'sw-night'],
                  ['mist', '清岚', 'sw-mist'],
                ] as const).map(([k, n, c]) => (
                  <button
                    key={k}
                    className={`theme-swatch ${settings.theme === k ? 'on' : ''}`}
                    onClick={() => {
                      onUpdate({ theme: k, themePinned: true });
                      sound.play('click');
                    }}
                  >
                    <div className={`sw ${c}`} />
                    {n}
                  </button>
                ))}
              </div>
            </div>
            {you && (
            <div className="field">
              <label>
                {you === 'red' ? '红方' : '蓝方'}棋子 <span className="lbl-hint">双方同步显示</span>
              </label>
              <StylePicker
                color={you === 'red' ? 'red' : 'blue'}
                value={myPieceStyle}
                onPick={(k) => {
                  if (you === 'red') onUpdate({ redPiece: k as Settings['redPiece'] });
                  else onUpdate({ bluePiece: k as Settings['bluePiece'] });
                  clientRef.current?.send({ t: 'style', style: k });
                }}
              />
            </div>
            )}
            <div className="modal-actions">
              <button className="btn btn-primary" onClick={() => setLook(false)}>
                完成
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmResign && (
        <div className="modal-mask" onClick={() => setConfirmResign(false)}>
          <div className="modal" style={{ maxWidth: 340 }} onClick={(e) => e.stopPropagation()}>
            <h3>确认认输？</h3>
            <div className="modal-body">认输后本局判负，对手将直接获胜。</div>
            <div className="modal-actions">
              <button
                className="btn btn-primary"
                onClick={() => {
                  setConfirmResign(false);
                  resign();
                }}
              >
                确认认输
              </button>
              <button className="btn" onClick={() => setConfirmResign(false)}>
                继续对局
              </button>
            </div>
          </div>
        </div>
      )}

      {result && (
        <div className="modal-mask">
          <div className="modal" style={{ maxWidth: 380 }}>
            <div className={`result ${result.winner === you ? 'win' : 'lose'}`}>
              <div className="r-title">
                {result.draw ? '和 棋' : result.winner === you ? '你 赢 了' : '你 输 了'}
              </div>
              <div className="r-sub">
                {result.reason === 'resign' ? '对手认输' : result.reason === 'leave' ? '对手离开' : '对局结束'}
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn btn-primary" onClick={rematch}>
                再来一局
              </button>
              <button
                className="btn"
                onClick={() => {
                  clientRef.current?.close();
                  onExit();
                }}
              >
                返回
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
