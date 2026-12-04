/**
 * 棋盘几何：节点、连线、成龙线（三子）、成凤线（四子）
 *
 * 坐标系：数学坐标，x 向右、y 向上，范围 [-4, 4]
 * 棋盘结构：
 *  - 龙棋：3 圈同心方形（r=1,2,3），每圈 8 个节点（4 角 + 4 边中点），共 24 个节点
 *  - 凤棋：4 圈同心方形（r=1..4），共 32 个节点
 *  - 每圈内部：角—边中点—角 相连，形成闭环
 *  - 四条十字轴：从内圈向外 (0,1)-(0,2)-(0,3)-(0,4) 等
 *  - 凤棋额外四条对角射线：(1,1)-(2,2)-(3,3)-(4,4) 每象限一条
 *
 * 「成龙线」= 沿真实连线连续相邻的 3 个节点（中间无空节点）
 * 「成凤线」= 沿真实连线连续相邻的 4 个节点
 * 注意：绝不能用「几何共线」来判断，否则会把棋盘上根本没有连线的
 * 斜向三点（如 (0,2)、(1,1)、(2,0)）误判成龙。
 */

export type Mode = 'dragon' | 'phoenix';
export type Color = 'red' | 'blue';

export interface Cell {
  id: string;
  x: number;
  y: number;
  ring: number;
  dir: string; // 北 / 东北 / 东 / 东南 / 南 / 西南 / 西 / 西北
  index: number; // 1..N，供 AI / 记谱使用
}

export interface Geometry {
  mode: Mode;
  nodes: string[];
  edges: [string, string][];
  adj: Record<string, string[]>;
  /** 三子成龙线（按几何顺序排列） */
  dragonLines: string[][];
  /** 四子成凤线（按几何顺序排列） */
  phoenixLines: string[][];
  cells: Cell[];
  cellById: Record<string, Cell>;
  maxRing: number;
}

export const DIRS = [
  { name: '北', dx: 0, dy: 1 },
  { name: '东北', dx: 1, dy: 1 },
  { name: '东', dx: 1, dy: 0 },
  { name: '东南', dx: 1, dy: -1 },
  { name: '南', dx: 0, dy: -1 },
  { name: '西南', dx: -1, dy: -1 },
  { name: '西', dx: -1, dy: 0 },
  { name: '西北', dx: -1, dy: 1 },
] as const;

export function nid(x: number, y: number): string {
  return `${x},${y}`;
}

export function parseNode(id: string): { x: number; y: number } {
  const [x, y] = id.split(',').map(Number);
  return { x, y };
}

function ringNodeIds(ring: number): string[] {
  return DIRS.map((d) => nid(d.dx * ring, d.dy * ring));
}

function ringEdges(ring: number): [string, string][] {
  const corners = [nid(ring, ring), nid(-ring, ring), nid(-ring, -ring), nid(ring, -ring)];
  const mids = [nid(0, ring), nid(-ring, 0), nid(0, -ring), nid(ring, 0)];
  const out: [string, string][] = [];
  for (let i = 0; i < 4; i++) {
    out.push([corners[i], mids[i]]);
    out.push([mids[i], corners[(i + 1) % 4]]);
  }
  return out;
}

function axialEdges(rings: number[]): [string, string][] {
  const axes = [
    rings.map((r) => nid(0, r)),
    rings.map((r) => nid(0, -r)),
    rings.map((r) => nid(-r, 0)),
    rings.map((r) => nid(r, 0)),
  ];
  const out: [string, string][] = [];
  for (const axis of axes) {
    for (let i = 0; i < axis.length - 1; i++) out.push([axis[i], axis[i + 1]]);
  }
  return out;
}

/** 凤棋四条对角射线：(1,1)-(2,2)-(3,3)-(4,4) 及四象限 */
function diagonalEdges(maxRing: number): [string, string][] {
  const quads: [number, number][] = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ];
  const out: [string, string][] = [];
  for (const [sx, sy] of quads) {
    for (let r = 1; r < maxRing; r++) {
      out.push([nid(sx * r, sy * r), nid(sx * (r + 1), sy * (r + 1))]);
    }
  }
  return out;
}

function buildAdjacency(edges: [string, string][]): Record<string, string[]> {
  const adj: Record<string, string[]> = {};
  for (const [a, b] of edges) {
    (adj[a] ||= []).push(b);
    (adj[b] ||= []).push(a);
  }
  return adj;
}

/**
 * 沿真实连线行走，生成所有长度为 n 的直线（每一步都必须有连线）
 * 关键：步长取「当前这段边的原始位移向量」，因此在不同环上边距不同也能正确行走
 */
function walkLines(
  nodes: string[],
  adj: Record<string, string[]>,
  n: number,
): string[][] {
  const set = new Set(nodes);
  const found = new Map<string, string[]>();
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

export function lineKey(line: string[]): string {
  return [...line].sort().join('|');
}

function buildGeometry(mode: Mode): Geometry {
  const maxRing = mode === 'dragon' ? 3 : 4;
  const rings: number[] = [];
  for (let r = 1; r <= maxRing; r++) rings.push(r);

  const nodes = rings.flatMap((r) => ringNodeIds(r));
  const edges: [string, string][] = [
    ...rings.flatMap((r) => ringEdges(r)),
    ...axialEdges(rings),
  ];
  if (mode === 'phoenix') edges.push(...diagonalEdges(maxRing));

  const adj = buildAdjacency(edges);
  const dragonLines = walkLines(nodes, adj, 3);
  const phoenixLines = mode === 'phoenix' ? walkLines(nodes, adj, 4) : [];

  const cells: Cell[] = [];
  let index = 1;
  for (const r of rings) {
    for (const d of DIRS) {
      const id = nid(d.dx * r, d.dy * r);
      cells.push({ id, x: d.dx * r, y: d.dy * r, ring: r, dir: d.name, index: index++ });
    }
  }
  const cellById: Record<string, Cell> = {};
  for (const c of cells) cellById[c.id] = c;

  return { mode, nodes, edges, adj, dragonLines, phoenixLines, cells, cellById, maxRing };
}

const cache = new Map<Mode, Geometry>();

export function getGeometry(mode: Mode): Geometry {
  let g = cache.get(mode);
  if (!g) {
    g = buildGeometry(mode);
    cache.set(mode, g);
  }
  return g;
}

export const RING_NAMES: Record<number, string> = {
  1: '环一',
  2: '环二',
  3: '环三',
  4: '环四',
};

/** 节点的中文名，如「环三·东南」 */
export function nodeName(id: string, geom: Geometry): string {
  const cell = geom.cellById[id];
  if (!cell) return id;
  return `${RING_NAMES[cell.ring] || `环${cell.ring}`}·${cell.dir}`;
}

/** 节点的紧凑中文名，如「三东南」 */
export function nodeShort(id: string, geom: Geometry): string {
  const cell = geom.cellById[id];
  if (!cell) return id;
  return `${['', '一', '二', '三', '四'][cell.ring] || cell.ring}${cell.dir}`;
}
