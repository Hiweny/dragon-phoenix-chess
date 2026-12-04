export type ThemeName = 'jade' | 'paper' | 'night';
export type PieceStyleName = 'gem' | 'stone' | 'star' | 'scale';

export interface ApiProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface Settings {
  theme: ThemeName;
  pieces: PieceStyleName;
  sound: boolean;
  volume: number;
  playerName: string;
  /** 'free' = 公益接口，否则为 profile id */
  aiProvider: string;
  profiles: ApiProfile[];
  persona: string;
  showHints: boolean;
  animLevel: 'full' | 'lite';
}

const KEY = 'dpc-settings-v1';

export const DEFAULT_PERSONA = `你是「星子」，一位从容优雅的棋手。说话简洁、有分寸，偶尔带一点俏皮的锋芒；不用表情符号，不卖萌，不解释自己是谁。`;

export const defaultSettings: Settings = {
  theme: 'jade',
  pieces: 'gem',
  sound: true,
  volume: 0.7,
  playerName: '',
  aiProvider: 'free',
  profiles: [],
  persona: DEFAULT_PERSONA,
  showHints: true,
  animLevel: 'full',
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...defaultSettings };
    const parsed = JSON.parse(raw);
    return {
      ...defaultSettings,
      ...parsed,
      profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
    };
  } catch {
    return { ...defaultSettings };
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export function uid() {
  return Math.random().toString(36).slice(2, 10);
}

/** 玩家标识（用于联机重连） */
export function getPlayerId(): string {
  const k = 'dpc-pid';
  let v = localStorage.getItem(k);
  if (!v) {
    v = 'p' + Math.random().toString(36).slice(2, 11);
    localStorage.setItem(k, v);
  }
  return v;
}
