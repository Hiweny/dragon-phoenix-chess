/**
 * AI 对战：公益接口（文本协议）+ 自定义 OpenAI 兼容接口（原生 tools）+ 本地启发式兜底
 */
import { Game, type ActionSink, type Color, type Mode } from './game/engine';
import { getGeometry } from './game/geometry';
import type { Settings } from './store';

export const FREE_URL = 'https://free-api.cnmwx.com/v1/completions';

export interface AIMove {
  action: 'place' | 'move' | 'eat' | 'skip';
  node?: string;
  from?: string;
  to?: string;
}

const COLOR_CN: Record<Color, string> = { red: '红方', blue: '蓝方' };

export function rulesText(mode: Mode): string {
  const rings = mode === 'dragon' ? 3 : 4;
  const hand = mode === 'dragon' ? 9 : 12;
  const diag =
    mode === 'phoenix'
      ? '- 四条对角射线：(1,1)-(2,2)-(3,3)-(4,4)，以及 (-1,1)、(-1,-1)、(1,-1) 三个象限各一条\n'
      : '';
  const phoenix =
    mode === 'phoenix'
      ? `
## 成凤
四颗同色棋子在一条连线上连续相邻 → 成凤。成凤线只有 8 条：四条十字轴（(0,1)-(0,2)-(0,3)-(0,4) 及其余三个方向）加上四条对角射线。
成凤成立后，可吃对方 2 颗普通棋子；或者改吃 1 颗龙子。不能吃凤子。
同一条线上同时达成成龙与成凤时，只算成凤（成凤覆盖成龙），不重复触发。
如果一条线上先成龙、之后再补一子成凤，则先触发一次成龙，再触发一次成凤。
`
      : '';
  return `# 龙凤棋 · ${mode === 'dragon' ? '龙棋' : '凤棋'}规则

## 棋盘
棋盘是 ${rings} 圈同心方环，共 ${rings * 8} 个交叉点。每圈 8 个点：北(0,r)、东北(r,r)、东(r,0)、东南(r,-r)、南(0,-r)、西南(-r,-r)、西(-r,0)、西北(-r,r)，r=1..${rings}。
棋盘上的连线：
- 每圈内部的 8 段边（角—边中点—角，围成一圈）
- 十字轴：南北东西四方向，从一环连到最外环，例如 (0,1)-(0,2)-(0,3)${mode === 'phoenix' ? '-(0,4)' : ''}
${diag}只有棋盘上画出来的线才算连线，跨过没有连线的位置不算。

## 阶段
1. 落子阶段：双方各持 ${hand} 子，轮流在空点放子，放完为止。
2. 走子阶段：所有棋子放完后，每回合把己方一颗棋子沿连线移动到相邻空点。

## 成龙
三颗同色棋子在一条连线上连续相邻（中间没有空点）→ 成龙。
成龙成立后，可吃对方 1 颗普通棋子。不能吃对方的龙子或凤子。
${phoenix}
## 吃子
- 对方没有可吃的棋子时，吃子作废，直接轮到下一回合。
- 棋子身份是动态的：一条成凤线被打开（走掉一颗子）后，剩下的子如果不再构成成龙线，就都变回普通子；该子走回来重新成凤，会再次触发成凤效果。

## 胜负
一方场上棋子被吃光且手中已无棋子 → 该方负。
走子阶段若双方都无法移动 → 和棋。`;
}

/** 9x9 坐标矩阵，R=红方 B=蓝方 ·=空点 空格=非法点 */
export function boardMatrix(g: Game): string {
  const geom = getGeometry(g.mode);
  const max = geom.maxRing;
  const lines: string[] = [];
  const head: string[] = ['    '];
  for (let x = -max; x <= max; x++) head.push(String(x).padStart(3));
  lines.push(head.join(''));
  for (let y = max; y >= -max; y--) {
    const row: string[] = [String(y).padStart(3) + ' '];
    for (let x = -max; x <= max; x++) {
      const id = `${x},${y}`;
      if (!geom.cellById[id]) {
        row.push('   ');
        continue;
      }
      const c = g.board.get(id);
      row.push(c === 'red' ? '  R' : c === 'blue' ? '  B' : '  ·');
    }
    lines.push(row.join(''));
  }
  return lines.join('\n');
}

