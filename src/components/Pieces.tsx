import type { Color, Role } from '../lib/game/engine';
import { sound } from '../lib/sound';
import redApple from '../assets/pieces/red-apple.webp';
import redGothic from '../assets/pieces/red-gothic.webp';
import redBone from '../assets/pieces/red-bone.webp';
import blueOrbit from '../assets/pieces/blue-orbit.webp';
import blueBurst from '../assets/pieces/blue-burst.webp';
import blueRose from '../assets/pieces/blue-rose.webp';
import redSun from '../assets/pieces/red-sun.webp';

export type PieceStyle = string;

export interface StyleMeta {
  key: string;
  name: string;
  desc: string;
  img?: string;
}

/** 红方可选：星芒（四角星）/ 赤日 / 红果 / 葬雪 / 蛇骨 */
export const RED_STYLES: StyleMeta[] = [
  { key: 'star', name: '星芒', desc: '四角星' },
  { key: 'sun', name: '祥云日', desc: '祥云旭日', img: redSun },
  { key: 'apple', name: '红果', desc: '平安夜', img: redApple },
  { key: 'gothic', name: '葬雪', desc: '哥特葬仪', img: redGothic },
  { key: 'bone', name: '蛇骨', desc: '骨蛇盘绕', img: redBone },
];

/** 蓝方可选：星芒（八角星）/ 弯月 / 星轨 / 蔷薇 / 星火 */
export const BLUE_STYLES: StyleMeta[] = [
  { key: 'star', name: '星芒', desc: '八角星' },
  { key: 'moon', name: '弯月', desc: '新月' },
  { key: 'orbit', name: '星轨', desc: '星系', img: blueOrbit },
  { key: 'rose', name: '蔷薇', desc: '白玫瑰', img: blueRose },
  { key: 'burst', name: '星火', desc: '烟花', img: blueBurst },
];

export function stylesFor(color: Color): StyleMeta[] {
  return color === 'red' ? RED_STYLES : BLUE_STYLES;
}

export const PIECE_IMAGES: string[] = [redApple, redGothic, redBone, redSun, blueOrbit, blueRose, blueBurst];

const IMG: Record<string, string> = {
  sun: redSun,
  apple: redApple,
  gothic: redGothic,
  bone: redBone,
  orbit: blueOrbit,
  rose: blueRose,
  burst: blueBurst,
};

/** 棋子所需的渐变定义（任何渲染棋子的 SVG 都要包含一次） */
export function PieceDefs() {
  return (
    <>
      <radialGradient id="softShadow">
        <stop offset="0%" stopColor="#000000" stopOpacity=".5" />
        <stop offset="62%" stopColor="#000000" stopOpacity=".2" />
        <stop offset="100%" stopColor="#000000" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="gradRed" cx="34%" cy="26%" r="78%">
        <stop offset="0%" className="st-red-1" />
        <stop offset="46%" className="st-red-2" />
        <stop offset="100%" className="st-red-3" />
      </radialGradient>
      <radialGradient id="gradBlue" cx="34%" cy="26%" r="78%">
        <stop offset="0%" className="st-blue-1" />
        <stop offset="46%" className="st-blue-2" />
        <stop offset="100%" className="st-blue-3" />
      </radialGradient>
      <radialGradient id="gradSun" cx="42%" cy="34%" r="70%">
        <stop offset="0%" className="st-sun-1" />
        <stop offset="55%" className="st-sun-2" />
        <stop offset="100%" className="st-sun-3" />
      </radialGradient>
      <radialGradient id="gradMoon" cx="40%" cy="30%" r="76%">
        <stop offset="0%" className="st-moon-1" />
        <stop offset="55%" className="st-moon-2" />
        <stop offset="100%" className="st-moon-3" />
      </radialGradient>
    </>
  );
}

