/**
 * AI 对战核心
 *
 * 设计要点：
 *  1. 一局一个 AIBrain —— 下棋与聊天共用同一条上下文，AI 记得棋局是怎么走来的
 *  2. 规则 / 局面描述面向"读懂"而不是"堆信息"：棋盘矩阵用 X=自己 O=对手，
 *     并额外给出双方已成立的线、差一子成线的机会点与威胁点
 *  3. 双通道：OpenAI 兼容接口用原生 tools；公益接口用文本 JSON 协议
 *  4. 所有请求带超时与异常兜底，最后退化为本地启发式，绝不让页面崩
 */
import { Game, type ActionSink, type ActionResult, type Color, type Mode } from './game/engine';
import { getGeometry, nodeName, type Geometry } from './game/geometry';
import { DEFAULT_PERSONA, type Settings } from './store';

export const FREE_URL = 'https://free-api.cnmwx.com/v1/completions';

export interface AIMove {
  action: 'place' | 'move' | 'eat' | 'skip' | 'resign';
  node?: string;
  from?: string;
  to?: string;
  /** 落子/走子时顺带说的一句话（可选） */
  say?: string;
  /** 认输理由（可选） */
  reason?: string;
}

const COLOR_CN: Record<Color, string> = { red: '红方', blue: '蓝方' };
const other = (c: Color): Color => (c === 'red' ? 'blue' : 'red');

// ──────────────────────────────────────────────
// 规则文本（给模型看的完整版）
// ──────────────────────────────────────────────
export function rulesText(mode: Mode): string {
  const rings = mode === 'dragon' ? 3 : 4;
  const hand = mode === 'dragon' ? 9 : 12;
  const diag =
    mode === 'phoenix'
      ? `- 四条对角射线：(1,1)-(2,2)-(3,3)-(4,4)、(-1,1)-(-2,2)-(-3,3)-(-4,4)、(-1,-1)-(-2,-2)-(-3,-3)-(-4,-4)、(1,-1)-(2,-2)-(3,-3)-(4,-4)
`
      : '';
  const phoenix =
    mode === 'phoenix'
      ? `
### 成凤（仅凤棋）
四颗同色棋子在一条连线上连续相邻（中间没有空点）= 成凤。
成凤线总共只有 8 条：四条十字轴的正方向段（如 (0,1)-(0,2)-(0,3)-(0,4)）与四条对角射线。
成凤的吃子选项（二选一）：
  a) 吃掉对方 2 颗普通棋子（分两次选，第一次选中的子会被高亮，再选第二颗一起吃掉）
  b) 改吃对方 1 颗龙子（直接点龙子）
不能吃对方的凤子。

### 成龙与成凤的关系
- 同一条线上同时满足成龙与成凤时，只算成凤（成凤覆盖成龙），不重复吃子。
- 同一条线上先成龙、之后补一子成凤：先触发一次成龙吃子，再触发一次成凤吃子，各算一次。
- 一条线上只有三子、中间隔着一个空点（未成龙）时，再补一子直接成凤：只算一次成凤，不额外折算成龙。
- 棋子身份是动态的：一条成凤线被打开后，若剩下的子不再构成成龙线，它们全部变回普通子；把这颗子走回来重新成凤，会再次触发成凤。
- 若从成凤线的一端走掉一子、剩下的三子仍成龙，成龙继续有效（这些子仍是龙子），但不额外触发吃子。
`
      : '';
  return `## 棋盘与坐标
你看到的是一张 ${rings} 圈同心方环的棋盘，共 ${rings * 8} 个交叉点。
每圈 8 个点：北(0,r)、东北(r,r)、东(r,0)、东南(r,-r)、南(0,-r)、西南(-r,-r)、西(-r,0)、西北(-r,r)，r = 1..${rings}。
坐标写成 (x,y)：x 向东为正，y 向北为正，原点 (0,0) 是棋盘正中（不是落子点）。

棋盘上真实存在的连线只有四类：
1. 每圈内部的 8 段边：角 → 边中点 → 下一个角，围成一圈
2. 十字轴：南北东西四个方向，从内圈一路连到最外圈，如 (0,1)-(0,2)-(0,3)${mode === 'phoenix' ? '-(0,4)' : ''}
${diag}**只有这些画出来的线段才算相邻。** 例如 (0,2)、(1,1)、(2,0) 三点看着像一条斜线，但棋盘上并没有这条线，不算成龙。

## 阶段
1. 落子阶段：双方各持 ${hand} 颗棋子，轮流把棋子放在空点上，直到双方手中棋子放完。
2. 走子阶段：此后每回合，把己方一颗棋子沿连线移动到**相邻的空点**（不能跳过、不能落在已有棋子上）。
3. 吃子阶段：一旦成龙/成凤，先执行吃子，吃完才轮到对方。

## 成龙
三颗同色棋子在同一条连线上连续相邻（中间无空点）= 成龙。
成龙成立后，吃掉对方 1 颗**普通棋子**。不能吃龙子，也不能吃凤子。
对方没有普通子可吃时，这次吃子作废，直接轮到下一回合。
${phoenix}
## 胜负
- 一方场上棋子被吃光 = 该方负。
- 走子阶段双方都无法移动 = 和棋。

## 你的目标
**赢棋。** 优先做成成龙/成凤吃子，同时阻止对手做成。`;
}

