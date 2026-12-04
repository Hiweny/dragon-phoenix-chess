import { useState } from 'react';
import { X, Plus, Trash2, Check } from './icons';
import { DEFAULT_PERSONA, uid, type ApiProfile, type Settings } from '../lib/store';
import { sound } from '../lib/sound';

interface Props {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
}

const THEMES: { key: Settings['theme']; name: string; cls: string }[] = [
  { key: 'jade', name: '玄玉', cls: 'sw-jade' },
  { key: 'paper', name: '宣纸', cls: 'sw-paper' },
  { key: 'night', name: '夜澜', cls: 'sw-night' },
];

const PIECES: { key: Settings['pieces']; name: string }[] = [
  { key: 'gem', name: '玉璧' },
  { key: 'stone', name: '围棋子' },
  { key: 'star', name: '星芒' },
  { key: 'scale', name: '鳞羽' },
];

export function SettingsModal({ settings, onChange, onClose }: Props) {
  const [editing, setEditing] = useState<ApiProfile | null>(null);
  const [tab, setTab] = useState<'look' | 'ai'>('look');

  const addProfile = () => {
    setEditing({ id: uid(), name: '我的接口', baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' });
  };

  const saveProfile = () => {
    if (!editing) return;
    const exists = settings.profiles.some((p) => p.id === editing.id);
    const profiles = exists
      ? settings.profiles.map((p) => (p.id === editing.id ? editing : p))
      : [...settings.profiles, editing];
    onChange({ profiles, aiProvider: editing.id });
    setEditing(null);
    sound.play('click');
  };

  const removeProfile = (id: string) => {
    const profiles = settings.profiles.filter((p) => p.id !== id);
    onChange({ profiles, aiProvider: settings.aiProvider === id ? 'free' : settings.aiProvider });
  };

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <h3 style={{ margin: 0 }}>设 置</h3>
          <button className="tb-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="seg" style={{ marginBottom: 18 }}>
          <button className={tab === 'look' ? 'on' : ''} onClick={() => setTab('look')}>
            外观与音效
          </button>
          <button className={tab === 'ai' ? 'on' : ''} onClick={() => setTab('ai')}>
            AI 与接口
          </button>
        </div>

        {tab === 'look' && (
          <>
            <div className="field">
              <label>主题</label>
              <div className="theme-grid">
                {THEMES.map((t) => (
                  <button
                    key={t.key}
                    className={`theme-swatch ${settings.theme === t.key ? 'on' : ''}`}
                    onClick={() => {
                      onChange({ theme: t.key });
                      sound.play('click');
                    }}
                  >
                    <div className={`sw ${t.cls}`} />
                    {t.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>棋子风格</label>
              <div className="seg">
                {PIECES.map((p) => (
                  <button
                    key={p.key}
                    className={settings.pieces === p.key ? 'on' : ''}
                    onClick={() => {
                      onChange({ pieces: p.key });
                      sound.play('click');
                    }}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>音效</label>
              <div className="seg">
                <button
                  className={settings.sound ? 'on' : ''}
                  onClick={() => {
                    onChange({ sound: true });
                    sound.enabled = true;
                    sound.play('place');
                  }}
                >
                  开启
                </button>
                <button
                  className={!settings.sound ? 'on' : ''}
                  onClick={() => {
                    onChange({ sound: false });
                    sound.enabled = false;
                  }}
                >
                  关闭
                </button>
              </div>
            </div>

            <div className="field">
              <label>音量 {Math.round(settings.volume * 100)}%</label>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(settings.volume * 100)}
                style={{ width: '100%', accentColor: 'var(--gold)' }}
                onChange={(e) => {
                  const v = Number(e.target.value) / 100;
                  onChange({ volume: v });
                  sound.setVolume(v);
                }}
              />
            </div>

            <div className="field">
              <label>你的称号（联机时显示）</label>
              <input
                className="input"
                value={settings.playerName}
                maxLength={12}
                placeholder="棋客"
                onChange={(e) => onChange({ playerName: e.target.value })}
              />
            </div>
          </>
        )}

        {tab === 'ai' && (
          <>
            <div className="field">
              <label>对弈接口</label>
              <div className="seg" style={{ marginBottom: 10 }}>
                <button
                  className={settings.aiProvider === 'free' ? 'on' : ''}
                  onClick={() => onChange({ aiProvider: 'free' })}
                >
                  公益接口（免费）
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {settings.profiles.map((p) => (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: '1px solid var(--panel-line)',
                      background: settings.aiProvider === p.id ? 'rgba(201,169,97,.1)' : 'transparent',
                    }}
                  >
                    <button style={{ flex: 1, textAlign: 'left', fontSize: 13 }} onClick={() => onChange({ aiProvider: p.id })}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {settings.aiProvider === p.id && <Check size={14} color="var(--gold)" />}
                        <b style={{ fontWeight: 500 }}>{p.name}</b>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 2 }}>
                        {p.model} · {p.baseUrl}
                      </div>
                    </button>
                    <button className="tb-btn" onClick={() => setEditing(p)} aria-label="编辑">
                      编辑
                    </button>
                    <button className="tb-btn" onClick={() => removeProfile(p.id)} aria-label="删除">
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
                <button className="btn btn-sm" onClick={addProfile}>
                  <Plus size={14} /> 添加 OpenAI 兼容接口
                </button>
              </div>
              <div className="hint" style={{ marginTop: 8 }}>
                默认使用公益接口（无需 Key）。若想更稳定的棋力，可填入自己的 OpenAI 兼容服务（Base URL 形如 https://xxx/v1）。
              </div>
            </div>

            <div className="field">
              <label>AI 人格提示词</label>
              <textarea className="textarea" value={settings.persona} onChange={(e) => onChange({ persona: e.target.value })} />
              <div className="hint" style={{ marginTop: 6, display: 'flex', justifyContent: 'space-between' }}>
                <span>影响 AI 的说话风格，不影响它的棋力。</span>
                <button style={{ color: 'var(--gold)', fontSize: 11.5 }} onClick={() => onChange({ persona: DEFAULT_PERSONA })}>
                  恢复默认
                </button>
              </div>
            </div>

            {editing && (
              <div className="field" style={{ border: '1px solid var(--panel-line)', borderRadius: 14, padding: 14 }}>
                <label>接口名称</label>
                <input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                <label style={{ marginTop: 10 }}>Base URL</label>
                <input
                  className="input"
                  value={editing.baseUrl}
                  placeholder="https://api.openai.com/v1"
                  onChange={(e) => setEditing({ ...editing, baseUrl: e.target.value })}
                />
                <label style={{ marginTop: 10 }}>API Key</label>
                <input
                  className="input"
                  type="password"
                  value={editing.apiKey}
                  placeholder="sk-..."
                  onChange={(e) => setEditing({ ...editing, apiKey: e.target.value })}
                />
                <label style={{ marginTop: 10 }}>模型</label>
                <input className="input" value={editing.model} onChange={(e) => setEditing({ ...editing, model: e.target.value })} />
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn btn-sm btn-primary" onClick={saveProfile}>
                    保存
                  </button>
                  <button className="btn btn-sm" onClick={() => setEditing(null)}>
                    取消
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        <div className="modal-actions">
          <button className="btn btn-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
