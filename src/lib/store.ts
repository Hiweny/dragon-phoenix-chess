export type ThemeName = 'jade' | 'paper' | 'night' | 'mist';

/** 红方可选的棋子样式 */
export type RedStyle = 'star' | 'sun' | 'apple' | 'gothic' | 'bone';
/** 蓝方可选的棋子样式 */
export type BlueStyle = 'star' | 'moon' | 'orbit' | 'rose' | 'burst';
export type PieceStyleName = RedStyle | BlueStyle;

export interface ApiProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface Settings {
  theme: ThemeName;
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

export const DEFAULT_PERSONA = `你是「星子」，一位从容优雅的棋手。说话简洁、有分寸，偶尔带一点俏皮的锋芒；不用表情符号，不卖萌，不解释自己是谁。`;

export const defaultSettings: Settings = {
  theme: 'jade',
  redPiece: 'star',
  bluePiece: 'star',
  sound: true,
  volume: 0.7,
  playerName: '',
  aiProvider: 'free',
  profiles: [],
  persona: DEFAULT_PERSONA,
  showHints: true,
  animLevel: 'full',
};

const RED_KEYS: RedStyle[] = ['star', 'sun', 'apple', 'gothic', 'bone'];
const BLUE_KEYS: BlueStyle[] = ['star', 'moon', 'orbit', 'rose', 'burst'];

/** 旧版本只有 pieces: gem|stone|star|scale，迁移到新体系 */
function migrate(parsed: Record<string, unknown>): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (RED_KEYS.includes(parsed.redPiece as RedStyle)) out.redPiece = parsed.redPiece as RedStyle;
  if (BLUE_KEYS.includes(parsed.bluePiece as BlueStyle)) out.bluePiece = parsed.bluePiece as BlueStyle;
  if (!out.redPiece || !out.bluePiece) {
    const old = parsed.pieces as string | undefined;
    if (old === 'star') {
      out.redPiece = out.redPiece || 'star';
      out.bluePiece = out.bluePiece || 'star';
    } else if (old === 'scale') {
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
    if (!raw) return { ...defaultSettings };
    const parsed = JSON.parse(raw);
    return {
      ...defaultSettings,
      ...parsed,
      ...migrate(parsed),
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