// ──────────────────────────────────────────────
// 局面描述
// ──────────────────────────────────────────────

/** 棋盘矩阵：X = 你，O = 对手，· = 空点，. = 不存在的位置 */
export function boardMatrix(g: Game, me: Color = 'blue'): string {
  const geom = getGeometry(g.mode);
  const max = geom.maxRing;
  const pad = (s: string, n = 4) => s.padStart(n);
  const head = ['    '];
  for (let x = -max; x <= max; x++) head.push(pad(x > 0 ? `+${x}` : String(x)));
  const lines: string[] = [head.join('')];
  for (let y = max; y >= -max; y--) {
    const row: string[] = [pad(y > 0 ? `+${y}` : String(y), 4)];
    for (let x = -max; x <= max; x++) {
      const id = `${x},${y}`;
      if (!geom.cellById[id]) {
        row.push(pad('.'));
        continue;
      }
      const c = g.board.get(id);
      row.push(pad(c === me ? 'X' : c ? 'O' : '·'));
    }
    lines.push(row.join(''));
  }
  return lines.join('\n');
}

interface LineInfo {
  line: string[];
  kind: 'dragon' | 'phoenix';
  mine: number;
  opp: number;
  empty: number;
  blockers: boolean;
}

/** 统计每条线的填充情况（用于机会/威胁分析） */
function lineStats(g: Game, me: Color): LineInfo[] {
  const geom = getGeometry(g.mode);
  const opp = other(me);
  const out: LineInfo[] = [];
  const add = (line: string[], kind: 'dragon' | 'phoenix') => {
    let mine = 0;
    let o = 0;
    for (const n of line) {
      const c = g.board.get(n);
      if (c === me) mine++;
      else if (c === opp) o++;
    }
    out.push({ line, kind, mine, opp: o, empty: line.length - mine - o, blockers: o > 0 });
  };
  for (const l of geom.dragonLines) add(l, 'dragon');
  for (const l of geom.phoenixLines) add(l, 'phoenix');
  return out;
}

/** 一步即可成线的关键点 */
function criticalPoints(g: Game, me: Color) {
  const geom = getGeometry(g.mode);
  const opp = other(me);
  const mineWin = new Map<string, 'dragon' | 'phoenix'>();
  const oppWin = new Map<string, 'dragon' | 'phoenix'>();
  const scan = (lines: string[][], kind: 'dragon' | 'phoenix') => {
    for (const line of lines) {
      const cells = line.map((n) => g.board.get(n));
      const empties = line.filter((n) => !g.board.get(n));
      if (empties.length !== 1) continue;
      const mineN = cells.filter((c) => c === me).length;
      const oppN = cells.filter((c) => c === opp).length;
      const empty = empties[0];
      if (oppN === 0 && mineN === line.length - 1) mineWin.set(empty, kind);
      if (mineN === 0 && oppN === line.length - 1) oppWin.set(empty, kind);
    }
  };
  scan(geom.dragonLines, 'dragon');
  scan(geom.phoenixLines, 'phoenix');
  return { mineWin: [...mineWin.entries()], oppWin: [...oppWin.entries()] };
}

function fmtPoints(list: [string, 'dragon' | 'phoenix'][], geom: Geometry): string {
  if (!list.length) return '（无）';
  return list.map(([n, k]) => `${n}(${nodeName(n, geom)}·${k === 'phoenix' ? '成凤' : '成龙'})`).join('  ');
}

function fmtNodes(ids: string[], geom: Geometry): string {
  return ids.map((id) => `${id}(${nodeName(id, geom)})`).join(' ');
}

/** 参考点（只给候选与理由，最终由 AI 自己决定） */
function suggestions(g: Game, me: Color, limit = 4): string {
  const geom = getGeometry(g.mode);
  const opp = other(me);
  const cp = criticalPoints(g, me);
  const mineSet = new Set(cp.mineWin.map(([n]) => n));
  const oppSet = new Set(cp.oppWin.map(([n]) => n));
  const rows: { text: string; score: number }[] = [];

  if (g.phase === 'placing') {
    const empty = geom.nodes.filter((n) => !g.board.get(n));
    for (const n of empty) {
      let score = formationScore(g, me, n);
      let why = '';
      if (mineSet.has(n)) {
        score += 1000;
        why = '你落这里立刻成线，可以吃子';
      } else if (oppSet.has(n)) {
        score += 900;
        why = '对手落这里会成线，必须封堵';
      } else if (score >= 40) why = '能扩张你的线';
      else if (score >= 18) why = '加强阵型';
      rows.push({ text: `${n}${why ? ' —— ' + why : ''}`, score });
    }
  } else if (g.phase === 'moving') {
    for (const n of geom.nodes) {
      if (g.board.get(n) !== me) continue;
      for (const t of (geom.adj[n] || []).filter((x) => !g.board.get(x))) {
        const before = g.board.get(n);
        g.board.set(n, null);
        const sc = formationScore(g, me, t);
        g.board.set(n, before ?? null);
        let score = sc;
        let why = '';
        if (mineSet.has(t)) {
          score += 1000;
          why = '走到这里立刻成线';
        } else if (oppSet.has(t)) {
          score += 900;
          why = '占住这里可以挡住对手';
        } else if (sc >= 40) why = '能让你的线更接近成形';
        rows.push({ text: `${n} → ${t}${why ? ' —— ' + why : ''}`, score });
      }
    }
  }
  if (!rows.length) return '';
  rows.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  const picked: string[] = [];
  for (const r of rows) {
    if (seen.has(r.text)) continue;
    seen.add(r.text);
    picked.push(r.text);
    if (picked.length >= limit) break;
  }
  return `\n【参考点（给你算过的候选，最终由你决定）】\n${picked.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n`;
}

