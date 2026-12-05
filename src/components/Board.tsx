import { useRef, useCallback } from 'react';
import { Game, type Color } from '../lib/game/engine';
import { getGeometry } from '../lib/game/geometry';
import { Piece, PieceDefs, type PieceStyle } from './Pieces';
import { Effects, type FxItem } from './Effects';
import texJade from '../assets/textures/board-jade.webp';
import texNight from '../assets/textures/board-night.webp';
import texPaper from '../assets/textures/board-paper.webp';
import frameDragon from '../assets/fx/frame-dragon.webp';
import framePhoenix from '../assets/fx/frame-phoenix.webp';

const U = 100;
const C = 500;
export const px = (x: number) => C + x * U;
export const py = (y: number) => C - y * U;

const RING_ORDER: [number, number][] = [
  [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1],
];

function ringPath(r: number) {
  return (
    RING_ORDER.map(([dx, dy], i) => `${i ? 'L' : 'M'}${px(dx * r)} ${py(dy * r)}`).join(' ') + ' Z'
  );
}

interface BoardProps {
  game: Game;
  onNode: (id: string) => void;
  redStyle: PieceStyle;
  blueStyle: PieceStyle;
  effects: FxItem[];
  onEffectDone: (id: number) => void;
  disabled?: boolean;
  myColor?: Color | null;
  /** 联机端的本地"已选第一颗"（未提交给服务端） */
  eatPickOverride?: string | null;
}

