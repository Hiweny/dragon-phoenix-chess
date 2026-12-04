import {
  getGeometry,
  lineKey,
  type Color,
  type Geometry,
  type Mode,
} from './geometry';

export type Phase = 'placing' | 'moving' | 'eating' | 'gameover';
export type Role = 'normal' | 'dragon' | 'phoenix';

export interface EatTask {
  kind: 'dragon' | 'phoenix';
  line: string[];
}

export type EffectType =
  | 'place'
  | 'move'
  | 'capture'
  | 'dragon'
  | 'phoenix'
  | 'win'
  | 'draw'
  | 'pass'
  | 'turn';

export interface Effect {
  type: EffectType;
  node?: string;
  from?: string;
  to?: string;
  color?: Color;
  lines?: string[][];
  text?: string;
}

export type ActionSink = ActionResult;

export interface ActionResult {
  ok: boolean;
  kind:
    | 'place'
    | 'move'
    | 'eat'
    | 'select'
    | 'deselect'
    | 'skip'
    | 'error'
    | 'gameover';
  message: string;
  effects: Effect[];
}

export interface SerializedGame {
  v: 2;
  mode: Mode;
  phase: Phase;
  current: Color;
  board: Record<string, Color>;
  hand: Record<Color, number>;
  winner: Color | null;
  draw: boolean;
  eatQueue: EatTask[];
  eatPick: string | null;
  passStreak: number;
  moveNo: number;
  lastMove: { type: 'place' | 'move'; node?: string; from?: string; to?: string } | null;
}

const other = (c: Color): Color => (c === 'red' ? 'blue' : 'red');

const COLOR_NAME: Record<Color, string> = { red: '红方', blue: '蓝方' };

/** 被成凤线覆盖的成龙线不单独触发（成凤优先） */
function buildEatTasks(newDragon: string[][], newPhoenix: string[][]): EatTask[] {
  const tasks: EatTask[] = newPhoenix.map((line) => ({ kind: 'phoenix' as const, line }));
  const phoenixSets = newPhoenix.map((l) => new Set(l));
  for (const d of newDragon) {
    const covered = phoenixSets.some((ps) => d.every((n) => ps.has(n)));
    if (!covered) tasks.push({ kind: 'dragon', line: d });
  }
  return tasks;
}

export class Game {
  readonly mode: Mode;
  readonly geom: Geometry;
  phase: Phase = 'placing';
  current: Color = 'red';
  board: Map<string, Color | null> = new Map();
  hand: Record<Color, number>;
  winner: Color | null = null;
  draw = false;
  eatQueue: EatTask[] = [];
  eatPick: string | null = null;
  selected: string | null = null;
  passStreak = 0;
  moveNo = 0;
  lastMove: SerializedGame['lastMove'] = null;
  lastFormation: { dragon: string[][]; phoenix: string[][] } = { dragon: [], phoenix: [] };

  private activeCache: Record<Color, { dragon: string[][]; phoenix: string[][] }> | null = null;

  constructor(mode: Mode = 'dragon', state?: SerializedGame) {
    this.mode = mode;
    this.geom = getGeometry(mode);
    const handCount = mode === 'dragon' ? 9 : 12;
    this.hand = { red: handCount, blue: handCount };
    this.resetBoard();
    if (state) this.load(state);
  }

  private resetBoard() {
    this.board = new Map();
    for (const id of this.geom.nodes) this.board.set(id, null);
  }

  // ── 基础查询 ────────────────────────────────────────────

  getAllNodes() {
    return this.geom.nodes;
  }

  getOpponent(c: Color) {
    return other(c);
  }

  getOnBoardCount(c: Color) {
    let n = 0;
    for (const [, v] of this.board) if (v === c) n++;
    return n;
  }

  getPhase() {
    return this.phase;
  }

  getCurrent() {
    return this.current;
  }

  private invalidate() {
    this.activeCache = null;
  }

  /** 当前成立（全同色）的成龙线 / 成凤线 */
  activeFor(color: Color): { dragon: string[][]; phoenix: string[][] } {
    if (!this.activeCache) {
      this.activeCache = {
        red: { dragon: [], phoenix: [] },
        blue: { dragon: [], phoenix: [] },
      };
      for (const line of this.geom.dragonLines) {
        const c = this.board.get(line[0]);
        if (c && line.every((n) => this.board.get(n) === c)) {
          this.activeCache[c].dragon.push(line);
        }
      }
      for (const line of this.geom.phoenixLines) {
        const c = this.board.get(line[0]);
        if (c && line.every((n) => this.board.get(n) === c)) {
          this.activeCache[c].phoenix.push(line);
        }
      }
    }
    return this.activeCache[color];
  }

