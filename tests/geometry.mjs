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
var RING_NAMES = {
  1: "\u73AF\u4E00",
  2: "\u73AF\u4E8C",
  3: "\u73AF\u4E09",
  4: "\u73AF\u56DB"
};
function nodeName(id, geom) {
  const cell = geom.cellById[id];
  if (!cell) return id;
  return `${RING_NAMES[cell.ring] || `\u73AF${cell.ring}`}\xB7${cell.dir}`;
}
function nodeShort(id, geom) {
  const cell = geom.cellById[id];
  if (!cell) return id;
  return `${["", "\u4E00", "\u4E8C", "\u4E09", "\u56DB"][cell.ring] || cell.ring}${cell.dir}`;
}
export {
  DIRS,
  RING_NAMES,
  getGeometry,
  lineKey,
  nid,
  nodeName,
  nodeShort,
  parseNode
};