export function Board({ game, onNode, redStyle, blueStyle, effects, onEffectDone, disabled, myColor, eatPickOverride }: BoardProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const geom = getGeometry(game.mode);

  const pieces = game.getPieces();
  const pieceMap = new Map<string, { color: Color; role: 'normal' | 'dragon' | 'phoenix' }>();
  for (const p of pieces) pieceMap.set(p.node, { color: p.color, role: p.role });
  const activeLines = game.getActiveLines();

  const selected = game.selected;
  const validMoves = selected ? game.getLegalMoves(selected) : [];
  const eatTargets = game.getEatTargets();

  const legalSet = (() => {
    const s = new Set<string>();
    if (disabled) return s;
    if (game.phase === 'placing') {
      for (const id of geom.nodes) if (!pieceMap.has(id)) s.add(id);
    } else if (game.phase === 'moving') {
      for (const id of validMoves) s.add(id);
      for (const [id, p] of pieceMap) if (p.color === game.current) s.add(id);
    } else if (game.phase === 'eating') {
      for (const id of eatTargets) s.add(id);
    }
    return s;
  })();

  const handleClick = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (disabled) return;
      const svg = svgRef.current;
      if (!svg) return;
      const pt = svg.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const p = pt.matrixTransform(ctm.inverse());
      let best: string | null = null;
      let bestD = 78;
      for (const id of geom.nodes) {
        const c = geom.cellById[id];
        const d = Math.hypot(px(c.x) - p.x, py(c.y) - p.y);
        if (d < bestD) {
          bestD = d;
          best = id;
        }
      }
      if (best) onNode(best);
    },
    [disabled, geom, onNode],
  );

  const last = game.lastMove;
  const lastNode = last ? (last.type === 'place' ? last.node : last.to) : null;

  return (
    <svg
      ref={svgRef}
      className="board-svg"
      viewBox="0 0 1000 1000"
      onPointerDown={handleClick}
      role="img"
      aria-label="龙凤棋棋盘"
    >
      <defs>
        <PieceDefs />
        <linearGradient id="plateGloss" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity=".075" />
          <stop offset="38%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity=".18" />
        </linearGradient>
        <linearGradient id="frameGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" className="st-gold-1" />
          <stop offset="50%" className="st-gold-2" />
          <stop offset="100%" className="st-gold-3" />
        </linearGradient>
        <clipPath id="plateClip">
          <rect x="18" y="18" width="964" height="964" rx="26" />
        </clipPath>
        <filter id="softGlow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id="bigGlow" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="16" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* 棋盘底板 */}
      <rect x="18" y="18" width="964" height="964" rx="26" className="board-plate" />
      {/* 底板纹理（按主题显示其一） */}
      <g clipPath="url(#plateClip)">
        <image href={texJade} x="18" y="18" width="964" height="964" preserveAspectRatio="xMidYMid slice" className="board-tex tex-jade" />
        <image href={texNight} x="18" y="18" width="964" height="964" preserveAspectRatio="xMidYMid slice" className="board-tex tex-night" />
        <image href={texPaper} x="18" y="18" width="964" height="964" preserveAspectRatio="xMidYMid slice" className="board-tex tex-paper" />
      </g>
      <rect x="18" y="18" width="964" height="964" rx="26" fill="url(#plateGloss)" />
      <rect x="18" y="18" width="964" height="964" rx="26" className="board-plate-shade" />

      {/* 压暗（让线条跳出来） */}
      <rect x="18" y="18" width="964" height="964" rx="26" className="board-veil" />

      {/* 边框龙纹 / 凤纹（附着在外框两侧，不进入棋路） */}
      <image href={frameDragon} x="22" y="180" width="74" height="640" preserveAspectRatio="xMidYMid meet" className="board-frame-art fa-left" />
      <image href={framePhoenix} x="904" y="180" width="74" height="640" preserveAspectRatio="xMidYMid meet" className="board-frame-art fa-right" />

      {/* 外框 */}
      <rect x="40" y="40" width="920" height="920" rx="14" className="board-frame" />
      <rect x="54" y="54" width="892" height="892" rx="10" className="board-frame-inner" />

      {/* 四角回纹 */}
      {[
        [76, 76, 1, 1],
        [924, 76, -1, 1],
        [924, 924, -1, -1],
        [76, 924, 1, -1],
      ].map(([x, y, sx, sy], i) => (
        <g key={i} transform={`translate(${x} ${y}) scale(${sx} ${sy})`} className="board-corner">
          <path d="M0 30 Q0 0 30 0" />
          <path d="M0 17 Q0 0 17 0" />
          <circle cx="30" cy="30" r="2.2" />
        </g>
      ))}

      {/* 中央徽记 */}
      <g className="board-sigil" transform={`translate(${C} ${C})`}>
        <circle r="34" />
        <circle r="22" />
        <path d="M0 -34 L6 -6 L34 0 L6 6 L0 34 L-6 6 L-34 0 L-6 -6 Z" />
      </g>

      {/* 环线 */}
      {Array.from({ length: geom.maxRing }, (_, i) => i + 1).map((r) => (
        <path key={`ring-${r}`} d={ringPath(r)} className="board-line" />
      ))}

      {/* 十字轴 */}
      {[
        [0, 1, 0, geom.maxRing],
        [0, -1, 0, -geom.maxRing],
        [-1, 0, -geom.maxRing, 0],
        [1, 0, geom.maxRing, 0],
      ].map(([x1, y1, x2, y2], i) => (
        <line key={`axis-${i}`} x1={px(x1)} y1={py(y1)} x2={px(x2)} y2={py(y2)} className="board-line" />
      ))}

      {/* 对角射线（凤棋） */}
      {game.mode === 'phoenix' &&
        [
          [1, 1],
          [-1, 1],
          [-1, -1],
          [1, -1],
        ].map(([sx, sy], i) => (
          <line
            key={`diag-${i}`}
            x1={px(sx)}
            y1={py(sy)}
            x2={px(sx * geom.maxRing)}
            y2={py(sy * geom.maxRing)}
            className="board-line board-line-diag"
          />
        ))}

      {/* 已成立的线：成龙 / 成凤 */}
      {activeLines.map((l, i) => {
        const a = geom.cellById[l.line[0]];
        const b = geom.cellById[l.line[l.line.length - 1]];
        return (
          <line
            key={`al-${i}`}
            x1={px(a.x)}
            y1={py(a.y)}
            x2={px(b.x)}
            y2={py(b.y)}
            className={`active-line ${l.kind} ${l.color}`}
          />
        );
      })}

      {/* 空节点 */}
      {geom.nodes.map((id) => {
        const c = geom.cellById[id];
        if (pieceMap.has(id)) return null;
        const legal = legalSet.has(id);
        return (
          <g key={`n-${id}`} className={`node ${legal ? 'is-legal' : ''}`}>
            <circle cx={px(c.x)} cy={py(c.y)} r="7" className="node-dot" />
            {legal && <circle cx={px(c.x)} cy={py(c.y)} r="20" className="node-ring" />}
          </g>
        );
      })}

      {/* 棋子 */}
      {geom.nodes.map((id) => {
        const p = pieceMap.get(id);
        if (!p) return null;
        const c = geom.cellById[id];
        const eatable = eatTargets.includes(id);
        const isSel = selected === id;
        const isPick = (eatPickOverride ?? game.eatPick) === id;
        return (
          <g key={`p-${id}`} className={eatable ? 'eatable' : undefined}>
            <Piece
              x={px(c.x)}
              y={py(c.y)}
              color={p.color}
              role={p.role}
              style={p.color === 'red' ? redStyle : blueStyle}
              fresh={lastNode === id && game.phase !== 'placing'}
            />
            {isSel && <circle cx={px(c.x)} cy={py(c.y)} r="52" className={`sel-ring ${p.color}`} />}
            {eatable && <circle cx={px(c.x)} cy={py(c.y)} r="50" className="eat-ring" />}
            {isPick && (
              <>
                <circle cx={px(c.x)} cy={py(c.y)} r="56" className="eat-pick-ring" />
                <circle cx={px(c.x)} cy={py(c.y)} r="56" className="eat-pick-halo" />
              </>
            )}
          </g>
        );
      })}

      {/* 可走位置光点 */}
      {Array.from(legalSet).map((id) => {
        if (!validMoves.includes(id)) return null;
        const c = geom.cellById[id];
        return (
          <circle key={`vm-${id}`} cx={px(c.x)} cy={py(c.y)} r="16" className="move-hint" />
        );
      })}

      {/* 最后落子标记 */}
      {lastNode && pieceMap.has(lastNode) && (() => {
        const c = geom.cellById[lastNode];
        return <circle cx={px(c.x)} cy={py(c.y)} r="48" className="last-mark" />;
      })()}

      {/* 特效层 */}
      <Effects items={effects} onDone={onEffectDone} geom={geom} />
    </svg>
  );
}
