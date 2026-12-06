export type ThemeName = 'jade' | 'paper' | 'night' | 'mist';

/** 红方可选的棋子样式 */
export type RedStyle = 'sun' | 'apple' | 'gothic' | 'bone';
/** 蓝方可选的棋子样式 */
export type BlueStyle = 'moon' | 'orbit' | 'rose' | 'burst';
export type PieceStyleName = RedStyle | BlueStyle;

export interface ApiProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 该模型支持识图：开启后会把棋盘快照发给它 */
  vision?: boolean;
}

export interface Settings {
  theme: ThemeName;
  /** 用户是否手动选过主题（否则跟随系统） */
  themePinned?: boolean;
  /** 红方棋子样式 */
  redPiece: RedStyle;
  /** 蓝方棋子样式 */
  bluePiece: BlueStyle;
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

export const DEFAULT_PERSONA = `你叫「星子」，是一位贴心能干、甜美可爱、听话懂事、热情活泼的女仆棋手。
你说话亲切自然、带一点俏皮，愿意陪对手闲聊，也愿意给出温暖的情感回应；对手提要求时你会爽快地答应。
但在棋盘上你有自己的主见：你会认真计算、坚持自己的布局与节奏，不会因为想讨人喜欢就故意下臭棋。`;

export const defaultSettings: Settings = {
  theme: 'jade',
  themePinned: false,
  redPiece: 'apple',
  bluePiece: 'orbit',
  sound: true,
  volume: 0.7,
  playerName: '',
  aiProvider: 'free',
  profiles: [],
  persona: DEFAULT_PERSONA,
  showHints: true,
  animLevel: 'full',
};

const RED_KEYS: RedStyle[] = ['sun', 'apple', 'gothic', 'bone'];
const BLUE_KEYS: BlueStyle[] = ['moon', 'orbit', 'rose', 'burst'];

/** 跟随系统深浅色给出默认主题（用户自己改过就不再干预） */
export function systemTheme(): ThemeName {
  try {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'mist' : 'night';
  } catch {
    return 'night';
  }
}

/** 旧版本只有 pieces: gem|stone|star|scale，迁移到新体系；已下线的 star 一律换成默认 */
function migrate(parsed: Record<string, unknown>): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (RED_KEYS.includes(parsed.redPiece as RedStyle)) out.redPiece = parsed.redPiece as RedStyle;
  if (BLUE_KEYS.includes(parsed.bluePiece as BlueStyle)) out.bluePiece = parsed.bluePiece as BlueStyle;
  if (!out.redPiece || !out.bluePiece) {
    const old = parsed.pieces as string | undefined;
    if (old === 'scale') {
      out.redPiece = out.redPiece || 'bone';
      out.bluePiece = out.bluePiece || 'rose';
    } else if (old === 'gem') {
      out.redPiece = out.redPiece || 'sun';
      out.bluePiece = out.bluePiece || 'moon';
    } else if (old === 'stone') {
      out.redPiece = out.redPiece || 'apple';
      out.bluePiece = out.bluePiece || 'orbit';
    }
  }
  return out;
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...defaultSettings, theme: systemTheme() };
    const parsed = JSON.parse(raw);
    // 用户没有手动选过主题时，始终跟随系统深浅色
    const theme = parsed.themePinned ? ((parsed.theme as ThemeName) || systemTheme()) : systemTheme();
    return {
      ...defaultSettings,
      ...parsed,
      theme,
      ...migrate(parsed),
      profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
    };
  } catch {
    return { ...defaultSettings, theme: systemTheme() };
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