  /** 棋子角色：凤子优先于龙子 */
  roleOf(node: string): Role {
    const color = this.board.get(node);
    if (!color) return 'normal';
    const act = this.activeFor(color);
    if (act.phoenix.some((l) => l.includes(node))) return 'phoenix';
    if (act.dragon.some((l) => l.includes(node))) return 'dragon';
    return 'normal';
  }

  /** 全盘棋子信息，供渲染 */
  getPieces() {
    const out: { node: string; color: Color; role: Role }[] = [];
    for (const [node, color] of this.board) {
      if (color) out.push({ node, color, role: this.roleOf(node) });
    }
    return out;
  }

  /** 当前成立的所有线（用于棋盘描光） */
  getActiveLines(color?: Color) {
    const colors: Color[] = color ? [color] : ['red', 'blue'];
    const out: { color: Color; kind: 'dragon' | 'phoenix'; line: string[] }[] = [];
    for (const c of colors) {
      const act = this.activeFor(c);
      for (const line of act.dragon) out.push({ color: c, kind: 'dragon', line });
      for (const line of act.phoenix) out.push({ color: c, kind: 'phoenix', line });
    }
    return out;
  }

  getLegalMoves(node: string): string[] {
    if (this.phase !== 'moving') return [];
    if (this.board.get(node) !== this.current) return [];
    return (this.geom.adj[node] || []).filter((n) => !this.board.get(n));
  }

  hasMove(node: string) {
    return this.getLegalMoves(node).length > 0;
  }

  hasAnyMove(color: Color): boolean {
    for (const [node, c] of this.board) {
      if (c !== color) continue;
      if ((this.geom.adj[node] || []).some((n) => !this.board.get(n))) return true;
    }
    return false;
  }

  /** 当前吃子任务可点的目标 */
  getEatTargets(): string[] {
    if (this.phase !== 'eating') return [];
    const task = this.eatQueue[0];
    if (!task) return [];
    const opp = other(this.current);
    const out: string[] = [];
    for (const [node, c] of this.board) {
      if (c !== opp) continue;
      const role = this.roleOf(node);
      if (task.kind === 'dragon') {
        if (role === 'normal') out.push(node);
      } else {
        if (role !== 'phoenix') out.push(node);
      }
    }
    return out;
  }

  private hasEatable(kind: 'dragon' | 'phoenix'): boolean {
    const opp = other(this.current);
    for (const [node, c] of this.board) {
      if (c !== opp) continue;
      const role = this.roleOf(node);
      if (kind === 'dragon' ? role === 'normal' : role !== 'phoenix') return true;
    }
    return false;
  }

  private eatableNormals(color: Color): string[] {
    const out: string[] = [];
    for (const [node, c] of this.board) {
      if (c === color && this.roleOf(node) === 'normal') out.push(node);
    }
    return out;
  }

  // ── 操作 ────────────────────────────────────────────────

  click(node: string): ActionResult {
    if (this.phase === 'gameover') return this.err('对局已结束');
    if (!this.geom.cellById[node]) return this.err('无效的位置');
    if (this.phase === 'placing') return this.placeAt(node);
    if (this.phase === 'eating') return this.eatAt(node);

    // moving
    const owner = this.board.get(node);
    if (this.selected === null) {
      if (owner !== this.current) return this.err('请选择自己的棋子');
      if (!this.hasMove(node)) return this.err('该棋子无处可走');
      this.selected = node;
      return {
        ok: true,
        kind: 'select',
        message: '已选中棋子',
        effects: [{ type: 'turn', node }],
      };
    }
    if (node === this.selected) {
      this.selected = null;
      return { ok: true, kind: 'deselect', message: '已取消选择', effects: [] };
    }
    if (owner === this.current) {
      if (!this.hasMove(node)) return this.err('该棋子无处可走');
      this.selected = node;
      return { ok: true, kind: 'select', message: '已切换棋子', effects: [] };
    }
    return this.moveFrom(this.selected, node);
  }