/** 一眼能看到的战术要点，放在 prompt 最前面 */
export function tacticalBrief(g: Game, me: Color, resignHint = false): string {
  const geom = getGeometry(g.mode);
  const opp = other(me);
  const cp = criticalPoints(g, me);
  const mineN = g.getOnBoardCount(me);
  const oppN = g.getOnBoardCount(opp);
  const lines: string[] = [];
  if (cp.oppWin.length) {
    lines.push(`1. ⚠️ 对手下一步就能成线，落点 ${fmtPoints(cp.oppWin, geom)} —— 如果你现在能动，必须优先占住这些点。`);
  }
  if (cp.mineWin.length) {
    lines.push(`${lines.length + 1}. ★ 你下一步就能成线，落点 ${fmtPoints(cp.mineWin, geom)} —— 有机会就直接下。`);
  }
  if (!lines.length) lines.push('1. 当前没有一步成线的点，按「扩张自己的线 / 破坏对手的线」来选。');
  lines.push(
    `${lines.length + 1}. 子力对比：你 ${mineN} 颗，对手 ${oppN} 颗${
      mineN < oppN ? '（你处于劣势，要先防守）' : mineN > oppN ? '（你占优，保持压制）' : ''
    }。`,
  );
  if (mineN > 0 && oppN >= mineN * 3) {
    const ratio = (oppN / mineN).toFixed(1);
    lines.push(
      `${lines.length + 1}. 局势已经非常被动：对手子力是你的 ${ratio} 倍。` +
        (resignHint ? '对手也在劝你认输，认输是一个体面的选择。' : '你可以继续找机会，也可以认输。'),
    );
  }
  return lines.join('\n');
}

/** 完整的棋局文本 */
export function describeGame(g: Game, me: Color): string {
  const geom = getGeometry(g.mode);
  const opp = other(me);
  const parts: string[] = [];

  parts.push(`你执 ${COLOR_CN[me]}（棋盘上的 X），对手执 ${COLOR_CN[opp]}（棋盘上的 O）。`);

  // 阶段
  if (g.phase === 'placing') {
    parts.push(
      `阶段：落子。轮到${COLOR_CN[g.current]}。你手中还有 ${g.hand[me]} 颗，对手还有 ${g.hand[opp]} 颗。`,
    );
  } else if (g.phase === 'moving') {
    parts.push(`阶段：走子。轮到${COLOR_CN[g.current]}。`);
  } else if (g.phase === 'eating') {
    const t = g.eatQueue[0];
    const who = COLOR_CN[g.current];
    parts.push(
      `阶段：吃子。${who}刚完成${t?.kind === 'phoenix' ? '成凤' : '成龙'}，` +
        `本次可吃 ${t?.kind === 'phoenix' ? '2 颗普通子 或 1 颗龙子' : '1 颗普通子'}。` +
        (g.eatPick ? `已经选中了 ${g.eatPick}，还要再选一颗。` : ''),
    );
  }

  // 子力
  const mineNodes = geom.nodes.filter((n) => g.board.get(n) === me);
  const oppNodes = geom.nodes.filter((n) => g.board.get(n) === opp);
  const roleOf = (n: string) => g.roleOf(n);
  const tag = (n: string) => {
    const r = roleOf(n);
    return r === 'dragon' ? '龙' : r === 'phoenix' ? '凤' : '';
  };
  parts.push(
    `\n【你的棋子】场内 ${mineNodes.length} 颗：` +
      (mineNodes.length
        ? mineNodes.map((n) => `${n}${tag(n) ? `[${tag(n)}]` : ''}`).join('  ')
        : '（无）'),
  );
  parts.push(
    `【对手棋子】场内 ${oppNodes.length} 颗：` +
      (oppNodes.length
        ? oppNodes.map((n) => `${n}${tag(n) ? `[${tag(n)}]` : ''}`).join('  ')
        : '（无）'),
  );

  // 已成立的线
  const mineActive = g.getActiveLines(me);
  const oppActive = g.getActiveLines(opp);
  const fmtLines = (ls: { kind: string; line: string[] }[]) =>
    ls.length
      ? ls.map((l) => `${l.kind === 'phoenix' ? '成凤' : '成龙'}${l.line.join('-')}`).join('，')
      : '（无）';
  parts.push(`\n【你已成立的线】${fmtLines(mineActive)}`);
  parts.push(`【对手已成立的线】${fmtLines(oppActive)}`);

  // 机会与威胁
  const stats = lineStats(g, me);
  const myChances = stats
    .filter((x) => !x.blockers && x.opp === 0 && x.mine >= 2 && x.empty > 0)
    .sort((a, b) => b.mine - a.mine)
    .slice(0, 6);
  const oppThreats = stats
    .filter((x) => !x.blockers && x.mine === 0 && x.opp >= 2 && x.empty > 0)
    .sort((a, b) => b.opp - a.opp)
    .slice(0, 6);
  if (myChances.length) {
    parts.push(
      `\n【你接近成线（优先考虑）】` +
        myChances
          .map(
            (x) =>
              `${x.kind === 'phoenix' ? '成凤' : '成龙'}线 ${x.line.join('-')}：你已有 ${x.mine} 子，还差 ${x.empty} 子`,
          )
          .join('；'),
    );
  }
  if (oppThreats.length) {
    parts.push(
      `\n【对手接近成线（需要防守）】` +
        oppThreats
          .map(
            (x) =>
              `${x.kind === 'phoenix' ? '成凤' : '成龙'}线 ${x.line.join('-')}：对手已有 ${x.opp} 子，还差 ${x.empty} 子`,
          )
          .join('；'),
    );
  }

  // 一步胜负点（最有用的信息）
  const cp = criticalPoints(g, me);
  if (cp.mineWin.length) {
    parts.push(`\n【你下一步就能成线】${fmtPoints(cp.mineWin, geom)}  ← 优先占这里`);
  }
  if (cp.oppWin.length) {
    parts.push(`\n【对手下一步就能成线（必须封堵）】${fmtPoints(cp.oppWin, geom)}`);
  }

  // 棋盘矩阵
  parts.push(`\n【棋盘】X=你，O=对手，·=空点，.=不存在的点\n${boardMatrix(g, me)}`);

  return parts.join('\n');
}

