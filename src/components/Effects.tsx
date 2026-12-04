import { useEffect, useRef } from 'react';
import type { Color } from '../lib/game/engine';
import type { Geometry } from '../lib/game/geometry';

export interface FxItem {
  id: number;
  kind: 'dragon' | 'phoenix';
  line: string[];
  color: Color;
}

const U = 100;
const C = 500;
const px = (x: number) => C + x * U;
const py = (y: number) => C - y * U;

/** 一条金龙：头 + 角 + 须 + 鳞身 + 背鳍 + 四爪 + 尾 */
function DragonBody() {
  const segs = Array.from({ length: 9 }, (_, i) => {
    const x = -20 - i * 20;
    const y = Math.sin(i * 0.9) * 8;
    const r = Math.max(3.4, 13 - i * 1.05);
    return { x, y, r, i };
  });

  return (
    <g className="dragon-body">
      <path d="M-196 4 C-214 -4 -226 -18 -232 -34 M-196 4 C-212 8 -222 20 -226 32" className="dl-tail" />
      {segs.map((s) => (
        <path
          key={`f${s.i}`}
          d={`M${s.x - 6} ${s.y - s.r * 0.6} L${s.x} ${s.y - s.r - 9} L${s.x + 6} ${s.y - s.r * 0.6}`}
          className="dl-fin"
        />
      ))}
      {segs.map((s) => (
        <circle key={s.i} cx={s.x} cy={s.y} r={s.r} className="dl-seg" />
      ))}
      {segs.slice(1, 7).map((s) => (
        <path
          key={`s${s.i}`}
          d={`M${s.x - s.r * 0.55} ${s.y} Q${s.x} ${s.y + s.r * 0.55} ${s.x + s.r * 0.55} ${s.y}`}
          className="dl-scale"
        />
      ))}
      <g className="dl-leg">
        <path d="M-46 8 l-8 13 l11 5 l7 -9" />
        <path d="M-46 8 l-2 15 M-43 26 l-5 4 M-43 26 l4 5" />
      </g>
      <g className="dl-leg">
        <path d="M-138 6 l-8 14 l11 5 l7 -9" />
        <path d="M-138 6 l-1 16 M-135 25 l-5 4 M-135 25 l4 5" />
      </g>
      <g className="dl-head">
        <path d="M26 1 C22 -15 4 -20 -9 -11 C-16 -6 -16 6 -9 11 C4 20 22 16 26 1 Z" className="dl-head-shape" />
        <path d="M16 -11 C24 -22 30 -30 36 -34 C28 -30 24 -22 20 -14 Z" className="dl-horn" />
        <path d="M6 -13 C8 -26 10 -34 14 -40 C10 -30 6 -24 2 -16 Z" className="dl-horn" />
        <path d="M-8 10 C4 18 18 20 28 15" className="dl-jaw" />
        <path d="M20 3 C34 2 44 8 52 2" className="dl-whisker" />
        <path d="M18 8 C30 12 40 16 48 14" className="dl-whisker thin" />
        <circle cx="9" cy="-3" r="2.8" className="dl-eye" />
        <path d="M-6 -8 C-14 -14 -24 -12 -30 -6" className="dl-mane" />
      </g>
    </g>
  );
}