  placeAt(node: string): ActionResult {
    if (this.phase !== 'placing') return this.err('当前不是落子阶段');
    if (this.board.get(node)) return this.err('该位置已有棋子');
    if (this.hand[this.current] <= 0) return this.err('手中已无棋子');

    const color = this.current;
    const prevD = new Set(this.activeFor(color).dragon.map(lineKey));
    const prevP = new Set(this.activeFor(color).phoenix.map(lineKey));

    this.board.set(node, color);
    this.hand[color]--;
    this.invalidate();
    this.selected = null;
    this.lastMove = { type: 'place', node };
    this.moveNo++;
    this.passStreak = 0;

    const newD = this.activeFor(color).dragon.filter((l) => !prevD.has(lineKey(l)));
    const newP = this.activeFor(color).phoenix.filter((l) => !prevP.has(lineKey(l)));
    this.lastFormation = { dragon: newD, phoenix: newP };

    const effects: Effect[] = [{ type: 'place', node, color }];
    return this.finishAction(color, 'place', effects, newD, newP, `${COLOR_NAME[color]}落子`);
  }

  moveFrom(from: string, to: string): ActionResult {
    if (this.phase !== 'moving') return this.err('当前不是走子阶段');
    if (this.board.get(from) !== this.current) return this.err('只能移动自己的棋子');
    if (!(this.geom.adj[from] || []).includes(to)) return this.err('只能移动到相邻的空位');
    if (this.board.get(to)) return this.err('目标位置已被占据');

    const color = this.current;
    const prevD = new Set(this.activeFor(color).dragon.map(lineKey));
    const prevP = new Set(this.activeFor(color).phoenix.map(lineKey));

    this.board.set(from, null);
    this.board.set(to, color);
    this.invalidate();
    this.selected = null;
    this.lastMove = { type: 'move', from, to };
    this.moveNo++;
    this.passStreak = 0;

    const newD = this.activeFor(color).dragon.filter((l) => !prevD.has(lineKey(l)));
    const newP = this.activeFor(color).phoenix.filter((l) => !prevP.has(lineKey(l)));
    this.lastFormation = { dragon: newD, phoenix: newP };

    const effects: Effect[] = [{ type: 'move', from, to, color }];
    return this.finishAction(color, 'move', effects, newD, newP, `${COLOR_NAME[color]}走子`);
  }

  private finishAction(
    color: Color,
    kind: 'place' | 'move',
    effects: Effect[],
    newD: string[][],
    newP: string[][],
    baseMsg: string,
  ): ActionResult {
    const tasks = buildEatTasks(newD, newP);
    if (tasks.length === 0) {
      this.afterTurn(effects);
      return {
        ok: true,
        kind,
        message: baseMsg,
        effects,
      };
    }

    this.eatQueue = tasks;
    this.eatPick = null;
    this.phase = 'eating';
    for (const t of tasks) {
      if (t.kind === 'phoenix') effects.push({ type: 'phoenix', lines: [t.line], color });
      else effects.push({ type: 'dragon', lines: [t.line], color });
    }

    const parts: string[] = [];
    const nP = newP.length;
    const nD = tasks.filter((t) => t.kind === 'dragon').length;
    if (nP > 0) parts.push(`成凤×${nP}`);
    if (nD > 0) parts.push(`成龙×${nD}`);
    this.resolveQueue(effects);

    if (this.phase === 'gameover') {
      return { ok: true, kind: 'gameover', message: `${baseMsg}，${parts.join('、')}`, effects };
    }
    if (this.phase !== 'eating') {
      return { ok: true, kind, message: `${baseMsg}，${parts.join('、')}（无可吃棋子）`, effects };
    }
    return {
      ok: true,
      kind,
      message: `${baseMsg}，${parts.join('、')}`,
      effects,
    };
  }