export function statusText(g: Game, aiColor: Color): string {
  const me = COLOR_CN[aiColor];
  const opp = COLOR_CN[aiColor === 'red' ? 'blue' : 'red'];
  const parts: string[] = [`你是${me}（R），对手是${opp}（B）。`];
  if (g.phase === 'placing') {
    parts.push(
      `现在是落子阶段，轮到${COLOR_CN[g.current]}。你手中还有 ${g.hand[aiColor]} 子，对手还有 ${
        g.hand[aiColor === 'red' ? 'blue' : 'red']
      } 子。`,
    );
  } else if (g.phase === 'moving') {
    parts.push(`现在是走子阶段，轮到${COLOR_CN[g.current]}。`);
  } else if (g.phase === 'eating') {
    const task = g.eatQueue[0];
    parts.push(`现在是吃子阶段，${COLOR_CN[g.current]}正在执行${task?.kind === 'phoenix' ? '成凤' : '成龙'}的吃子效果。`);
  }
  parts.push(`场上：红方 ${g.getOnBoardCount('red')} 子，蓝方 ${g.getOnBoardCount('blue')} 子。`);
  const mine = g.getActiveLines(aiColor);
  const phoenix = mine.filter((l) => l.kind === 'phoenix');
  const dragons = mine.filter((l) => l.kind === 'dragon');
  if (phoenix.length) parts.push(`你已布置 ${phoenix.length} 条成凤线。`);
  if (dragons.length) parts.push(`你已布置 ${dragons.length} 条成龙线。`);
  return parts.join('');
}

export function legalActions(g: Game, color: Color): string {
  const geom = getGeometry(g.mode);
  if (g.phase === 'placing') {
    const empty = geom.nodes.filter((n) => !g.board.get(n));
    return `合法落点（${empty.length} 个）：${empty.join('  ')}`;
  }
  if (g.phase === 'moving') {
    const lines: string[] = [];
    for (const n of geom.nodes) {
      if (g.board.get(n) !== color) continue;
      const tos = (g.geom.adj[n] || []).filter((t) => !g.board.get(t));
      if (tos.length) lines.push(`${n} → ${tos.join(' / ')}`);
    }
    return `合法走法（起点 → 可到的相邻空点）：\n${lines.join('\n')}`;
  }
  if (g.phase === 'eating') {
    const targets = g.getEatTargets();
    const task = g.eatQueue[0];
    const kind = task?.kind === 'phoenix' ? '成凤' : '成龙';
    return `${kind}吃子：可吃目标 ${targets.join('  ') || '（无，将自动跳过）'}${
      g.eatPick ? `；已经选中第一颗普通子 ${g.eatPick}，请再选一颗普通子（或改选一颗龙子）` : ''
    }`;
  }
  return '';
}

function instruct(g: Game): string {
  if (g.phase === 'eating') {
    if (g.eatPick) {
      return `请再选一颗可吃目标。只输出一行 JSON：
{"action":"eat","node":"x,y"}
如果已无第二颗普通子可选，输出 {"action":"skip"}`;
    }
    return `请选择一颗棋子吃掉。只输出一行 JSON：
{"action":"eat","node":"x,y"}
若不打算吃，输出 {"action":"skip"}`;
  }
  if (g.phase === 'moving') {
    return `请走一步。只输出一行 JSON：
{"action":"move","from":"x,y","to":"x2,y2"}`;
  }
  return `请落子。只输出一行 JSON：
{"action":"place","node":"x,y"}`;
}

export function buildPrompt(g: Game, aiColor: Color, extra?: string): string {
  return `${rulesText(g.mode)}

## 当前棋局
${statusText(g, aiColor)}

## 棋盘（R=你，B=对手，·=空点）
${boardMatrix(g)}

## 可选动作
${legalActions(g, aiColor)}

${extra || ''}

## 回复要求
${instruct(g)}
不要输出任何解释、Markdown 或多余文字，只输出一个 JSON 对象。`;
}

function stripAd(s: string): string {
  let out = s;
  const adIdx = out.indexOf('wxgpt@qq.com');
  if (adIdx >= 0) {
    const nl = out.indexOf('\n', adIdx);
    out = nl >= 0 ? out.slice(nl + 1) : '';
  }
  out = out.replace(/^>\s*【系统通知】.*$/gm, '');
  return out.trim();
}

async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let last: any;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw last;
}