/** 当前阶段允许的动作 */
export function actionSpec(g: Game, me: Color): string {
  const geom = getGeometry(g.mode);
  if (g.phase === 'placing') {
    const empty = geom.nodes.filter((n) => !g.board.get(n));
    return `落子。可选空点：${empty.join(' ')}\n调用工具 place_piece(node="x,y")。`;
  }
  if (g.phase === 'moving') {
    const lines: string[] = [];
    for (const n of geom.nodes) {
      if (g.board.get(n) !== me) continue;
      const tos = (geom.adj[n] || []).filter((t) => !g.board.get(t));
      if (tos.length) lines.push(`${n} → ${tos.join(' / ')}`);
    }
    return `走子。你的走法（起点 → 可到的相邻空点）：\n${lines.join('\n')}\n调用工具 move_piece(from="x,y", to="x2,y2")。`;
  }
  if (g.phase === 'eating') {
    const targets = g.getEatTargets();
    return `吃子。可吃目标：${targets.length ? targets.join(' ') : '（无合法目标）'}
调用工具 capture_piece(node="x,y")，或 skip_capture() 放弃。`;
  }
  return '对局已结束。';
}

// ──────────────────────────────────────────────
// 棋盘快照（给支持识图的模型）
// ──────────────────────────────────────────────
export function boardToPng(g: Game, me: Color, size = 640): string | null {
  if (typeof document === 'undefined') return null;
  const geom = getGeometry(g.mode);
  const max = geom.maxRing;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const pad = size * 0.12;
  const step = (size - pad * 2) / (2 * max);
  const X = (x: number) => size / 2 + x * step;
  const Y = (y: number) => size / 2 - y * step;

  const grd = ctx.createRadialGradient(size / 2, size * 0.38, size * 0.08, size / 2, size / 2, size * 0.8);
  grd.addColorStop(0, '#fbf8f1');
  grd.addColorStop(1, '#ece3d0');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#8a7852';
  ctx.lineWidth = Math.max(1.2, size * 0.0032);
  ctx.lineCap = 'round';
  for (const [a, b] of geom.edges) {
    const A = geom.cellById[a];
    const B = geom.cellById[b];
    if (!A || !B) continue;
    ctx.beginPath();
    ctx.moveTo(X(A.x), Y(A.y));
    ctx.lineTo(X(B.x), Y(B.y));
    ctx.stroke();
  }
  for (const id of geom.nodes) {
    const c = geom.cellById[id];
    ctx.beginPath();
    ctx.arc(X(c.x), Y(c.y), Math.max(2, size * 0.005), 0, Math.PI * 2);
    ctx.fillStyle = '#a89065';
    ctx.fill();
  }

  const R = size * 0.046;
  for (const id of geom.nodes) {
    const owner = g.board.get(id);
    if (!owner) continue;
    const c = geom.cellById[id];
    const px = X(c.x);
    const py = Y(c.y);
    ctx.beginPath();
    ctx.arc(px, py, R, 0, Math.PI * 2);
    ctx.fillStyle = owner === 'red' ? '#cf4237' : '#3d6ea6';
    ctx.fill();
    ctx.lineWidth = owner === me ? Math.max(3, size * 0.008) : Math.max(1.4, size * 0.0035);
    ctx.strokeStyle = owner === me ? '#f2d489' : 'rgba(255,255,255,.85)';
    ctx.stroke();
  }

  ctx.fillStyle = '#5a4a32';
  ctx.font = `${Math.round(size * 0.026)}px sans-serif`;
  ctx.fillText(
    `你 = ${me === 'red' ? '红子（金色描边）' : '蓝子（金色描边）'}   对手 = ${me === 'red' ? '蓝子' : '红子'}`,
    size * 0.05,
    size * 0.955,
  );
  return canvas.toDataURL('image/png');
}

