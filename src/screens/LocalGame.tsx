import { useCallback, useEffect, useRef, useState } from 'react';
import { Game, type ActionSink, type Color, type Mode } from '../lib/game/engine';
import { Board } from '../components/Board';
import { ChatBox, type ChatMsg } from '../components/ChatBox';
import type { Settings } from '../lib/store';
import { sound } from '../lib/sound';
import { AIBrain, applyAIMove, describeMove, fallbackMove } from '../lib/ai';
import type { FxItem } from '../components/Effects';
import { X, RotateCcw, MessageSquare, Volume2, VolumeX, Flag, Settings as SettingsIcon, Loader2 } from '../components/icons';
import { HandDots } from '../components/HandDots';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fxId = 1;

interface Props {
  mode: Mode;
  settings: Settings;
  vsAI: boolean;
  toast: (s: string) => void;
  onExit: () => void;
  onSettings: () => void;
  onRules: () => void;
  devScene?: string | null;
}

export function LocalGame({ mode, settings, vsAI, toast, onExit, onSettings, onRules, devScene }: Props) {
  const gameRef = useRef<Game | null>(null);
  if (!gameRef.current) {
    const g = new Game(mode);
    if (devScene === 'moving') {
      g.setPosition(
        {
          '0,1': 'red', '1,1': 'red', '1,0': 'red', '2,2': 'red', '0,2': 'red', '3,3': 'red',
          '-1,0': 'blue', '-1,-1': 'blue', '-2,2': 'blue', '0,-2': 'blue', '-3,3': 'blue', '1,-1': 'blue',
        },
        { phase: 'moving', current: 'red' },
      );
    } else if (devScene === 'phoenix4') {
      // 三子已在北轴，蓝方两颗普通子：落一子即四子成凤，可演示吃两颗的选中反馈
      g.setPosition(
        { '0,1': 'red', '0,2': 'red', '0,3': 'red', '1,0': 'blue', '2,0': 'blue' },
        { phase: 'placing', current: 'red', hand: { red: 8, blue: 9 } },
      );
    } else if (devScene === 'eating') {
      g.setPosition(
        { '0,1': 'red', '0,2': 'red', '0,3': 'red', '4,-4': 'blue', '3,-3': 'blue' },
        { phase: 'placing', current: 'red', hand: { red: 3, blue: 3 } },
      );
    }
    gameRef.current = g;
  }
  const [, setTick] = useState(0);
  const force = useCallback(() => setTick((t) => t + 1), []);

  const [fx, setFx] = useState<FxItem[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [result, setResult] = useState<{ winner: Color | null; draw: boolean } | null>(null);
  const [muted, setMuted] = useState(!settings.sound);
  const [confirmResign, setConfirmResign] = useState(false);
  const [unread, setUnread] = useState(0);
  const chatOpenRef = useRef(false);

  const myColor: Color = 'red';
  const aiColor: Color = 'blue';
  const brainRef = useRef<AIBrain | null>(null);
  if (!brainRef.current || brainRef.current.mode !== mode) {
    brainRef.current = new AIBrain(mode, aiColor, settings);
  }
  brainRef.current.setSettings(settings);
  const aiBusy = useRef(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const pushFx = useCallback((res: ActionSink) => {
    const items: FxItem[] = [];
    let k = 0;
    for (const e of res.effects) {
      if ((e.type === 'dragon' || e.type === 'phoenix') && e.lines?.length) {
        const d = k * 360;
        for (const line of e.lines) {
          items.push({ id: fxId++, kind: e.type, line, color: e.color || 'red', delay: d });
        }
        k++;
      }
    }
    if (items.length) setFx((prev) => [...prev, ...items]);
  }, []);

  const fxCount = useRef(0);
  const laterFx = useCallback((name: 'dragon' | 'phoenix') => {
    const d = fxCount.current * 360;
    fxCount.current += 1;
    if (d) setTimeout(() => sound.play(name), d);
    else sound.play(name);
  }, []);

  const playEffects = useCallback(
    (res: ActionSink, mover: Color) => {
      const isMe = !vsAI || mover === myColor;
      fxCount.current = 0;
      for (const e of res.effects) {
        switch (e.type) {
          case 'place':
            sound.play(isMe ? 'place' : 'placeOpp');
            break;
          case 'move':
            sound.play('move');
            break;
          case 'capture':
            sound.play('capture');
            break;
          case 'dragon':
          case 'phoenix':
            laterFx(e.type);
            break;
          case 'win':
            sound.play(vsAI ? (e.color === myColor ? 'win' : 'lose') : 'win');
            break;
          default:
            break;
        }
      }
      pushFx(res);
    },
    [vsAI, myColor, pushFx],
  );

  const refreshResult = useCallback(() => {
    const g = gameRef.current;
    if (g.phase === 'gameover') {
      setResult({ winner: g.winner, draw: g.draw });
    }
  }, []);

  const runAI = useCallback(async () => {
    if (aiBusy.current) return;
    aiBusy.current = true;
    try {
      for (let guard = 0; guard < 10; guard++) {
        const g = gameRef.current;
        if (g.phase === 'gameover' || g.current === myColor) break;
        setThinking(true);
        await sleep(360 + Math.random() * 320);
        let res: ActionSink | null = null;
        try {
          const snap = g.clone();
          const dec = await brainRef.current!.decide(snap);
          res = applyAIMove(g, dec.move);
          if (res && dec.move.action === 'resign') {
            const line = (dec.said && dec.said.trim()) || '这局我认输，你赢了。';
            setMessages((m) => [...m, { id: `r${Date.now()}`, role: 'other', text: line }]);
          }
        } catch {
          res = null;
        }
        if (!res) {
          const fb = fallbackMove(g);
          res = applyAIMove(g, fb);
          if (res) brainRef.current!.notePlayer(`（你上一手无效，已自动代为 ${describeMove(fb, g)}）`);
        }
        setThinking(false);
        if (res) {
          playEffects(res, aiColor);
          force();
          refreshResult();
        } else {
          break;
        }
        await sleep(220);
      }
    } catch {
      /* 任何异常都不让页面崩 */
    } finally {
      aiBusy.current = false;
      setThinking(false);
    }
  }, [myColor, aiColor, force, playEffects, refreshResult]);

  useEffect(() => {
    sound.enabled = !muted && settings.sound;
  }, [muted, settings.sound]);

  const handleNode = useCallback(
    (id: string) => {
      const g = gameRef.current;
      if (vsAI && g.current !== myColor) return;
      if (g.phase === 'gameover') return;
      const res = g.click(id);
      if (!res.ok) {
        if (res.kind === 'error') {
          sound.play('error');
          toast(res.message);
        }
        return;
      }
      if (res.kind === 'select' || res.kind === 'deselect') {
        sound.play('select');
      } else {
        playEffects(res, g.current === 'red' ? 'blue' : 'red');
      }
      if (vsAI) {
        const who = g.current === aiColor ? myColor : aiColor;
        if (who === myColor) {
          const mv =
            res.kind === 'place'
              ? { action: 'place' as const, node: (res.effects.find((e) => e.type === 'place') as any)?.node }
              : res.kind === 'move'
                ? {
                    action: 'move' as const,
                    from: (res.effects.find((e) => e.type === 'move') as any)?.from,
                    to: (res.effects.find((e) => e.type === 'move') as any)?.to,
                  }
                : res.kind === 'eat'
                  ? { action: 'eat' as const, node: (res.effects.find((e) => e.type === 'capture') as any)?.node }
                  : null;
          if (mv) brainRef.current!.notePlayer(describeMove(mv as any, g).replace('我', '你'));
        }
      }
      force();
      refreshResult();
      if (vsAI) setTimeout(() => void runAI(), 240);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vsAI, myColor, force, playEffects, refreshResult, toast],
  );

  const restart = useCallback(() => {
    gameRef.current = new Game(mode);
    brainRef.current?.reset();
    setFx([]);
    setResult(null);
    setMessages([]);
    setThinking(false);
    aiBusy.current = false;
    force();
    sound.play('click');
  }, [mode, force]);

  const resign = useCallback(() => {
    if (!vsAI) return;
    const g = gameRef.current;
    if (g.phase === 'gameover') return;
    g.winner = aiColor;
    g.phase = 'gameover';
    g.draw = false;
    setResult({ winner: aiColor, draw: false });
    sound.play('lose');
    force();
  }, [vsAI, aiColor, force]);

  const sendChat = useCallback(
    async (text: string) => {
      const g = gameRef.current;
      setMessages((m) => [...m, { id: `m${Date.now()}`, role: 'me', text }]);
      setChatBusy(true);
      try {
        const reply = await brainRef.current!.chat(g, text);
        setMessages((m) => [...m, { id: `a${Date.now()}`, role: 'other', text: reply }]);
        if (!chatOpenRef.current) setUnread((u) => u + 1);
      } catch {
        setMessages((m) => [...m, { id: `e${Date.now()}`, role: 'other', text: '……' }]);
      } finally {
        setChatBusy(false);
      }
    },
    [],
  );

  const g = gameRef.current as Game;
  const myTurn = !vsAI || g.current === myColor;
  const redName = vsAI ? '你' : '红方';
  const blueName = vsAI ? '星子' : '蓝方';
  const status =
    g.phase === 'gameover'
      ? g.draw
        ? '和棋'
        : g.winner === 'red'
          ? '红方胜'
          : '蓝方胜'
      : thinking
        ? '星子正在思考…'
        : g.getStatusText();

  return (
    <div className="game fade-in">
      <div className="topbar">
        <button className="tb-btn" onClick={onExit} aria-label="返回">
          <X size={20} />
        </button>
        <div className="tb-title">
          {mode === 'dragon' ? '龙 棋' : '凤 棋'} · {vsAI ? '人机对弈' : '双人对弈'}
        </div>
        <button className="tb-btn" onClick={() => setMuted((m) => !m)} aria-label="音效">
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
        <button className="tb-btn" onClick={onSettings} aria-label="设置">
          <SettingsIcon size={18} />
        </button>
      </div>

      <div className="play-area">
        <div className="board-col">
          <div className="players">
            <div className={`player-chip red ${g.current === 'red' && g.phase !== 'gameover' ? 'active' : ''}`}>
              <div className="pc-dot" />
              <div className="pc-info">
                <div className="pc-name">{redName}</div>
                <div className="pc-meta">
                  {g.phase === 'placing'
                    ? `手 ${g.hand.red} · 场 ${g.getOnBoardCount('red')}`
                    : `场上 ${g.getOnBoardCount('red')} 子`}
                </div>
                <HandDots n={g.hand.red} total={mode === 'dragon' ? 9 : 12} />
              </div>
            </div>
            <div className={`player-chip blue right ${g.current === 'blue' && g.phase !== 'gameover' ? 'active' : ''}`}>
              <div className="pc-dot" />
              <div className="pc-info">
                <div className="pc-name">{blueName}</div>
                <div className="pc-meta">
                  {g.phase === 'placing'
                    ? `手 ${g.hand.blue} · 场 ${g.getOnBoardCount('blue')}`
                    : `场上 ${g.getOnBoardCount('blue')} 子`}
                </div>
                <HandDots n={g.hand.blue} total={mode === 'dragon' ? 9 : 12} />
              </div>
            </div>
          </div>

          <div className="board-wrap">
            <Board
              game={g}
              onNode={handleNode}
              redStyle={settings.redPiece}
              blueStyle={settings.bluePiece}
              effects={fx}
              onEffectDone={(id) => setFx((prev) => prev.filter((x) => x.id !== id))}
              disabled={vsAI && !myTurn}
            />
          </div>

          <div className="status-bar">
            {thinking && <Loader2 size={14} className="spin" style={{ animation: 'spin 1s linear infinite' }} />}
            {!thinking && <span className="dot" />}
            <span>{status}</span>
          </div>

          <div className="dock">
            <button className="btn btn-sm" onClick={restart}>
              <RotateCcw size={14} /> 重开
            </button>
            {vsAI && (
              <>
                <button
                  className="btn btn-sm only-mobile"
                  onClick={() => {
                    setChatOpen(true);
                    chatOpenRef.current = true;
                    setUnread(0);
                  }}
                >
                  <MessageSquare size={14} /> 对话
                  {unread > 0 && <span className="badge">{unread > 9 ? '9+' : unread}</span>}
                </button>
                <button className="btn btn-sm" onClick={() => setConfirmResign(true)} disabled={g.phase === 'gameover'}>
                  <Flag size={14} /> 认输
                </button>
              </>
            )}
            {!vsAI && (
              <button className="btn btn-sm" onClick={onRules}>
                棋规
              </button>
            )}
          </div>
        </div>

        {vsAI && (
          <aside className="side glass" style={{ padding: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--gold-soft)', fontFamily: 'var(--font-serif)', letterSpacing: '.1em', marginBottom: 6 }}>
              对局对话
            </div>
            <ChatBox
              messages={messages}
              onSend={sendChat}
              busy={chatBusy}
              placeholder="和星子说点什么，比如「让我一局」"
              height="calc(60vh - 120px)"
            />
          </aside>
        )}
      </div>

      {chatOpen && (
        <div
          className="modal-mask"
          onClick={() => {
            setChatOpen(false);
            chatOpenRef.current = false;
          }}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>与星子对话</h3>
            <ChatBox messages={messages} onSend={sendChat} busy={chatBusy} placeholder="说点什么…" height="46vh" />
            <div className="modal-actions">
              <button className="btn" onClick={() => setChatOpen(false)}>
                关闭
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmResign && (
        <div className="modal-mask" onClick={() => setConfirmResign(false)}>
          <div className="modal" style={{ maxWidth: 340 }} onClick={(e) => e.stopPropagation()}>
            <h3>确认认输？</h3>
            <div className="modal-body">认输后本局判负，无法撤回。</div>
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
            <div className={`result ${!vsAI || result.winner === myColor ? 'win' : 'lose'}`}>
              <div className="r-title">
                {result.draw ? '和 棋' : !vsAI ? (result.winner === 'red' ? '红 方 胜' : '蓝 方 胜') : result.winner === myColor ? '你 赢 了' : '你 输 了'}
              </div>
              <div className="r-sub">
                {mode === 'dragon' ? '龙棋' : '凤棋'} · 共 {g.moveNo} 手
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn btn-primary" onClick={restart}>
                再来一局
              </button>
              <button className="btn" onClick={onExit}>
                返回
              </button>
            </div>
          </div>
        </div>
      )}

      <span id="fx-debug" style={{ display: 'none' }}>{fx.length}</span>
      <style>{`.spin{animation:spin 1s linear infinite}`}</style>
    </div>
  );
}
