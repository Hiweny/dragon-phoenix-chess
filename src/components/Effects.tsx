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

function DragonFx({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  const segs = [0, 1, 2, 3, 4, 5, 6];

  return (
    <g className="fx fx-dragon">
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        className="fx-beam"
        style={{ strokeDasharray: len, strokeDashoffset: len, ['--len' as any]: len }}
      />
      <g transform={`translate(${x1} ${y1}) rotate(${ang})`}>
        <g transform="scale(1.55)">
        <g className="dragon-run" style={{ ['--run' as any]: `${len / 1.55}px`, ['--dur' as any]: '1.7s' }}>
          <g className="dragon-head">
            <path d="M22 0 C18 -13 2 -16 -6 -9 C-10 -5 -10 5 -6 9 C2 16 18 13 22 0 Z" className="dl-head" />
            <path d="M12 -11 L20 -22 L6 -15 Z" className="dl-horn" />
            <path d="M12 11 L20 22 L6 15 Z" className="dl-horn" />
            <circle cx="6" cy="-3" r="2.4" className="dl-eye" />
            <circle cx="6" cy="3" r="2.4" className="dl-eye" />
            <path d="M-4 0 C-14 -6 -24 -2 -30 4" className="dl-whisker" />
          </g>
          {segs.map((i) => (
            <g key={i} className="dragon-seg" style={{ ['--i' as any]: i }}>
              <circle cx={-16 - i * 26} cy={Math.sin(i * 1.2) * 9} r={Math.max(4, 15 - i * 1.7)} className="dl-seg" />
            </g>
          ))}
        </g>
        </g>
      </g>
      {Array.from({ length: 10 }).map((_, i) => (
        <circle
          key={i}
          r={1.6 + (i % 3)}
          className="fx-spark"
          style={{
            ['--sx' as any]: `${x1 + dx * (i / 10)}px`,
            ['--sy' as any]: `${y1 + dy * (i / 10)}px`,
            ['--sd' as any]: `${i * 0.06}s`,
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
        style={{ strokeDasharray: len, strokeDashoffset: len, ['--len' as any]: len }}
      />
      <g transform={`translate(${cx} ${cy}) rotate(${ang + 90})`} className="phx-body">
        <g transform="scale(1.3)">
        <g className="phx-wings">
          {[0, 1, 2].map((i) => (
            <path
              key={`l${i}`}
              d={`M0 0 C-40 -${24 + i * 16} -${92 + i * 10} -${34 + i * 14} -${120 + i * 8} -${10 + i * 12} C-${80 + i * 8} -${4 + i * 10} -40 ${6 + i * 4} 0 ${8 + i * 6}`}
              className="phx-feather"
              style={{ ['--i' as any]: i }}
            />
          ))}
          {[0, 1, 2].map((i) => (
            <path
              key={`r${i}`}
              d={`M0 0 C40 -${24 + i * 16} ${92 + i * 10} -${34 + i * 14} ${120 + i * 8} -${10 + i * 12} C${80 + i * 8} -${4 + i * 10} 40 ${6 + i * 4} 0 ${8 + i * 6}`}
              className="phx-feather"
              style={{ ['--i' as any]: i }}
            />
          ))}
        </g>
        <path d="M0 -34 C10 -18 10 18 0 40 C-10 18 -10 -18 0 -34 Z" className="phx-crest" />
        <circle r="12" className="phx-core" />
        </g>
      </g>
      {Array.from({ length: 14 }).map((_, i) => (
        <circle
          key={i}
          r={1.4 + (i % 4) * 0.7}
          className="fx-mote"
          style={{
            ['--mx' as any]: `${cx + (i % 2 ? 1 : -1) * (20 + i * 9)}px`,
            ['--my' as any]: `${cy + (i % 3) * 8}px`,
            ['--md' as any]: `${i * 0.07}s`,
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
      item.kind === 'phoenix' ? 2400 : 1900,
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