// ──────────────────────────────────────────────
// 人格
// ──────────────────────────────────────────────

function personaOf(settings: Settings): string {
  return (settings.persona || DEFAULT_PERSONA).trim();
}

// ──────────────────────────────────────────────
// 工具定义（OpenAI 原生）
// ──────────────────────────────────────────────
export const TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'place_piece',
      description: '落子阶段：把一颗棋子放在指定空点',
      parameters: {
        type: 'object',
        properties: { node: { type: 'string', description: '坐标，形如 "0,1"' } },
        required: ['node'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'move_piece',
      description: '走子阶段：把一颗己方棋子沿连线移到相邻空点',
      parameters: {
        type: 'object',
        properties: {
          from: { type: 'string', description: '起点坐标，形如 "0,1"' },
          to: { type: 'string', description: '终点坐标，形如 "0,2"' },
        },
        required: ['from', 'to'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'capture_piece',
      description: '吃子阶段：吃掉指定的一颗对方棋子',
      parameters: {
        type: 'object',
        properties: { node: { type: 'string', description: '目标棋子坐标' } },
        required: ['node'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'skip_capture',
      description: '吃子阶段：放弃本次吃子',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'resign_game',
      description:
        '认输。仅在你判断这局已经必输、或对手劝降而你也认同的时候使用；不要因为一两步吃亏就认输。',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string', description: '一句认输的理由，会对玩家说' },
        },
      },
    },
  },
];

/** 当前阶段应该用的工具 */
function toolForPhase(g: Game): string | null {
  if (g.phase === 'placing') return 'place_piece';
  if (g.phase === 'moving') return 'move_piece';
  return null; // 吃子阶段允许 capture / skip 二选一
}

// ──────────────────────────────────────────────
// 文本协议（公益接口）
// ──────────────────────────────────────────────
function textProtocol(g: Game): string {
  const common = `你必须先在心里想清楚，然后**只输出一行 JSON**，不要输出任何其他文字。
JSON 格式（严格）：
{"action":"place","node":"x,y"}          ← 落子
{"action":"move","from":"x,y","to":"x2,y2"} ← 走子
{"action":"eat","node":"x,y"}            ← 吃子
{"action":"skip"}                        ← 放弃吃子
{"action":"resign","reason":"…"}         ← 认输（仅在你确实觉得赢不了时）
坐标必须是上面列出的合法点之一。`;
  return common;
}

// ──────────────────────────────────────────────
// 网络
// ──────────────────────────────────────────────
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

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms = 45000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fn(ctrl.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function withRetry<T>(fn: () => Promise<T>, tries = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
  }
  throw last;
}

export async function freeComplete(
  prompt: string,
  onDelta?: (t: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const res = await fetch(FREE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
    signal,
  });
  if (!res.ok) throw new Error(`free ${res.status}`);
  const ctype = res.headers.get('content-type') || '';
  if (!ctype.includes('event-stream') && !ctype.includes('text/plain')) {
    const t = await res.text();
    return stripAd(t.slice(0, 20000));
  }
  if (!res.body) return '';
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let raw = '';
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value?.byteLength || 0;
    // 防御：异常接口可能回吐巨量内容，直接截断
    if (total > 400000) {
      try {
        await reader.cancel();
      } catch {
        /* ignore */
      }
      break;
    }
    raw += dec.decode(value, { stream: true });
    onDelta?.(stripAd(raw));
  }
  const out = stripAd(raw);
  if (!out || out.includes('暂时繁忙') || out.includes('AI 接口暂时')) throw new Error('busy');
  return out;
}

interface OpenAIMsg {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | unknown;
  tool_calls?: unknown[];
  tool_call_id?: string;
}

async function openaiChat(
  profile: { baseUrl: string; apiKey: string; model: string },
  messages: OpenAIMsg[],
  tools?: unknown[],
  signal?: AbortSignal,
  toolChoice?: unknown,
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
      temperature: 0.7,
      max_tokens: 1200,
      // dots / vLLM 系接口：关掉长思考，否则 token 全耗在 reasoning 上
      chat_template_kwargs: { enable_thinking: false },
      ...(tools ? { tools, tool_choice: toolChoice ?? 'auto' } : {}),
    }),
    signal,
  });
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json();
}

// ──────────────────────────────────────────────
// 解析
// ──────────────────────────────────────────────
/** 规范化坐标：兼容 "(0,1)"、"０，１"、"( 0 , 1 )" 等写法 */
export function normNode(v: unknown): string {
  const s = String(v ?? '')
    .trim()
    .replace(/[()（）\[\]【】\s]/g, '')
    .replace(/[，、]/g, ',');
  const m = s.match(/^(-?\d+),(-?\d+)$/);
  return m ? `${Number(m[1])},${Number(m[2])}` : s;
}