  eatAt(node: string): ActionResult {
    if (this.phase !== 'eating') return this.err('当前不是吃子阶段');
    const task = this.eatQueue[0];
    if (!task) return this.err('没有待执行的吃子');
    const opp = other(this.current);
    if (this.board.get(node) !== opp) return this.err('只能吃对方的棋子');

    const role = this.roleOf(node);
    const effects: Effect[] = [];
    const msgPrefix = `${COLOR_NAME[this.current]}${task.kind === 'phoenix' ? '成凤' : '成龙'}吃子`;

    if (task.kind === 'dragon') {
      if (role !== 'normal') return this.err('成龙只能吃普通棋子（不能吃龙子、凤子）');
      this.remove(node);
      effects.push({ type: 'capture', node, color: opp });
      this.eatQueue.shift();
      this.eatPick = null;
      this.passStreak = 0;
      if (this.checkWin(effects)) return this.gameOverResult(effects, msgPrefix);
      this.resolveQueue(effects);
      return this.afterEat(effects, `${msgPrefix}：吃掉一颗普通棋子`);
    }

    // phoenix
    if (role === 'phoenix') return this.err('成凤不能吃对方的凤子');

    if (role === 'dragon') {
      this.remove(node);
      effects.push({ type: 'capture', node, color: opp });
      this.eatQueue.shift();
      this.eatPick = null;
      this.passStreak = 0;
      if (this.checkWin(effects)) return this.gameOverResult(effects, msgPrefix);
      this.resolveQueue(effects);
      return this.afterEat(effects, `${msgPrefix}：吃掉一颗龙子`);
    }

    // 普通子
    if (this.eatPick === node) return this.err('不能重复选择同一颗棋子');

    if (!this.eatPick) {
      const others = this.eatableNormals(opp).filter((n) => n !== node);
      if (others.length === 0) {
        // 没有第二颗普通子可吃，直接吃掉这颗
        this.remove(node);
        effects.push({ type: 'capture', node, color: opp });
        this.eatQueue.shift();
        this.eatPick = null;
        this.passStreak = 0;
        if (this.checkWin(effects)) return this.gameOverResult(effects, msgPrefix);
        this.resolveQueue(effects);
        return this.afterEat(effects, `${msgPrefix}：吃掉一颗普通棋子（对方已无第二颗普通棋子）`);
      }
      this.eatPick = node;
      return {
        ok: true,
        kind: 'select',
        message: '已选定第一颗普通棋子，请再选一颗（或改选龙子，改为只吃一颗龙子）',
        effects,
      };
    }

    const first = this.eatPick;
    this.remove(first);
    effects.push({ type: 'capture', node: first, color: opp });
    this.remove(node);
    effects.push({ type: 'capture', node, color: opp });
    this.eatQueue.shift();
    this.eatPick = null;
    this.passStreak = 0;
    if (this.checkWin(effects)) return this.gameOverResult(effects, msgPrefix);
    this.resolveQueue(effects);
    return this.afterEat(effects, `${msgPrefix}：吃掉两颗普通棋子`);
  }

  skipEat(): ActionResult {
    if (this.phase !== 'eating') return this.err('当前不是吃子阶段');
    if (!this.eatQueue.length) return this.err('没有待执行的吃子');
    this.eatQueue.shift();
    this.eatPick = null;
    const effects: Effect[] = [{ type: 'pass', color: this.current, text: '放弃吃子' }];
    this.resolveQueue(effects);
    return this.afterEat(effects, '放弃本次吃子');
  }

  private afterEat(effects: Effect[], msg: string): ActionResult {
    if (this.phase === 'gameover') {
      return {
        ok: true,
        kind: 'gameover',
        message: this.draw ? '和棋' : `${msg}，${COLOR_NAME[this.winner || 'red']}获胜`,
        effects,
      };
    }
    return { ok: true, kind: 'eat', message: msg, effects };
  }

  /** 依次处理吃子队列：无可吃子则跳过，队列空则结束回合 */
  private resolveQueue(effects: Effect[]) {
    while (this.eatQueue.length) {
      const task = this.eatQueue[0];
      if (this.hasEatable(task.kind)) return;
      effects.push({
        type: 'pass',
        color: this.current,
        text: task.kind === 'phoenix' ? '对方无子可吃（成凤）' : '对方无子可吃（成龙）',
      });
      this.eatQueue.shift();
      this.eatPick = null;
    }
    this.afterTurn(effects);
  }

  private afterTurn(effects: Effect[]) {
    this.selected = null;
    this.eatPick = null;
    this.eatQueue = [];
    if (this.checkWin(effects)) return;
    this.current = other(this.current);
    this.phase = this.hand.red === 0 && this.hand.blue === 0 ? 'moving' : 'placing';
    if (this.phase === 'moving') this.resolvePasses(effects);
    effects.push({ type: 'turn', color: this.current });
  }

  /** 走子阶段若当前方无子可动则自动跳过；双方连续跳过判和 */
  private resolvePasses(effects: Effect[]) {
    let guard = 0;
    while (this.phase === 'moving' && guard++ < 4) {
      if (this.hasAnyMove(this.current)) return;
      effects.push({ type: 'pass', color: this.current, text: `${COLOR_NAME[this.current]}无子可动，跳过` });
      this.passStreak++;
      if (this.passStreak >= 2) {
        this.draw = true;
        this.winner = null;
        this.phase = 'gameover';
        effects.push({ type: 'draw' });
        return;
      }
      this.current = other(this.current);
    }
  }

