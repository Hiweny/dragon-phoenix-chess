import type { Color, Role } from '../lib/game/engine';

export type PieceStyle = 'gem' | 'stone' | 'seal' | 'orb';

interface PieceProps {
  x: number;
  y: number;
  color: Color;
  role: Role;
  style: PieceStyle;
  fresh?: boolean;
  ghost?: boolean;
}

/** 棋子渲染（SVG）。四种风格：玉石 / 围棋子 / 印章 / 灵珠 */
export function Piece({ x, y, color, role, style, fresh, ghost }: PieceProps) {
  const grad = color === 'red' ? 'url(#gradRed)' : 'url(#gradBlue)';
  const cls = `piece piece-${color} ${role !== 'normal' ? `is-${role}` : ''} ${fresh ? 'is-fresh' : ''} ${ghost ? 'is-ghost' : ''}`;

  return (
    <g transform={`translate(${x} ${y})`} className={cls}>
      <ellipse cx="0" cy={style === 'seal' ? 30 : 32} rx={style === 'seal' ? 32 : 36} ry="9" className="pc-shadow" />
      <g className="pc-anim">
        {style === 'seal' ? (
          <>
            <rect x="-38" y="-38" width="76" height="76" rx="12" fill={grad} className="pc-body" />
            <rect x="-38" y="-38" width="76" height="76" rx="12" fill="none" className="pc-rim" />
            <rect x="-28" y="-28" width="56" height="56" rx="7" fill="none" className="pc-inner" />
            <path d="M-14 6 L0 -18 L14 6" fill="none" className="pc-mark" />
            <circle cx="0" cy="-4" r="4" className="pc-mark-fill" />
          </>
        ) : style === 'stone' ? (
          <>
            <circle r="40" fill={grad} className="pc-body" />
            <circle r="40" fill="none" className="pc-rim" />
            <path d="M-24 -22 A30 30 0 0 1 6 -34" fill="none" className="pc-hi-line" />
          </>
        ) : style === 'orb' ? (
          <>
            <circle r="30" fill={grad} className="pc-body" />
            <circle r="40" fill="none" className="pc-orbit" />
            <circle r="30" fill="none" className="pc-rim" />
            <circle cx="-9" cy="-10" r="9" className="pc-hi" />
          </>
        ) : (
          <>
            <circle r="40" fill={grad} className="pc-body" />
            <circle r="40" fill="none" className="pc-rim" />
            <ellipse cx="-11" cy="-14" rx="17" ry="11" className="pc-hi" />
            <ellipse cx="8" cy="14" rx="22" ry="12" className="pc-glow" />
          </>
        )}

        {role === 'dragon' && <circle r="31" fill="none" className="pc-role-dragon" />}
        {role === 'phoenix' && (
          <>
            <circle r="31" fill="none" className="pc-role-phoenix" />
            <circle r="25" fill="none" className="pc-role-phoenix2" />
          </>
        )}
      </g>
    </g>
  );
}