/** 四角星 */
const STAR4 = 'M0 -42 C5 -12 12 -5 42 0 C12 5 5 12 0 42 C-5 12 -12 5 -42 0 C-12 -5 -5 -12 0 -42 Z';
/** 八芒星 */
const STAR8 =
  Array.from({ length: 16 }, (_, i) => {
    const r = i % 2 === 0 ? 40 : 16;
    const a = (Math.PI * 2 * i) / 16 - Math.PI / 2;
    return `${i === 0 ? 'M' : 'L'}${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
  }).join(' ') + ' Z';

/** 小四角星（月亮旁的星子） */
function sparkle(cx: number, cy: number, r: number) {
  const k = r * 0.24;
  return `M${cx} ${cy - r} C${cx + k} ${cy - k} ${cx + k} ${cy - k} ${cx + r} ${cy} C${cx + k} ${cy + k} ${cx + k} ${cy + k} ${cx} ${cy + r} C${cx - k} ${cy + k} ${cx - k} ${cy + k} ${cx - r} ${cy} C${cx - k} ${cy - k} ${cx - k} ${cy - k} ${cx} ${cy - r} Z`;
}

/** 弯月路径：外圆 + 内圆（evenodd 挖出月牙） */
/** 弯月：外圆 r37 挖掉内圆（圆心右移 5.5、r31，严格内含），evenodd 得月牙 */
const MOON_PATH =
  'M0 -37 A37 37 0 1 0 0 37 A37 37 0 1 0 0 -37 Z ' +
  'M5.5 -31 A31 31 0 1 1 5.5 31 A31 31 0 1 1 5.5 -31 Z';

interface PieceProps {
  x: number;
  y: number;
  color: Color;
  role: Role;
  style: PieceStyle;
  fresh?: boolean;
  ghost?: boolean;
}

/**
 * 棋子渲染：
 *  图片棋子（红果/葬雪/蛇骨/星轨/蔷薇/星火）直接使用抠好的素材；
 *  矢量棋子（星芒/赤日/弯月）为 SVG 绘制。
 * 红蓝两方各自独立选择样式，不必成对。
 */
export function Piece({ x, y, color, role, style, fresh, ghost }: PieceProps) {
  const isRed = color === 'red';
  const list = stylesFor(color);
  const key = list.some((s) => s.key === style) ? style : 'star';
  const img = IMG[key];
  const cls = `piece piece-${color} style-${key} ${role !== 'normal' ? `is-${role}` : ''} ${
    fresh ? 'is-fresh' : ''
  } ${ghost ? 'is-ghost' : ''}`;

  const roleMark = (
    <>
      {role === 'dragon' && <circle r="33" fill="none" className="pc-role-dragon" />}
      {role === 'phoenix' && (
        <>
          <circle r="33" fill="none" className="pc-role-phoenix" />
          <circle r="27" fill="none" className="pc-role-phoenix2" />
        </>
      )}
    </>
  );

  return (
    <g transform={`translate(${x} ${y})`} className={cls}>
      <ellipse cx="0" cy="32" rx="33" ry="7.5" className="pc-shadow" />
      <g className="pc-anim">
        {img ? (
          <>
            <image
              href={img}
              x="-45"
              y="-45"
              width="90"
              height="90"
              preserveAspectRatio="xMidYMid meet"
              className="pc-img"
            />
            {roleMark}
            <ellipse cx="-12" cy="-20" rx="13" ry="6" className="pc-hi ghost-hi" />
          </>
        ) : key === 'sun' ? (
          <>
            <g className="sun-rays">
              {Array.from({ length: 12 }).map((_, i) => (
                <path key={i} d="M-3.4 -31 L0 -45 L3.4 -31 Z" transform={`rotate(${i * 30})`} />
              ))}
            </g>
            <circle r="31" fill="url(#gradSun)" className="pc-body" />
            <circle r="31" fill="none" className="pc-rim" />
            <circle r="23" fill="none" className="sun-ring" />
            <circle r="12" fill="url(#gradSun)" className="sun-core" />
            <path d="M-18 -6 Q-9 -13 0 -6 Q9 -13 18 -6" fill="none" className="sun-cloud" />
            <path d="M-18 6 Q-9 -1 0 6 Q9 -1 18 6" fill="none" className="sun-cloud dim" />
            <ellipse cx="-10" cy="-15" rx="12" ry="6" className="pc-hi" />
            {roleMark}
          </>
        ) : key === 'moon' ? (
          <>
            <circle r="40" className="moon-halo" />
            <path d={MOON_PATH} fillRule="evenodd" fill="url(#gradMoon)" className="pc-body" />
            <path d={MOON_PATH} fillRule="evenodd" fill="none" className="pc-rim moon-rim" />
            <g className="moon-stars">
              <path d={sparkle(20, -24, 9)} />
              <path d={sparkle(30, 4, 6)} />
              <path d={sparkle(14, 26, 4.6)} />
            </g>
            <ellipse cx="-13" cy="-16" rx="9" ry="5" className="pc-hi" />
            {roleMark}
          </>
        ) : (
          <>
            <path d={isRed ? STAR4 : STAR8} fill={isRed ? 'url(#gradRed)' : 'url(#gradBlue)'} className="pc-body" />
            <path d={isRed ? STAR4 : STAR8} fill="none" className="pc-rim" />
            <path d={isRed ? STAR4 : STAR8} fill="none" className="pc-star-inner" />
            {roleMark}
          </>
        )}
      </g>
    </g>
  );
}


/** 棋子样式选择器（设置面板 / 联机外观面板共用） */
export function StylePicker({
  color,
  value,
  onPick,
}: {
  color: Color;
  value: string;
  onPick: (key: string) => void;
}) {
  const list = stylesFor(color);
  return (
    <div className={`style-grid ${color}`}>
      {list.map((s) => (
        <button
          key={s.key}
          className={`style-opt ${value === s.key ? 'on' : ''}`}
          onClick={() => {
            onPick(s.key);
            sound.play('click');
          }}
        >
          <svg viewBox="-52 -52 104 104" width="54" height="54" aria-hidden>
            <PieceDefs />
            <Piece x={0} y={0} color={color} role="normal" style={s.key} />
          </svg>
          <span className="so-name">{s.name}</span>
        </button>
      ))}
    </div>
  );
}
