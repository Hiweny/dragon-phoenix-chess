// src/lib/game/geometry.ts
var DIRS = [
  { name: "\u5317", dx: 0, dy: 1 },
  { name: "\u4E1C\u5317", dx: 1, dy: 1 },
  { name: "\u4E1C", dx: 1, dy: 0 },
  { name: "\u4E1C\u5357", dx: 1, dy: -1 },
  { name: "\u5357", dx: 0, dy: -1 },
  { name: "\u897F\u5357", dx: -1, dy: -1 },
  { name: "\u897F", dx: -1, dy: 0 },
  { name: "\u897F\u5317", dx: -1, dy: 1 }
];
function nid(x, y) {
  return `${x},${y}`;
}
function parseNode(id) {
  const [x, y] = id.split(",").map(Number);
  return { x, y };
}
function ringNodeIds(ring) {
  return DIRS.map((d) => nid(d.dx * ring, d.dy * ring));
}
function ringEdges(ring) {
  const corners = [nid(ring, ring), nid(-ring, ring), nid(-ring, -ring), nid(ring, -ring)];
  const mids = [nid(0, ring), nid(-ring, 0), nid(0, -ring), nid(ring, 0)];
  const out = [];
  for (let i = 0; i < 4; i++) {
    out.push([corners[i], mids[i]]);
    out.push([mids[i], corners[(i + 1) % 4]]);
  }
  return out;
}
function axialEdges(rings) {
  const axes = [
    rings.map((r) => nid(0, r)),
    rings.map((r) => nid(0, -r)),
    rings.map((r) => nid(-r, 0)),
    rings.map((r) => nid(r, 0))
  ];
  const out = [];
  for (const axis of axes) {
    for (let i = 0; i < axis.length - 1; i++) out.push([axis[i], axis[i + 1]]);
  }
  return out;
}
function diagonalEdges(maxRing) {
  const quads = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1]
  ];
  const out = [];
  for (const [sx, sy] of quads) {
    for (let r = 1; r < maxRing; r++) {
      out.push([nid(sx * r, sy * r), nid(sx * (r + 1), sy * (r + 1))]);
    }
  }
  return out;
}
function buildAdjacency(edges) {
  const adj = {};
  for (const [a, b] of edges) {
    (adj[a] ||= []).push(b);
    (adj[b] ||= []).push(a);
  }
  return adj;
}
function walkLines(nodes, adj, n) {
  const set = new Set(nodes);
  const found = /* @__PURE__ */ new Map();
  for (const start of nodes) {
    for (const nb of adj[start] || []) {
      const a = parseNode(start);
      const b = parseNode(nb);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const path = [start, nb];
      let cur = nb;
      while (path.length < n) {
        const c = parseNode(cur);
        const next = nid(c.x + dx, c.y + dy);
        if (!set.has(next)) break;
        if (!(adj[cur] || []).includes(next)) break;
        path.push(next);
        cur = next;
      }
      if (path.length === n) {
        found.set(lineKey(path), path);
      }
    }
  }
  return [...found.values()];
}
function lineKey(line) {
  return [...line].sort().join("|");
}
function buildGeometry(mode) {
  const maxRing = mode === "dragon" ? 3 : 4;
  const rings = [];
  for (let r = 1; r <= maxRing; r++) rings.push(r);
  const nodes = rings.flatMap((r) => ringNodeIds(r));
  const edges = [
    ...rings.flatMap((r) => ringEdges(r)),
    ...axialEdges(rings)
  ];
  if (mode === "phoenix") edges.push(...diagonalEdges(maxRing));
  const adj = buildAdjacency(edges);
  const dragonLines = walkLines(nodes, adj, 3);
  const phoenixLines = mode === "phoenix" ? walkLines(nodes, adj, 4) : [];
  const cells = [];
  let index = 1;
  for (const r of rings) {
    for (const d of DIRS) {
      const id = nid(d.dx * r, d.dy * r);
      cells.push({ id, x: d.dx * r, y: d.dy * r, ring: r, dir: d.name, index: index++ });
    }
  }
  const cellById = {};
  for (const c of cells) cellById[c.id] = c;
  return { mode, nodes, edges, adj, dragonLines, phoenixLines, cells, cellById, maxRing };
}
var cache = /* @__PURE__ */ new Map();
function getGeometry(mode) {
  let g = cache.get(mode);
  if (!g) {
    g = buildGeometry(mode);
    cache.set(mode, g);
  }
  return g;
}

