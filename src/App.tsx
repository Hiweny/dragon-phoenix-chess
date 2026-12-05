import { useCallback, useEffect, useRef, useState } from 'react';
import './styles/base.css';
import './styles/board.css';
import './styles/app.css';
import { loadSettings, saveSettings, type Settings } from './lib/store';
import { sound } from './lib/sound';
import { Home } from './screens/Home';
import { PiecesPreview } from './components/PiecesPreview';
import { LocalGame } from './screens/LocalGame';
import { OnlineGame } from './screens/OnlineGame';
import { RulesModal } from './components/RulesModal';
import { SettingsModal } from './components/SettingsModal';
import { PIECE_IMAGES } from './components/Pieces';
import type { Mode } from './lib/game/engine';
import grainUrl from './assets/textures/grain.webp';
import dragonUrl from './assets/fx/dragon.webp';
import phoenixUrl from './assets/fx/phoenix.webp';

type Route =
  | { name: 'home' }
  | { name: 'local'; mode: Mode }
  | { name: 'ai'; mode: Mode }
  | { name: 'online'; mode: Mode };

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const devScene = (() => {
    try {
      return new URLSearchParams(location.search).get('dev');
    } catch {
      return null;
    }
  })();
  const [route, setRoute] = useState<Route>(() => {
    try {
      const q = new URLSearchParams(location.search).get('room');
      if (q && q.trim().length >= 4) return { name: 'online', mode: 'phoenix' };
      const d = new URLSearchParams(location.search).get('dev');
      if (d === 'pieces') return { name: 'home' };
      if (d) return { name: 'local', mode: 'phoenix' };
    } catch {
      /* ignore */
    }
    return { name: 'home' };
  });
  const [showRules, setShowRules] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const toastId = useRef(0);

  const toast = useCallback((text: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600);
  }, []);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const el = document.documentElement;
    el.dataset.theme = settings.theme;
    const themeColor: Record<string, string> = {
      jade: '#0b1112',
      paper: '#f5efe3',
      night: '#080d18',
      mist: '#eef3f1',
    };
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', themeColor[settings.theme] || '#0b1112');
  }, [settings.theme]);

  // 未手动固定主题时，跟随系统深浅色实时切换
  useEffect(() => {
    if (settings.themePinned) return;
    try {
      const mq = window.matchMedia('(prefers-color-scheme: light)');
      const fn = () => update({ theme: mq.matches ? 'mist' : 'night' });
      fn();
      mq.addEventListener('change', fn);
      return () => mq.removeEventListener('change', fn);
    } catch {
      return;
    }
  }, [settings.themePinned, update]);

  useEffect(() => {
    sound.enabled = settings.sound;
    sound.setVolume(settings.volume);
  }, [settings.sound, settings.volume]);

  // 只有进入对局后才预加载贴图，首页保持轻量
  useEffect(() => {
    if (route.name === 'home') return;
    sound.preload();
    const t = setTimeout(() => {
      for (const u of [dragonUrl, phoenixUrl, ...PIECE_IMAGES]) {
        const img = new Image();
        img.src = u;
      }
    }, 600);
    return () => clearTimeout(t);
  }, [route.name]);

  const start = useCallback(
    (name: 'local' | 'ai' | 'online', mode: Mode) => {
      sound.init();
      sound.play('click');
      setRoute({ name, mode } as Route);
    },
    [],
  );

  return (
    <>
      <div className="bg-layer" />
      <div className="bg-grain" style={{ backgroundImage: `url(${grainUrl})` }} />
      <div className="bg-vignette" />

      <div className="app">
        {devScene === 'pieces' && <PiecesPreview />}
        {devScene !== 'pieces' && route.name === 'home' && (
          <Home
            settings={settings}
            onStart={start}
            onRules={() => setShowRules(true)}
            onSettings={() => setShowSettings(true)}
          />
        )}
        {devScene !== 'pieces' && route.name === 'local' && (
          <LocalGame
            mode={route.mode}
            settings={settings}
            vsAI={false}
            toast={toast}
            onExit={() => setRoute({ name: 'home' })}
            onSettings={() => setShowSettings(true)}
            onRules={() => setShowRules(true)}
            devScene={devScene}
          />
        )}
        {devScene !== 'pieces' && route.name === 'ai' && (
          <LocalGame
            mode={route.mode}
            settings={settings}
            vsAI
            toast={toast}
            onExit={() => setRoute({ name: 'home' })}
            onSettings={() => setShowSettings(true)}
            onRules={() => setShowRules(true)}
          />
        )}
        {devScene !== 'pieces' && route.name === 'online' && (
          <OnlineGame
            mode={route.mode}
            settings={settings}
            toast={toast}
            onExit={() => setRoute({ name: 'home' })}
            onUpdate={update}
            onRules={() => setShowRules(true)}
          />
        )}
      </div>

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      {showSettings && (
        <SettingsModal
          settings={settings}
          onChange={update}
          onClose={() => {
            setShowSettings(false);
            toast('设置已保存');
          }}
        />
      )}

      <div className="toast-wrap">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>
            {t.text}
          </div>
        ))}
      </div>
    </>
  );
}