export async function freeComplete(
  prompt: string,
  onDelta?: (text: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  return withRetry(async () => {
    const res = await fetch(FREE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
      signal: signal ?? AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (!res.body) {
      const t = stripAd(await res.text());
      if (!t || t.includes('暂时繁忙')) throw new Error('busy');
      return t;
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let raw = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      raw += dec.decode(value, { stream: true });
      onDelta?.(stripAd(raw));
    }
    const out = stripAd(raw);
    if (!out || out.includes('暂时繁忙') || out.includes('AI 接口暂时')) throw new Error('busy');
    return out;
  });
}

interface OpenAIMsg {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

async function openaiChat(
  profile: { baseUrl: string; apiKey: string; model: string },
  messages: OpenAIMsg[],
  tools?: any[],
): Promise<any> {
  const url = profile.baseUrl.replace(/\/$/, '') + '/chat/completions';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(profile.apiKey ? { Authorization: `Bearer ${profile.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: profile.model,
      messages,
      temperature: 0.8,
      ...(tools ? { tools, tool_choice: 'auto' } : {}),
    }),
  });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json();
}

const TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'place_piece',
      description: '在落子阶段把一颗棋子放在指定空点',
      parameters: {
        type: 'object',
        properties: { node: { type: 'string', description: '坐标，形如 0,1' } },
        required: ['node'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'move_piece',
      description: '在走子阶段把一颗己方棋子移到相邻空点',
      parameters: {
        type: 'object',
        properties: { from: { type: 'string' }, to: { type: 'string' } },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'capture_piece',
      description: '在吃子阶段吃掉对方一颗合法目标棋子',
      parameters: { type: 'object', properties: { node: { type: 'string' } }, required: ['node'] },
    },
  },
  {
    type: 'function',
    function: { name: 'skip_capture', description: '放弃本次吃子', parameters: { type: 'object', properties: {} } },
  },
];

export function parseMove(text: string): AIMove | null {
  if (!text) return null;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let obj: any;
  try {
    obj = JSON.parse(text.slice(start, end + 1));
  } catch {
    try {
      const fixed = text
        .slice(start, end + 1)
        .replace(/([A-Za-z_]+)\s*:/g, '"$1":')
        .replace(/'/g, '"');
      obj = JSON.parse(fixed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const action = String(obj.action || obj.a || '').toLowerCase();
  if (action.includes('place')) return { action: 'place', node: String(obj.node || obj.n || '') };
  if (action.includes('move')) return { action: 'move', from: String(obj.from || obj.f || ''), to: String(obj.to || obj.t || '') };
  if (action.includes('eat') || action.includes('capture')) return { action: 'eat', node: String(obj.node || obj.n || '') };
  if (action.includes('skip')) return { action: 'skip' };
  if (obj.node) return { action: 'place', node: String(obj.node) };
  return null;
}

export function applyAIMove(g: Game, mv: AIMove): ActionSink | null {
  try {
    if (g.phase === 'eating') {
      if (mv.action === 'skip') return g.skipEat();
      if (mv.node && g.getEatTargets().includes(mv.node)) {
        const r = g.eatAt(mv.node);
        return r.ok ? r : null;
      }
      return null;
    }
    if (g.phase === 'placing') {
      if (mv.action !== 'place' || !mv.node) return null;
      if (g.board.get(mv.node)) return null;
      const r = g.placeAt(mv.node);
      return r.ok ? r : null;
    }
    if (g.phase === 'moving') {
      if (mv.action !== 'move' || !mv.from || !mv.to) return null;
      const r = g.moveFrom(mv.from, mv.to);
      return r.ok ? r : null;
    }
  } catch {
    return null;
  }
  return null;
}

/** 落子/走子后能形成多少条新线（用于启发式评分） */
function formationScore(g: Game, color: Color, node: string): number {
  let score = 0;
  for (const line of g.geom.dragonLines) {
    if (!line.includes(node)) continue;
    if (line.every((x) => g.board.get(x) === color)) score += 2;
  }
  for (const line of g.geom.phoenixLines) {
    if (!line.includes(node)) continue;
    if (line.every((x) => g.board.get(x) === color)) score += 5;
  }
  return score;
}

export function fallbackMove(g: Game, weak = false): AIMove {
  const color = g.current;
  if (g.phase === 'eating') {
    const targets = g.getEatTargets();
    if (!targets.length) return { action: 'skip' };
    if (weak) return { action: 'eat', node: targets[Math.floor(Math.random() * targets.length)] };
    const dragon = targets.find((t) => g.roleOf(t) === 'dragon');
    if (dragon && !g.eatPick) return { action: 'eat', node: dragon };
    return { action: 'eat', node: targets[0] };
  }
  if (g.phase === 'placing') {
    const empty = g.geom.nodes.filter((n) => !g.board.get(n));
    if (!empty.length) return { action: 'skip' };
    if (weak) return { action: 'place', node: empty[Math.floor(Math.random() * empty.length)] };
    let best = empty[0];
    let bestScore = -Infinity;
    for (const n of empty) {
      const trial = g.clone();
      trial.board.set(n, color);
      let s = formationScore(trial, color, n);
      const cell = geomCell(g, n);
      s += (6 - Math.abs(cell.x) - Math.abs(cell.y)) * 0.08;
      if (s > bestScore) {
        bestScore = s;
        best = n;
      }
    }
    return { action: 'place', node: best };
  }
  if (g.phase === 'moving') {
    const options: { from: string; to: string; score: number }[] = [];
    for (const n of g.geom.nodes) {
      if (g.board.get(n) !== color) continue;
      const tos = (g.geom.adj[n] || []).filter((t) => !g.board.get(t));
      for (const t of tos) {
        let score = 0;
        if (!weak) {
          const trial = g.clone();
          trial.board.set(n, null);
          trial.board.set(t, color);
          score = formationScore(trial, color, t);
        }
        options.push({ from: n, to: t, score });
      }
    }
    if (!options.length) return { action: 'skip' };
    if (weak) return options[Math.floor(Math.random() * options.length)];
    options.sort((a, b) => b.score - a.score);
    return { action: 'move', from: options[0].from, to: options[0].to };
  }
  return { action: 'skip' };
}

function geomCell(g: Game, id: string) {
  const cell = g.geom.cellById[id];
  return cell || { x: 0, y: 0 };
}

export async function decideMove(
  g: Game,
  aiColor: Color,
  settings: Settings,
  opts: { weak?: boolean; signal?: AbortSignal } = {},
): Promise<{ move: AIMove; source: 'free' | 'openai' | 'local' }> {
  const profile = settings.profiles.find((p) => p.id === settings.aiProvider);

  if (profile && profile.baseUrl) {
    try {
      const messages: OpenAIMsg[] = [
        { role: 'system', content: `${settings.persona}\n\n${rulesText(g.mode)}` },
        {
          role: 'user',
          content: `${statusText(g, aiColor)}\n\n棋盘：\n${boardMatrix(g)}\n\n可选动作：\n${legalActions(g, aiColor)}`,
        },
      ];
      const data = await withRetry(() => openaiChat(profile, messages, TOOL_DEFS), 2);
      const call = data?.choices?.[0]?.message?.tool_calls?.[0];
      if (call) {
        const args = JSON.parse(call.function.arguments || '{}');
        const name = call.function.name;
        const mv: AIMove =
          name === 'place_piece'
            ? { action: 'place', node: args.node }
            : name === 'move_piece'
              ? { action: 'move', from: args.from, to: args.to }
              : name === 'capture_piece'
                ? { action: 'eat', node: args.node }
                : { action: 'skip' };
        if (applyAIMove(g.clone(), mv)) return { move: mv, source: 'openai' };
      }
      const content = data?.choices?.[0]?.message?.content || '';
      const mv = parseMove(content);
      if (mv && applyAIMove(g.clone(), mv)) return { move: mv, source: 'openai' };
    } catch {
      /* fallthrough */
    }
  }

  try {
    const prompt = buildPrompt(g, aiColor, opts.weak ? '（你这一局有意让着对手，可以下得随意一些）' : '');
    const text = await withRetry(() => freeComplete(prompt, undefined, opts.signal), 3);
    const mv = parseMove(text);
    if (mv && applyAIMove(g.clone(), mv)) return { move: mv, source: 'free' };
  } catch {
    /* fallthrough */
  }

  return { move: fallbackMove(g, opts.weak), source: 'local' };
}

export async function aiChat(
  g: Game,
  aiColor: Color,
  settings: Settings,
  history: { role: 'user' | 'ai'; text: string }[],
  text: string,
): Promise<string> {
  const ctx = `[棋局信息]\n${statusText(g, aiColor)}\n棋盘：\n${boardMatrix(g)}\n\n[最近对话]\n${history
    .slice(-6)
    .map((h) => `${h.role === 'user' ? '对手' : '你'}：${h.text}`)
    .join('\n')}\n\n[对手说]\n${text}`;

  const profile = settings.profiles.find((p) => p.id === settings.aiProvider);
  if (profile && profile.baseUrl) {
    try {
      const data = await withRetry(
        () =>
          openaiChat(profile, [
            {
              role: 'system',
              content: `${settings.persona}\n你是龙凤棋棋手，正在与对手对弈并聊天。回答要简短（一般不超过 40 字），不要复述规则，不要提到自己是 AI。`,
            },
            { role: 'user', content: ctx },
          ]),
        2,
      );
      const c = data?.choices?.[0]?.message?.content;
      if (c) return String(c).trim();
    } catch {
      /* fallthrough */
    }
  }

  try {
    const prompt = `${settings.persona}

你在与对手下棋，同时闲聊。请以棋手身份回应，简短自然（不超过 50 字），不要复述规则，不要提到自己是 AI，不要输出 JSON。

${ctx}

你回：`;
    const out = await withRetry(() => freeComplete(prompt), 3);
    return out.replace(/^你回：/, '').trim().slice(0, 200) || '嗯。';
  } catch {
    const pool = ['嗯。', '专心下棋吧。', '这步有意思。', '稍等，我在想。', '轮到你了。'];
    return pool[Math.floor(Math.random() * pool.length)];
  }
}

export function checkWeakCommand(text: string): boolean | null {
  if (/(降低|放水|让着我|简单点|弱一点|easy)/i.test(text)) return true;
  if (/(认真|全力|别让|正常难度|hard)/i.test(text)) return false;
  return null;
}