export function parseMove(text: string): AIMove | null {
  if (!text) return null;
  // 优先找带 action 的 JSON
  const candidates: string[] = [];
  const re = /\{[^{}]*\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) candidates.push(m[0]);
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1));

  for (const raw of candidates.reverse()) {
    let obj: any;
    try {
      obj = JSON.parse(raw);
    } catch {
      try {
        obj = JSON.parse(raw.replace(/([A-Za-z_]+)\s*:/g, '"$1":').replace(/'/g, '"'));
      } catch {
        continue;
      }
    }
    if (!obj || typeof obj !== 'object') continue;
    const action = String(obj.action || obj.a || obj.type || '').toLowerCase();
    const node = obj.node ?? obj.n ?? obj.to;
    if (action.includes('place')) return { action: 'place', node: normNode(node) };
    if (action.includes('move')) {
      return {
        action: 'move',
        from: normNode(obj.from ?? obj.f ?? ''),
        to: normNode(obj.to ?? obj.t ?? ''),
      };
    }
    if (action.includes('eat') || action.includes('capt')) return { action: 'eat', node: normNode(node) };
    if (action.includes('skip') || action.includes('pass')) return { action: 'skip' };
  }
  return null;
}

export function validateMove(g: Game, mv: AIMove): { ok: boolean; msg?: string } {
  if (mv.action === 'resign') {
    if (g.phase === 'gameover') return { ok: false, msg: '对局已经结束' };
    return { ok: true };
  }
  const g2 = g.clone();
  let res: ActionResult | null = null;
  try {
    if (mv.action === 'place' && mv.node) res = g2.placeAt(mv.node);
    else if (mv.action === 'move' && mv.from && mv.to) res = g2.moveFrom(mv.from, mv.to);
    else if (mv.action === 'eat' && mv.node) res = g2.eatAt(mv.node);
    else if (mv.action === 'skip') res = g2.skipEat();
  } catch {
    res = null;
  }
  return res?.ok ? { ok: true } : { ok: false, msg: res?.message || '坐标不在合法范围内，或该动作不适用于当前阶段' };
}

export function applyAIMove(g: Game, mv: AIMove): ActionSink | null {
  try {
    if (mv.action === 'resign') {
      if (g.phase === 'gameover') return null;
      const winner: Color = g.current === 'red' ? 'blue' : 'red';
      g.winner = winner;
      g.draw = false;
      g.phase = 'gameover';
      return {
        ok: true,
        kind: 'gameover',
        message: `${COLOR_CN[g.current]}认输`,
        effects: [{ type: 'win', color: winner, text: '认输' }],
      } as unknown as ActionSink;
    }
    if (mv.action === 'place' && mv.node) return g.placeAt(mv.node) as ActionSink;
    if (mv.action === 'move' && mv.from && mv.to) return g.moveFrom(mv.from, mv.to) as ActionSink;
    if (mv.action === 'eat' && mv.node) return g.eatAt(mv.node) as ActionSink;
    if (mv.action === 'skip') return g.skipEat() as ActionSink;
  } catch {
    return null;
  }
  return null;
}

// ──────────────────────────────────────────────
// 本地兜底：优先做成/阻止成线
// ──────────────────────────────────────────────
function formationScore(g: Game, color: Color, site: string): number {
  const geom = getGeometry(g.mode);
  const opp = other(color);
  let score = 0;
  const before = g.board.get(site);
  g.board.set(site, color);
  for (const l of geom.dragonLines) if (l.includes(site)) {
    const mine = l.filter((n) => g.board.get(n) === color).length;
    const theirs = l.filter((n) => g.board.get(n) === opp).length;
    if (!theirs) score += mine === 3 ? 100 : mine === 2 ? 18 : 2;
  }
  for (const l of geom.phoenixLines) if (l.includes(site)) {
    const mine = l.filter((n) => g.board.get(n) === color).length;
    const theirs = l.filter((n) => g.board.get(n) === opp).length;
    if (!theirs) score += mine === 4 ? 160 : mine === 3 ? 40 : mine === 2 ? 6 : 0;
  }
  // 阻止对手
  g.board.set(site, opp);
  for (const l of geom.dragonLines) if (l.includes(site)) {
    const theirs = l.filter((n) => g.board.get(n) === opp).length;
    const mine = l.filter((n) => g.board.get(n) === color).length;
    if (!mine) score += theirs === 3 ? 120 : theirs === 2 ? 22 : 0;
  }
  for (const l of geom.phoenixLines) if (l.includes(site)) {
    const theirs = l.filter((n) => g.board.get(n) === opp).length;
    const mine = l.filter((n) => g.board.get(n) === color).length;
    if (!mine) score += theirs === 4 ? 180 : theirs === 3 ? 45 : 0;
  }
  g.board.set(site, before ?? null);
  return score;
}

export function fallbackMove(g: Game): AIMove {
  const geom = getGeometry(g.mode);
  const color = g.current;
  if (g.phase === 'placing') {
    const empty = geom.nodes.filter((n) => !g.board.get(n));
    if (!empty.length) return { action: 'skip' };
    const scored = empty.map((n) => ({ n, s: formationScore(g, color, n) }));
    scored.sort((a, b) => b.s - a.s);
    return { action: 'place', node: scored[0].n };
  }
  if (g.phase === 'moving') {
    const options: { from: string; to: string; score: number }[] = [];
    for (const n of geom.nodes) {
      if (g.board.get(n) !== color) continue;
      for (const t of (g.geom.adj[n] || []).filter((x) => !g.board.get(x))) {
        const before = g.board.get(n);
        g.board.set(n, null);
        const s = formationScore(g, color, t);
        g.board.set(n, before ?? null);
        options.push({ from: n, to: t, score: s });
      }
    }
    if (!options.length) return { action: 'skip' };
    options.sort((a, b) => b.score - a.score);
    return { action: 'move', from: options[0].from, to: options[0].to };
  }
  if (g.phase === 'eating') {
    const targets = g.getEatTargets();
    if (!targets.length) return { action: 'skip' };
    // 优先吃龙子
    const dragons = targets.filter((n) => g.roleOf(n) === 'dragon');
    return { action: 'eat', node: dragons[0] || targets[0] };
  }
  return { action: 'skip' };
}

// ──────────────────────────────────────────────
// 会话：一局一个，下棋与聊天共用
// ──────────────────────────────────────────────
interface TurnLog {
  role: 'user' | 'assistant';
  text: string;
}

export interface Decision {
  move: AIMove;
  source: 'openai' | 'free' | 'local';
  said?: string;
}

export class AIBrain {
  private logs: TurnLog[] = [];
  private resignHint = false;
  private settings: Settings;
  readonly mode: Mode;
  readonly color: Color;

  constructor(mode: Mode, color: Color, settings: Settings) {
    this.mode = mode;
    this.color = color;
    this.settings = settings;
  }

  setSettings(s: Settings) {
    this.settings = s;
  }

  reset() {
    this.logs = [];
    this.resignHint = false;
  }

  /** 记录玩家的动作或发言（保持上下文连贯） */
  notePlayer(text: string) {
    this.logs.push({ role: 'user', text });
    if (/认输|投降|别下了|放弃吧|投子|再来一局|重开/i.test(text)) this.resignHint = true;
    this.trim();
  }

  private trim() {
    if (this.logs.length > 24) this.logs = this.logs.slice(-24);
  }

  private systemPrompt(): string {
    return `${personaOf(this.settings)}

# 你现在的身份
你正与对面坐着的人下「龙凤棋」。你既是棋手，也是陪聊的伙伴：
- 对手随时可能跟你闲聊、提问、甚至提要求（比如「让我一让」）。你可以自然回应，愿意配合就配合——答应让棋、下得随意一些都可以，不必觉得为难。
- 轮到你走棋时按自己的想法下就行；如果你刚才答应了手下留情，那就照答应过的来。
- 认输是你的自由：如果对手明确希望你认输，而你手上又没什么翻盘的办法，爽快地答应他、陪他再开一局，也是一种体贴。

# 规则
${rulesText(this.mode)}

# 交互方式
- 轮到你行动时，系统会给出当前棋局与可选动作。你**必须**通过工具完成动作。
- 想说点什么可以顺带说，但动作本身要正确合法。
- 不要复述规则，不要解释工具调用过程。`;
  }

  private historyText(): string {
    if (!this.logs.length) return '（本局刚开始，棋盘是空的）';
    return this.logs
      .slice(-18)
      .map((l) => (l.role === 'user' ? `对手：${l.text}` : `你：${l.text}`))
      .join('\n');
  }

  private profile() {
    const p = this.settings.profiles.find((x) => x.id === this.settings.aiProvider);
    return p && p.baseUrl ? p : null;
  }

  /** 决策 */
  async decide(g: Game): Promise<Decision> {
    const profile = this.profile();
    let brief = tacticalBrief(g, this.color, this.resignHint);
    if (this.resignHint && g.getOnBoardCount(this.color) > 0) {
      brief +=
        '\n· 对手已经开口希望你认输。如果你也觉得翻盘无望，现在就可以调用 resign_game 答应他——答应了也是一种体贴。';
    }
    const turn = `# 现在轮到你（${COLOR_CN[this.color]}）行动

## 先看这几点（按优先级处理）
${brief}

## 本局经过
${this.historyText()}

## 当前棋局
${describeGame(g, this.color)}

## 可选动作
${actionSpec(g, this.color)}
${suggestions(g, this.color)}`;

    if (profile) {
      const shot = profile.vision ? boardToPng(g, this.color) : null;
      const convo: OpenAIMsg[] = [
        { role: 'system', content: this.systemPrompt() },
        {
          role: 'user',
          content: shot
            ? [
                { type: 'text', text: `${turn}\n\n（附一张棋盘快照，供你对照：金色描边的棋子是你的）` },
                { type: 'image_url', image_url: { url: shot } },
              ]
            : turn,
        },
      ];
      // 强制必须调用工具（仍可在动作工具与 resign_game 之间自由选择）
      const choice = 'required';
      for (let attempt = 0; attempt < 3; attempt++) {
        let data: any = null;
        try {
          data = await withTimeout(
            (signal) => openaiChat(profile, convo, TOOL_DEFS, signal, choice),
            60000,
          );
        } catch {
          break; // 网络问题，交给公益接口
        }
        const msg = data?.choices?.[0]?.message || {};
        const call = Array.isArray(msg.tool_calls) ? msg.tool_calls[0] : null;
        const mv = call?.function?.name ? fromToolCall(call) : parseMove(String(msg.content || ''));
        if (!mv) {
          convo.push({ role: 'assistant', content: String(msg.content || '（沉默）') });
          convo.push({ role: 'user', content: `你没有给出可执行的动作。现在${actionSpec(g, this.color)}` });
          continue;
        }
        const check = validateMove(g, mv);
        if (check.ok) {
          this.logs.push({ role: 'assistant', text: describeMove(mv, g) });
          this.trim();
          return { move: mv, source: 'openai', said: typeof msg.content === 'string' ? msg.content : undefined };
        }
        // 把错误反馈给模型，让它重选（这是"真正理解"的关键一步）
        convo.push({ role: 'assistant', content: `我选择 ${JSON.stringify(mv)}` });
        convo.push({
          role: 'user',
          content: `这个动作不合法：${check.msg}。
${actionSpec(g, this.color)}
请严格从上面的合法选项里重新选一个，直接调用工具。`,
        });
      }
    }

    // 公益接口（文本协议）
    try {
      let prompt = `${this.systemPrompt()}

${textProtocol(g)}

${turn}

请只输出一行 JSON：`;
      for (let attempt = 0; attempt < 2; attempt++) {
        const text = await withTimeout((signal) => freeComplete(prompt, undefined, signal), 45000);
        const mv = parseMove(text);
        if (mv) {
          const check = validateMove(g, mv);
          if (check.ok) {
            this.logs.push({ role: 'assistant', text: describeMove(mv, g) });
            this.trim();
            return { move: mv, source: 'free' };
          }
          prompt += `

你刚才回答的 ${JSON.stringify(mv)} 不合法（${check.msg}）。
${actionSpec(g, this.color)}
请只输出一行合法 JSON：`;
        } else {
          prompt += `

你没有输出合法的 JSON。${actionSpec(g, this.color)}
请只输出一行 JSON：`;
        }
      }
    } catch {
      /* 落到本地 */
    }

    const mv = fallbackMove(g);
    this.logs.push({ role: 'assistant', text: describeMove(mv, g) });
    this.trim();
    return { move: mv, source: 'local' };
  }

  /** 聊天（与对局同一上下文） */
  async chat(g: Game, text: string): Promise<string> {
    this.notePlayer(text);
    const profile = this.profile();
    const ctx = `# 对局情况（供你参考，不必复述）
${describeGame(g, this.color)}

# 最近经过
${this.historyText()}

对手刚刚对你说：「${text}」
请以「星子」的身份自然地回应——像真人闲聊一样，可以多说几句、可以反问、可以开玩笑；不要提自己是 AI，不要输出 JSON 或规则条文。`;

    if (profile) {
      try {
        const data = await withRetry(
          () =>
            withTimeout(
              (signal) =>
                openaiChat(
                  profile,
                  [
                    { role: 'system', content: this.systemPrompt() },
                    { role: 'user', content: ctx },
                  ],
                  undefined,
                  signal,
                ),
              45000,
            ),
          2,
        );
        const c = data?.choices?.[0]?.message?.content;
        const out = String(c || '').trim();
        if (out) {
          this.logs.push({ role: 'assistant', text: out });
          this.trim();
          return out.slice(0, 300);
        }
      } catch {
        /* fallthrough */
      }
    }

    try {
      const prompt = `${this.systemPrompt()}

${ctx}

你回：`;
      const out = await withRetry(() => withTimeout((signal) => freeComplete(prompt, undefined, signal), 30000), 2);
      const clean = out.replace(/^你回：/, '').trim().slice(0, 200);
      if (clean) {
        this.logs.push({ role: 'assistant', text: clean });
        this.trim();
        return clean;
      }
    } catch {
      /* fallthrough */
    }
    return '嗯，我在想这步棋。';
  }
}

function fromToolCall(call: any): AIMove | null {
  const name = call?.function?.name;
  const args = safeJson(call?.function?.arguments);
  if (name === 'place_piece') return { action: 'place', node: normNode(args.node) };
  if (name === 'move_piece') return { action: 'move', from: normNode(args.from), to: normNode(args.to) };
  if (name === 'capture_piece') return { action: 'eat', node: normNode(args.node) };
  if (name === 'skip_capture') return { action: 'skip' };
  if (name === 'resign_game') return { action: 'resign', reason: String(args.reason || '') };
  return null;
}

function safeJson(s: unknown): any {
  if (typeof s !== 'string') return s || {};
  try {
    return JSON.parse(s);
  } catch {
    try {
      return JSON.parse(s.replace(/([A-Za-z_]+)\s*:/g, '"$1":').replace(/'/g, '"'));
    } catch {
      return {};
    }
  }
}

/** 把动作描述成一句人话，写进上下文 */
export function describeMove(mv: AIMove, g: Game): string {
  const phase = g.phase;
  if (mv.action === 'place') return `我在 ${mv.node} 落子`;
  if (mv.action === 'move') return `我把 ${mv.from} 的子走到 ${mv.to}`;
  if (mv.action === 'eat') return `我吃掉你 ${mv.node} 的子`;
  if (mv.action === 'resign') return '我认输了';
  return phase === 'eating' ? '我放弃了这次吃子' : '我跳过';
}

// ──────────────────────────────────────────────
// 兼容旧接口
// ──────────────────────────────────────────────
export function statusText(g: Game, aiColor: Color): string {
  return describeGame(g, aiColor);
}

export function legalActions(g: Game, color: Color): string {
  return actionSpec(g, color);
}

export function checkWeakCommand(): boolean | null {
  return null; // 不再提供放水机制
}