/** 一只凤凰：冠羽 + 双翼 + 长尾翎 */
function PhoenixBody() {
  return (
    <g className="phoenix-body">
      <g className="phx-tails">
        <path d="M-2 26 C-26 70 -58 100 -92 118" className="phx-tail" />
        <path d="M2 28 C2 76 -6 118 -18 148" className="phx-tail long" />
        <path d="M6 26 C30 68 62 96 96 112" className="phx-tail" />
        <circle cx="-96" cy="122" r="5" className="phx-tail-tip" />
        <circle cx="-20" cy="152" r="6" className="phx-tail-tip" />
        <circle cx="100" cy="116" r="5" className="phx-tail-tip" />
      </g>
      <g className="phx-wings">
        {[0, 1, 2].map((i) => (
          <path
            key={`l${i}`}
            d={`M-2 0 C-40 -${30 + i * 14} -${86 + i * 12} -${40 + i * 13} -${118 + i * 10} -${8 + i * 14} C-${76 + i * 10} -${2 + i * 8} -34 ${8 + i * 5} -2 ${12 + i * 5} Z`}
            className="phx-feather"
            style={{ ['--i' as any]: i }}
          />
        ))}
        {[0, 1, 2].map((i) => (
          <path
            key={`r${i}`}
            d={`M2 0 C40 -${30 + i * 14} ${86 + i * 12} -${40 + i * 13} ${118 + i * 10} -${8 + i * 14} C${76 + i * 10} -${2 + i * 8} 34 ${8 + i * 5} 2 ${12 + i * 5} Z`}
            className="phx-feather"
            style={{ ['--i' as any]: i }}
          />
        ))}
      </g>
      <path d="M0 -40 C9 -22 12 10 6 34 C2 44 -2 44 -6 34 C-12 10 -9 -22 0 -40 Z" className="phx-body-shape" />
      <g className="phx-crest">
        <path d="M0 -38 C-2 -50 -8 -58 -16 -62" />
        <path d="M0 -38 C2 -52 6 -60 12 -66" />
        <path d="M0 -38 C-6 -48 -14 -52 -22 -52" />
        <circle cx="-16" cy="-63" r="2.6" />
        <circle cx="13" cy="-67" r="2.6" />
      </g>
      <circle r="8" cy="-46" className="phx-head" />
      <path d="M0 -46 L14 -44 L0 -41 Z" className="phx-beak" />
      <circle cx="2.5" cy="-48" r="1.6" className="phx-eye" />
      <circle r="9" className="phx-core" />
    </g>
  );
}

function DragonFx({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;

  return (
    <g className="fx fx-dragon">
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        className="fx-beam"
        style={{ strokeDasharray: len, strokeDashoffset: len }}
      />
      <g transform={`translate(${x1} ${y1}) rotate(${ang})`}>
        <g className="dragon-run" style={{ ['--run' as any]: `${len + 70}px`, ['--dur' as any]: '1.9s' }}>
          <g transform="scale(0.92)">
            <DragonBody />
          </g>
        </g>
      </g>
      {Array.from({ length: 12 }).map((_, i) => (
        <circle
          key={i}
          r={1.4 + (i % 3)}
          className="fx-spark"
          style={{
            ['--sx' as any]: `${x1 + dx * (i / 12)}px`,
            ['--sy' as any]: `${y1 + dy * (i / 12)}px`,
            ['--sd' as any]: `${i * 0.05}s`,
          }}
        />
      ))}
    </g>
  );
}

function PhoenixFx({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const len = Math.hypot(x2 - x1, y2 - y1);

  return (
    <g className="fx fx-phoenix">
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        className="fx-beam fx-beam-phoenix"
        style={{ strokeDasharray: len, strokeDashoffset: len }}
      />
      <g transform={`translate(${cx} ${cy}) rotate(${ang + 90})`} className="phx-body">
        <g transform="scale(0.78)">
          <PhoenixBody />
        </g>
      </g>
      {Array.from({ length: 14 }).map((_, i) => (
        <circle
          key={i}
          r={1.3 + (i % 4) * 0.6}
          className="fx-mote"
          style={{
            ['--mx' as any]: `${cx + (i % 2 ? 1 : -1) * (16 + i * 10)}px`,
            ['--my' as any]: `${cy + (i % 3) * 10}px`,
            ['--md' as any]: `${i * 0.06}s`,
          }}
        />
      ))}
    </g>
  );
}

function Fx({ item, geom, onDone }: { item: FxItem; geom: Geometry; onDone: (id: number) => void }) {
  const done = useRef(false);
  const first = geom.cellById[item.line[0]];
  const last = geom.cellById[item.line[item.line.length - 1]];
  const x1 = px(first.x);
  const y1 = py(first.y);
  const x2 = px(last.x);
  const y2 = py(last.y);

  useEffect(() => {
    const t = setTimeout(
      () => {
        if (!done.current) {
          done.current = true;
          onDone(item.id);
        }
      },
      item.kind === 'phoenix' ? 2900 : 2300,
    );
    return () => clearTimeout(t);
  }, [item.id, item.kind, onDone]);

  return (
    <g className={`fx-layer ${item.color}`}>
      {item.kind === 'dragon' ? <DragonFx x1={x1} y1={y1} x2={x2} y2={y2} /> : <PhoenixFx x1={x1} y1={y1} x2={x2} y2={y2} />}
    </g>
  );
}

export function Effects({ items, geom, onDone }: { items: FxItem[]; geom: Geometry; onDone: (id: number) => void }) {
  return (
    <g className="fx-root">
      {items.map((it) => (
        <Fx key={it.id} item={it} geom={geom} onDone={onDone} />
      ))}
    </g>
  );
}