// src/lib/game/engine.ts
var other = (c) => c === "red" ? "blue" : "red";
var COLOR_NAME = { red: "\u7C89\u65B9", blue: "\u84DD\u65B9" };
function buildEatTasks(newDragon, newPhoenix) {
  const tasks = newPhoenix.map((line) => ({ kind: "phoenix", line }));
  const phoenixSets = newPhoenix.map((l) => new Set(l));
  for (const d of newDragon) {
    const covered = phoenixSets.some((ps) => d.every((n) => ps.has(n)));
    if (!covered) tasks.push({ kind: "dragon", line: d });
  }
  return tasks;
}
var Game = class _Game {
  mode;
  geom;
  phase = "placing";
  current = "red";
  board = /* @__PURE__ */ new Map();
  hand;
  winner = null;
  draw = false;
  eatQueue = [];
  eatPick = null;
  selected = null;
  passStreak = 0;
  moveNo = 0;
  lastMove = null;
  lastFormation = { dragon: [], phoenix: [] };
  activeCache = null;
  constructor(mode = "dragon", state) {
    this.mode = mode;
    this.geom = getGeometry(mode);
    const handCount = mode === "dragon" ? 9 : 12;
    this.hand = { red: handCount, blue: handCount };
    this.resetBoard();
    if (state) this.load(state);
  }
  resetBoard() {
    this.board = /* @__PURE__ */ new Map();
    for (const id of this.geom.nodes) this.board.set(id, null);
  }
  // ── 基础查询 ────────────────────────────────────────────
  getAllNodes() {
    return this.geom.nodes;
  }
  getOpponent(c) {
    return other(c);
  }
  getOnBoardCount(c) {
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
  invalidate() {
    this.activeCache = null;
  }
  /** 当前成立（全同色）的成龙线 / 成凤线 */
  activeFor(color) {
    if (!this.activeCache) {
      this.activeCache = {
        red: { dragon: [], phoenix: [] },
        blue: { dragon: [], phoenix: [] }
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
  roleOf(node) {
    const color = this.board.get(node);
    if (!color) return "normal";
    const act = this.activeFor(color);
    if (act.phoenix.some((l) => l.includes(node))) return "phoenix";
    if (act.dragon.some((l) => l.includes(node))) return "dragon";
    return "normal";
  }
  /** 全盘棋子信息，供渲染 */
  getPieces() {
    const out = [];
    for (const [node, color] of this.board) {
      if (color) out.push({ node, color, role: this.roleOf(node) });
    }
    return out;
  }
  /** 当前成立的所有线（用于棋盘描光） */
  getActiveLines(color) {
    const colors = color ? [color] : ["red", "blue"];
    const out = [];
    for (const c of colors) {
      const act = this.activeFor(c);
      for (const line of act.dragon) out.push({ color: c, kind: "dragon", line });
      for (const line of act.phoenix) out.push({ color: c, kind: "phoenix", line });
    }
    return out;
  }
  getLegalMoves(node) {
    if (this.phase !== "moving") return [];
    if (this.board.get(node) !== this.current) return [];
    return (this.geom.adj[node] || []).filter((n) => !this.board.get(n));
  }
  hasMove(node) {
    return this.getLegalMoves(node).length > 0;
  }
  hasAnyMove(color) {
    for (const [node, c] of this.board) {
      if (c !== color) continue;
      if ((this.geom.adj[node] || []).some((n) => !this.board.get(n))) return true;
    }
    return false;
  }
  /** 当前吃子任务可点的目标 */
  getEatTargets() {
    if (this.phase !== "eating") return [];
    const task = this.eatQueue[0];
    if (!task) return [];
    const opp = other(this.current);
    const out = [];
    for (const [node, c] of this.board) {
      if (c !== opp) continue;
      const role = this.roleOf(node);
      if (task.kind === "dragon") {
        if (role === "normal") out.push(node);
      } else {
        if (role !== "phoenix") out.push(node);
      }
    }
    return out;
  }
  hasEatable(kind) {
    const opp = other(this.current);
    for (const [node, c] of this.board) {
      if (c !== opp) continue;
      const role = this.roleOf(node);
      if (kind === "dragon" ? role === "normal" : role !== "phoenix") return true;
    }
    return false;
  }
  eatableNormals(color) {
    const out = [];
    for (const [node, c] of this.board) {
      if (c === color && this.roleOf(node) === "normal") out.push(node);
    }
    return out;
  }
  // ── 操作 ────────────────────────────────────────────────
  click(node) {
    if (this.phase === "gameover") return this.err("\u5BF9\u5C40\u5DF2\u7ED3\u675F");
    if (!this.geom.cellById[node]) return this.err("\u65E0\u6548\u7684\u4F4D\u7F6E");
    if (this.phase === "placing") return this.placeAt(node);
    if (this.phase === "eating") return this.eatAt(node);
    const owner = this.board.get(node);
    if (this.selected === null) {
      if (owner !== this.current) return this.err("\u8BF7\u9009\u62E9\u81EA\u5DF1\u7684\u68CB\u5B50");
      if (!this.hasMove(node)) return this.err("\u8BE5\u68CB\u5B50\u65E0\u5904\u53EF\u8D70");
      this.selected = node;
      return {
        ok: true,
        kind: "select",
        message: "\u5DF2\u9009\u4E2D\u68CB\u5B50",
        effects: [{ type: "turn", node }]
      };
    }
    if (node === this.selected) {
      this.selected = null;
      return { ok: true, kind: "deselect", message: "\u5DF2\u53D6\u6D88\u9009\u62E9", effects: [] };
    }
    if (owner === this.current) {
      if (!this.hasMove(node)) return this.err("\u8BE5\u68CB\u5B50\u65E0\u5904\u53EF\u8D70");
      this.selected = node;
      return { ok: true, kind: "select", message: "\u5DF2\u5207\u6362\u68CB\u5B50", effects: [] };
    }
    return this.moveFrom(this.selected, node);
  }
  placeAt(node) {
    if (this.phase !== "placing") return this.err("\u5F53\u524D\u4E0D\u662F\u843D\u5B50\u9636\u6BB5");
    if (this.board.get(node)) return this.err("\u8BE5\u4F4D\u7F6E\u5DF2\u6709\u68CB\u5B50");
    if (this.hand[this.current] <= 0) return this.err("\u624B\u4E2D\u5DF2\u65E0\u68CB\u5B50");
    const color = this.current;
    const prevD = new Set(this.activeFor(color).dragon.map(lineKey));
    const prevP = new Set(this.activeFor(color).phoenix.map(lineKey));
    this.board.set(node, color);
    this.hand[color]--;
    this.invalidate();
    this.selected = null;
    this.lastMove = { type: "place", node };
    this.moveNo++;
    this.passStreak = 0;
    const newD = this.activeFor(color).dragon.filter((l) => !prevD.has(lineKey(l)));
    const newP = this.activeFor(color).phoenix.filter((l) => !prevP.has(lineKey(l)));
    this.lastFormation = { dragon: newD, phoenix: newP };
    const effects = [{ type: "place", node, color }];
    return this.finishAction(color, "place", effects, newD, newP, `${COLOR_NAME[color]}\u843D\u5B50`);
  }
  moveFrom(from, to) {
    if (this.phase !== "moving") return this.err("\u5F53\u524D\u4E0D\u662F\u8D70\u5B50\u9636\u6BB5");
    if (this.board.get(from) !== this.current) return this.err("\u53EA\u80FD\u79FB\u52A8\u81EA\u5DF1\u7684\u68CB\u5B50");
    if (!(this.geom.adj[from] || []).includes(to)) return this.err("\u53EA\u80FD\u79FB\u52A8\u5230\u76F8\u90BB\u7684\u7A7A\u4F4D");
    if (this.board.get(to)) return this.err("\u76EE\u6807\u4F4D\u7F6E\u5DF2\u88AB\u5360\u636E");
    const color = this.current;
    const prevD = new Set(this.activeFor(color).dragon.map(lineKey));
    const prevP = new Set(this.activeFor(color).phoenix.map(lineKey));
    this.board.set(from, null);
    this.board.set(to, color);
    this.invalidate();
    this.selected = null;
    this.lastMove = { type: "move", from, to };
    this.moveNo++;
    this.passStreak = 0;
    const newD = this.activeFor(color).dragon.filter((l) => !prevD.has(lineKey(l)));
    const newP = this.activeFor(color).phoenix.filter((l) => !prevP.has(lineKey(l)));
    this.lastFormation = { dragon: newD, phoenix: newP };
    const effects = [{ type: "move", from, to, color }];
    return this.finishAction(color, "move", effects, newD, newP, `${COLOR_NAME[color]}\u8D70\u5B50`);
  }
  finishAction(color, kind, effects, newD, newP, baseMsg) {
    const tasks = buildEatTasks(newD, newP);
    if (tasks.length === 0) {
      this.afterTurn(effects);
      return {
        ok: true,
        kind,
        message: baseMsg,
        effects
      };
    }
    this.eatQueue = tasks;
    this.eatPick = null;
    this.phase = "eating";
    for (const t of tasks) {
      if (t.kind === "phoenix") effects.push({ type: "phoenix", lines: [t.line], color });
      else effects.push({ type: "dragon", lines: [t.line], color });
    }
    const parts = [];
    const nP = newP.length;
    const nD = tasks.filter((t) => t.kind === "dragon").length;
    if (nP > 0) parts.push(`\u6210\u51E4\xD7${nP}`);
    if (nD > 0) parts.push(`\u6210\u9F99\xD7${nD}`);
    this.resolveQueue(effects);
    if (this.phase === "gameover") {
      return { ok: true, kind: "gameover", message: `${baseMsg}\uFF0C${parts.join("\u3001")}`, effects };
    }
    if (this.phase !== "eating") {
      return { ok: true, kind, message: `${baseMsg}\uFF0C${parts.join("\u3001")}\uFF08\u65E0\u53EF\u5403\u68CB\u5B50\uFF09`, effects };
    }
    return {
      ok: true,
      kind,
      message: `${baseMsg}\uFF0C${parts.join("\u3001")}`,
      effects
    };
  }
  eatAt(node) {
    if (this.phase !== "eating") return this.err("\u5F53\u524D\u4E0D\u662F\u5403\u5B50\u9636\u6BB5");
    const task = this.eatQueue[0];
    if (!task) return this.err("\u6CA1\u6709\u5F85\u6267\u884C\u7684\u5403\u5B50");
    const opp = other(this.current);
    if (this.board.get(node) !== opp) return this.err("\u53EA\u80FD\u5403\u5BF9\u65B9\u7684\u68CB\u5B50");
    const role = this.roleOf(node);
    const effects = [];
    const msgPrefix = `${COLOR_NAME[this.current]}${task.kind === "phoenix" ? "\u6210\u51E4" : "\u6210\u9F99"}\u5403\u5B50`;
    if (task.kind === "dragon") {
      if (role !== "normal") return this.err("\u6210\u9F99\u53EA\u80FD\u5403\u666E\u901A\u68CB\u5B50\uFF08\u4E0D\u80FD\u5403\u9F99\u5B50\u3001\u51E4\u5B50\uFF09");
      this.remove(node);
      effects.push({ type: "capture", node, color: opp });
      this.eatQueue.shift();
      this.eatPick = null;
      this.passStreak = 0;
      if (this.checkWin(effects)) return this.gameOverResult(effects, msgPrefix);
      this.resolveQueue(effects);
      return this.afterEat(effects, `${msgPrefix}\uFF1A\u5403\u6389\u4E00\u9897\u666E\u901A\u68CB\u5B50`);
    }
    if (role === "phoenix") return this.err("\u6210\u51E4\u4E0D\u80FD\u5403\u5BF9\u65B9\u7684\u51E4\u5B50");
    if (role === "dragon") {
      this.remove(node);
      effects.push({ type: "capture", node, color: opp });
      this.eatQueue.shift();
      this.eatPick = null;
      this.passStreak = 0;
      if (this.checkWin(effects)) return this.gameOverResult(effects, msgPrefix);
      this.resolveQueue(effects);
      return this.afterEat(effects, `${msgPrefix}\uFF1A\u5403\u6389\u4E00\u9897\u9F99\u5B50`);
    }
    if (this.eatPick === node) return this.err("\u4E0D\u80FD\u91CD\u590D\u9009\u62E9\u540C\u4E00\u9897\u68CB\u5B50");
    if (!this.eatPick) {
      const others = this.eatableNormals(opp).filter((n) => n !== node);
      if (others.length === 0) {
        this.remove(node);
        effects.push({ type: "capture", node, color: opp });
        this.eatQueue.shift();
        this.eatPick = null;
        this.passStreak = 0;
        if (this.checkWin(effects)) return this.gameOverResult(effects, msgPrefix);
        this.resolveQueue(effects);
        return this.afterEat(effects, `${msgPrefix}\uFF1A\u5403\u6389\u4E00\u9897\u666E\u901A\u68CB\u5B50\uFF08\u5BF9\u65B9\u5DF2\u65E0\u7B2C\u4E8C\u9897\u666E\u901A\u68CB\u5B50\uFF09`);
      }
      this.eatPick = node;
      return {
        ok: true,
        kind: "select",
        message: "\u5DF2\u9009\u5B9A\u7B2C\u4E00\u9897\u666E\u901A\u68CB\u5B50\uFF0C\u8BF7\u518D\u9009\u4E00\u9897\uFF08\u6216\u6539\u9009\u9F99\u5B50\uFF0C\u6539\u4E3A\u53EA\u5403\u4E00\u9897\u9F99\u5B50\uFF09",
        effects
      };
    }
    const first = this.eatPick;
    this.remove(first);
    effects.push({ type: "capture", node: first, color: opp });
    this.remove(node);
    effects.push({ type: "capture", node, color: opp });
    this.eatQueue.shift();
    this.eatPick = null;
    this.passStreak = 0;
    if (this.checkWin(effects)) return this.gameOverResult(effects, msgPrefix);
    this.resolveQueue(effects);
    return this.afterEat(effects, `${msgPrefix}\uFF1A\u5403\u6389\u4E24\u9897\u666E\u901A\u68CB\u5B50`);
  }
  skipEat() {
    if (this.phase !== "eating") return this.err("\u5F53\u524D\u4E0D\u662F\u5403\u5B50\u9636\u6BB5");
    if (!this.eatQueue.length) return this.err("\u6CA1\u6709\u5F85\u6267\u884C\u7684\u5403\u5B50");
    this.eatQueue.shift();
    this.eatPick = null;
    const effects = [{ type: "pass", color: this.current, text: "\u653E\u5F03\u5403\u5B50" }];
    this.resolveQueue(effects);
    return this.afterEat(effects, "\u653E\u5F03\u672C\u6B21\u5403\u5B50");
  }
  afterEat(effects, msg) {
    if (this.phase === "gameover") {
      return {
        ok: true,
        kind: "gameover",
        message: this.draw ? "\u548C\u68CB" : `${msg}\uFF0C${COLOR_NAME[this.winner || "red"]}\u83B7\u80DC`,
        effects
      };
    }
    return { ok: true, kind: "eat", message: msg, effects };
  }
  /** 依次处理吃子队列：无可吃子则跳过，队列空则结束回合 */
  resolveQueue(effects) {
    while (this.eatQueue.length) {
      const task = this.eatQueue[0];
      if (this.hasEatable(task.kind)) return;
      effects.push({
        type: "pass",
        color: this.current,
        text: task.kind === "phoenix" ? "\u5BF9\u65B9\u65E0\u5B50\u53EF\u5403\uFF08\u6210\u51E4\uFF09" : "\u5BF9\u65B9\u65E0\u5B50\u53EF\u5403\uFF08\u6210\u9F99\uFF09"
      });
      this.eatQueue.shift();
      this.eatPick = null;
    }
    this.afterTurn(effects);
  }
  afterTurn(effects) {
    this.selected = null;
    this.eatPick = null;
    this.eatQueue = [];
    if (this.checkWin(effects)) return;
    this.current = other(this.current);
    this.phase = this.hand.red === 0 && this.hand.blue === 0 ? "moving" : "placing";
    if (this.phase === "moving") this.resolvePasses(effects);
    effects.push({ type: "turn", color: this.current });
  }
  /** 走子阶段若当前方无子可动则自动跳过；双方连续跳过判和 */
  resolvePasses(effects) {
    let guard = 0;
    while (this.phase === "moving" && guard++ < 4) {
      if (this.hasAnyMove(this.current)) return;
      effects.push({ type: "pass", color: this.current, text: `${COLOR_NAME[this.current]}\u65E0\u5B50\u53EF\u52A8\uFF0C\u8DF3\u8FC7` });
      this.passStreak++;
      if (this.passStreak >= 2) {
        this.draw = true;
        this.winner = null;
        this.phase = "gameover";
        effects.push({ type: "draw" });
        return;
      }
      this.current = other(this.current);
    }
  }
  checkWin(effects) {
    const redBoard = this.getOnBoardCount("red");
    const blueBoard = this.getOnBoardCount("blue");
    if (redBoard === 0 && this.hand.red === 0) {
      this.winner = "blue";
      this.phase = "gameover";
      effects.push({ type: "win", color: "blue" });
      return true;
    }
    if (blueBoard === 0 && this.hand.blue === 0) {
      this.winner = "red";
      this.phase = "gameover";
      effects.push({ type: "win", color: "red" });
      return true;
    }
    return false;
  }
  gameOverResult(effects, msg) {
    return {
      ok: true,
      kind: "gameover",
      message: `${msg}\uFF0C${COLOR_NAME[this.winner || "red"]}\u83B7\u80DC`,
      effects
    };
  }
  remove(node) {
    this.board.set(node, null);
    this.invalidate();
  }
  err(message) {
    return { ok: false, kind: "error", message, effects: [] };
  }
  // ── 状态 ────────────────────────────────────────────────
  getStatusText() {
    if (this.phase === "gameover") {
      if (this.draw) return "\u548C\u68CB";
      return this.winner === "red" ? "\u7C89\u65B9\u83B7\u80DC" : "\u84DD\u65B9\u83B7\u80DC";
    }
    const name = COLOR_NAME[this.current];
    if (this.phase === "eating") {
      const task = this.eatQueue[0];
      const kind = task?.kind === "phoenix" ? "\u6210\u51E4" : "\u6210\u9F99";
      const left = this.eatQueue.length;
      let t = `${name} ${kind}\u5403\u5B50`;
      if (left > 1) t += `\uFF08\u8FD8\u6709 ${left} \u6B21\uFF09`;
      if (this.eatPick) t += " \xB7 \u8BF7\u518D\u9009\u4E00\u9897\u666E\u901A\u68CB\u5B50";
      return t;
    }
    if (this.phase === "moving") {
      if (this.selected) return `${name} \u8D70\u5B50 \xB7 \u8BF7\u9009\u62E9\u76EE\u6807\u4F4D\u7F6E`;
      return `${name} \u56DE\u5408 \xB7 \u8D70\u5B50`;
    }
    return `${name} \u56DE\u5408 \xB7 \u843D\u5B50`;
  }
  serialize() {
    const board = {};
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
      lastMove: this.lastMove
    };
  }
  load(state) {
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
  setPosition(pieces, opts) {
    this.resetBoard();
    for (const [k, v] of Object.entries(pieces)) this.board.set(k, v);
    this.hand = opts?.hand ? { ...opts.hand } : { red: 0, blue: 0 };
    this.phase = opts?.phase ?? "moving";
    this.current = opts?.current ?? "red";
    this.eatQueue = opts?.eatQueue ? opts.eatQueue.map((t) => ({ kind: t.kind, line: [...t.line] })) : [];
    this.eatPick = opts?.eatPick ?? null;
    this.passStreak = opts?.passStreak ?? 0;
    this.winner = null;
    this.draw = false;
    this.selected = null;
    this.lastFormation = { dragon: [], phoenix: [] };
    this.invalidate();
  }
  clone() {
    const g = new _Game(this.mode);
    g.load(this.serialize());
    return g;
  }
};
export {
  COLOR_NAME,
  Game
};
