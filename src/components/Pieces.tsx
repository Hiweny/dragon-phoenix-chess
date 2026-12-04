import type { Color, Role } from '../lib/game/engine';

export type PieceStyle = 'gem' | 'stone' | 'star' | 'scale';

interface PieceProps {
  x: number;
  y: number;
  color: Color;
  role: Role;
  style: PieceStyle;
  fresh?: boolean;
  ghost?: boolean;
}

/** 棋子所需的渐变定义（任何渲染棋子的 SVG 都要包含一次） */
export function PieceDefs() {
  return (
    <>
      <radialGradient id="gradRed" cx="34%" cy="28%" r="76%">
        <stop offset="0%" className="st-red-1" />
        <stop offset="46%" className="st-red-2" />
        <stop offset="100%" className="st-red-3" />
      </radialGradient>
      <radialGradient id="gradBlue" cx="34%" cy="28%" r="76%">
        <stop offset="0%" className="st-blue-1" />
        <stop offset="46%" className="st-blue-2" />
        <stop offset="100%" className="st-blue-3" />
      </radialGradient>
    </>
  );
}

/** 四角星路径 */
const STAR4 = 'M0 -42 C5 -12 12 -5 42 0 C12 5 5 12 0 42 C-5 12 -12 5 -42 0 C-12 -5 -5 -12 0 -42 Z';
/** 八芒星路径 */
const STAR8 = Array.from({ length: 16 }, (_, i) => {
  const r = i % 2 === 0 ? 40 : 16;
  const a = (Math.PI * 2 * i) / 16 - Math.PI / 2;
  return `${i === 0 ? 'M' : 'L'}${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
}).join(' ') + ' Z';

/**
 * 棋子渲染（SVG）。
 * 四种风格，且同一风格下红/蓝不仅颜色不同，纹样/轮廓也不同：
 *  gem   玉璧——中心穿孔，红为四瓣云纹，蓝为八芒放射
 *  star  星芒——红为四角星，蓝为八角星
 *  stone 围棋子——哑光，红心中一点，蓝心中一方
 *  scale 鳞羽——红刻龙鳞，蓝刻凤羽
 */
export function Piece({ x, y, color, role, style, fresh, ghost }: PieceProps) {
  const isRed = color === 'red';
  const grad = isRed ? 'url(#gradRed)' : 'url(#gradBlue)';
  const cls = `piece piece-${color} style-${style} ${role !== 'normal' ? `is-${role}` : ''} ${
    fresh ? 'is-fresh' : ''
  } ${ghost ? 'is-ghost' : ''}`;

  return (
    <g transform={`translate(${x} ${y})`} className={cls}>
      <ellipse cx="0" cy="33" rx="34" ry="8" className="pc-shadow" />
      <g className="pc-anim">
        {style === 'gem' && (
          <>
            <circle r="40" fill={grad} className="pc-body" />
            <circle r="40" fill="none" className="pc-rim" />
            <circle r="30" fill="none" className="pc-groove" />
            <circle r="12" className="pc-hole" />
            <circle r="12" fill="none" className="pc-hole-ring" />
            {isRed ? (
              <g className="motif motif-lotus">
                {[0, 90, 180, 270].map((a) => (
                  <path
                    key={a}
                    d="M0 -29 C5 -24 5 -17 0 -14 C-5 -17 -5 -24 0 -29 Z"
                    transform={`rotate(${a})`}
                  />
                ))}
              </g>
            ) : (
              <g className="motif motif-ray">
                {Array.from({ length: 8 }).map((_, i) => (
                  <path key={i} d="M0 -16 L0 -30" transform={`rotate(${i * 45 + 22.5})`} />
                ))}
              </g>
            )}
            <ellipse cx="-10" cy="-14" rx="15" ry="9" className="pc-hi" />
          </>
        )}

        {style === 'star' && (
          <>
            {isRed ? (
              <path d={STAR4} fill={grad} className="pc-body" />
            ) : (
              <path d={STAR8} fill={grad} className="pc-body" />
            )}
            <path d={isRed ? STAR4 : STAR8} fill="none" className="pc-rim" />
            <circle r="13" className="pc-core-dot" />
            <ellipse cx="-8" cy="-12" rx="9" ry="5" className="pc-hi" />
          </>
        )}

        {style === 'stone' && (
          <>
            <circle r="40" fill={grad} className="pc-body matte" />
            <circle r="40" fill="none" className="pc-rim" />
            <circle r="29" fill="none" className="pc-hairline" />
            {isRed ? (
              <g className="motif motif-sun">
                <circle r="6" className="pc-core-dot" />
                {[0, 90, 180, 270].map((a) => (
                  <path key={a} d="M0 -11.5 L0 -15" transform={`rotate(${a})`} />
                ))}
              </g>
            ) : (
              <g className="motif motif-moon">
                <rect x="-5.5" y="-5.5" width="11" height="11" rx="1.8" className="pc-core-dot" />
                {[45, 135, 225, 315].map((a) => (
                  <path key={a} d="M0 -12 L0 -15.5" transform={`rotate(${a})`} />
                ))}
              </g>
            )}
            <ellipse cx="-11" cy="-15" rx="12" ry="6" className="pc-hi soft" />
          </>
        )}

        {style === 'scale' && (
          <>
            <circle r="40" fill={grad} className="pc-body" />
            <circle r="40" fill="none" className="pc-rim" />
            <path
              d={Array.from({ length: 8 }, (_, i) => {
                const a = (Math.PI * 2 * i) / 8 - Math.PI / 8;
                return `${i === 0 ? 'M' : 'L'}${(Math.cos(a) * 35).toFixed(1)} ${(Math.sin(a) * 35).toFixed(1)}`;
              }).join(' ') + ' Z'}
              fill="none"
              className="pc-octagon"
            />
            {isRed ? (
              <g className="motif motif-scale">
                {[0, 1, 2].map((row) => (
                  <path
                    key={row}
                    d={Array.from({ length: 5 }, (_, i) => {
                      const cx = -24 + i * 12 - (row % 2) * 6;
                      const cy = -12 + row * 13;
                      return `M${cx - 6} ${cy} Q${cx} ${cy + 7} ${cx + 6} ${cy}`;
                    }).join(' ')}
                  />
                ))}
              </g>
            ) : (
              <g className="motif motif-feather">
                {Array.from({ length: 9 }).map((_, i) => (
                  <path key={i} d={`M0 4 L${-3 - i * 1.2} ${-24 - i * 1.4}`} transform={`rotate(${-60 + i * 15})`} />
                ))}
              </g>
            )}
            <circle r="7" className="pc-core-dot" />
            <ellipse cx="-10" cy="-14" rx="13" ry="7" className="pc-hi" />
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
