import { useState } from 'react';
import type { Mode } from '../lib/game/engine';
import type { Settings } from '../lib/store';
import { sound } from '../lib/sound';
import dragonArt from '../assets/fx/home-dragon.webp';
import phoenixArt from '../assets/fx/home-phoenix.webp';
import heroLogo from '../assets/fx/hero-logo.webp';

interface HomeProps {
  settings: Settings;
  onStart: (name: 'local' | 'ai' | 'online', mode: Mode) => void;
  onRules: () => void;
  onSettings: () => void;
}

const MODES: { key: Mode; name: string; desc: string; tag: string; glyph: string }[] = [
  {
    key: 'dragon',
    name: '龙棋',
    desc: '三环二十四点，九子相连即成龙。三子成线，取敌一子，简洁而凌厉。',
    tag: '入门 · 快棋',
    glyph: '龍',
  },
  {
    key: 'phoenix',
    name: '凤棋',
    desc: '四环三十二点，另有四条对角射线。成龙之外更可成凤，四子连珠，威能加倍。',
    tag: '进阶 · 变化繁复',
    glyph: '鳳',
  },
];

const LAST_MODE_KEY = 'dpc-last-mode';

function readLastMode(): Mode {
  try {
    const v = localStorage.getItem(LAST_MODE_KEY);
    if (v === 'dragon' || v === 'phoenix') return v;
  } catch {
    /* ignore */
  }
  return 'dragon';
}

export function Home({ settings, onStart, onRules, onSettings }: HomeProps) {
  const [mode, setMode] = useState<Mode>(readLastMode);
  const cur = MODES.find((m) => m.key === mode)!;
  const pick = (k: Mode) => {
    setMode(k);
    try {
      localStorage.setItem(LAST_MODE_KEY, k);
    } catch {
      /* ignore */
    }
    sound.play('click');
  };

  return (
    <div className="home fade-in">
      <div className="home-art art-left" aria-hidden>
        <img src={dragonArt} alt="" width={375} height={500} decoding="async" />
      </div>
      <div className="home-art art-right" aria-hidden>
        <img src={phoenixArt} alt="" width={375} height={500} decoding="async" />
      </div>
      <div className="home-halo" aria-hidden>
        <div className="glow" />
        <div className="ring" />
        <div className="ring" />
        <div className="ring" />
      </div>

      <div className="hero">
        <div className="hero-seal" aria-hidden>
          <img src={heroLogo} alt="" width={200} height={200} decoding="async" />
        </div>
        <h1 className="hero-title">
          <span>龙</span>
          <span>凤</span>
          <span>棋</span>
        </h1>
        <div className="hero-sub">长 龙 引 凤 · 弈 于 九 霄</div>
        <div className="hero-line" />
      </div>

      <div className="modes">
        {MODES.map((m) => (
          <button
            key={m.key}
            className={`mode-card ${mode === m.key ? 'on' : ''}`}
            onClick={() => pick(m.key)}
            style={
              mode === m.key
                ? { borderColor: 'var(--gold)', boxShadow: '0 0 0 1px var(--glow), 0 16px 40px rgba(0,0,0,.28)' }
                : undefined
            }
          >
            <div className="mc-name">
              {m.name}
              {mode === m.key && (
                <span style={{ fontSize: 10, marginLeft: 8, color: 'var(--gold)', letterSpacing: '.1em' }}>已选</span>
              )}
            </div>
            <div className="mc-desc">{m.desc}</div>
            <div className="mc-tag">{m.tag}</div>
            <div className="mc-icon" aria-hidden>
              {m.glyph}
            </div>
          </button>
        ))}
      </div>

      <div className="home-actions">
        <button className="btn btn-primary ha-main" onClick={() => onStart('local', mode)}>
          双人对弈 · {cur.name}
        </button>
        <button className="btn" onClick={() => onStart('online', mode)}>
          联机对战
        </button>
        <button className="btn" onClick={() => onStart('ai', mode)}>
          与 AI 对弈
        </button>
        <button className="btn btn-ghost btn-sm" onClick={onRules}>
          棋规
        </button>
        <button className="btn btn-ghost btn-sm" onClick={onSettings}>
          外观与设置
        </button>
      </div>

      <div className="home-foot">
        龙凤棋 · <b>Dragon and Phoenix</b> · 云上对弈
        {settings.playerName ? ` · 棋客 ${settings.playerName}` : ''}
      </div>
    </div>
  );
}