  private checkWin(effects: Effect[]): boolean {
    const redBoard = this.getOnBoardCount('red');
    const blueBoard = this.getOnBoardCount('blue');
    if (redBoard === 0 && this.hand.red === 0) {
      this.winner = 'blue';
      this.phase = 'gameover';
      effects.push({ type: 'win', color: 'blue' });
      return true;
    }
    if (blueBoard === 0 && this.hand.blue === 0) {
      this.winner = 'red';
      this.phase = 'gameover';
      effects.push({ type: 'win', color: 'red' });
      return true;
    }
    return false;
  }

  private gameOverResult(effects: Effect[], msg: string): ActionResult {
    return {
      ok: true,
      kind: 'gameover',
      message: `${msg}，${COLOR_NAME[this.winner || 'red']}获胜`,
      effects,
    };
  }

  private remove(node: string) {
    this.board.set(node, null);
    this.invalidate();
  }

  private err(message: string): ActionResult {
    return { ok: false, kind: 'error', message, effects: [] };
  }

  // ── 状态 ────────────────────────────────────────────────

  getStatusText(): string {
    if (this.phase === 'gameover') {
      if (this.draw) return '和棋';
      return this.winner === 'red' ? '红方获胜' : '蓝方获胜';
    }
    const name = COLOR_NAME[this.current];
    if (this.phase === 'eating') {
      const task = this.eatQueue[0];
      const kind = task?.kind === 'phoenix' ? '成凤' : '成龙';
      const left = this.eatQueue.length;
      let t = `${name} ${kind}吃子`;
      if (left > 1) t += `（还有 ${left} 次）`;
      if (this.eatPick) t += ' · 请再选一颗普通棋子';
      return t;
    }
    if (this.phase === 'moving') {
      if (this.selected) return `${name} 走子 · 请选择目标位置`;
      return `${name} 回合 · 走子`;
    }
    return `${name} 回合 · 落子`;
  }

  serialize(): SerializedGame {
    const board: Record<string, Color> = {};
    for (const [k, v] of this.board) if (v) board[k] = v;
    return {
      v: 2,
      mode: this.mode,
      phase: this.phase,
      current: this.current,
      board,
      hand: { ...this.hand },
      winner: this.winner,
      draw: this.draw,
      eatQueue: this.eatQueue.map((t) => ({ kind: t.kind, line: [...t.line] })),
      eatPick: this.eatPick,
      passStreak: this.passStreak,
      moveNo: this.moveNo,
      lastMove: this.lastMove,
    };
  }

  load(state: SerializedGame) {
    this.resetBoard();
    for (const [k, v] of Object.entries(state.board)) if (v) this.board.set(k, v);
    this.phase = state.phase;
    this.current = state.current;
    this.hand = { ...state.hand };
    this.winner = state.winner;
    this.draw = state.draw;
    this.eatQueue = (state.eatQueue || []).map((t) => ({ kind: t.kind, line: [...t.line] }));
    this.eatPick = state.eatPick;
    this.passStreak = state.passStreak || 0;
    this.moveNo = state.moveNo || 0;
    this.lastMove = state.lastMove || null;
    this.selected = null;
    this.invalidate();
  }

  /** 调试 / 测试 / AI 推演用：直接摆盘 */
  setPosition(
    pieces: Record<string, Color>,
    opts?: {
      phase?: Phase;
      current?: Color;
      hand?: Record<Color, number>;
      eatQueue?: EatTask[];
      eatPick?: string | null;
      passStreak?: number;
    },
  ) {
    this.resetBoard();
    for (const [k, v] of Object.entries(pieces)) this.board.set(k, v);
    this.hand = opts?.hand ? { ...opts.hand } : { red: 0, blue: 0 };
    this.phase = opts?.phase ?? 'moving';
    this.current = opts?.current ?? 'red';
    this.eatQueue = opts?.eatQueue ? opts.eatQueue.map((t) => ({ kind: t.kind, line: [...t.line] })) : [];
    this.eatPick = opts?.eatPick ?? null;
    this.passStreak = opts?.passStreak ?? 0;
    this.winner = null;
    this.draw = false;
    this.selected = null;
    this.lastFormation = { dragon: [], phoenix: [] };
    this.invalidate();
  }

  clone(): Game {
    const g = new Game(this.mode);
    g.load(this.serialize());
    return g;
  }
}

export { COLOR_NAME };
