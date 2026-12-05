import { useEffect, useRef, useState } from 'react';
import type { Color } from '../lib/game/engine';
import type { Geometry } from '../lib/game/geometry';
import dragonImg from '../assets/fx/dragon.webp';
import phoenixImg from '../assets/fx/phoenix.webp';

export interface FxItem {
  id: number;
  kind: 'dragon' | 'phoenix';
  line: string[];
  color: Color;
  /** 多条同时成立时依次出场，避免糊成一团 */
  delay?: number;
}

const U = 100;
const C = 500;
const px = (x: number) => C + x * U;
const py = (y: number) => C - y * U;

const DRAGON_W = 400;
const DRAGON_H = 300;
const PHX_W = 300;
const PHX_H = 300;

function DragonFx({ x1, y1, x2, y2 }: { x1: number; y1: number; x2: number; y2: number }) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  // 线从右往左时，rotate 会把龙整个倒过来 —— 用垂直镜像把"上"始终留在上方
  const flipY = Math.cos((ang * Math.PI) / 180) < 0 ? -1 : 1;
  const off = -(len + DRAGON_W * 0.6);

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
      <g transform={`translate(${x1} ${y1}) rotate(${ang}) scale(1 ${flipY})`}>
        <g className="dragon-run" style={{ ['--from' as any]: `${off}px`, ['--to' as any]: `${len + DRAGON_W * 0.5}px` }}>
          <g className="dragon-sway">
            <image
              href={dragonImg}
              x={-DRAGON_W / 2}
              y={-DRAGON_H / 2}
              width={DRAGON_W}
              height={DRAGON_H}
              preserveAspectRatio="xMidYMid meet"
              className="fx-sprite"
            />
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
  void ang;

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
      <g transform={`translate(${cx} ${cy})`} className="phx-body">
        <g className="phx-rise">
          <image
            href={phoenixImg}
            x={-PHX_W / 2}
            y={-PHX_H / 2}
            width={PHX_W}
            height={PHX_H}
            preserveAspectRatio="xMidYMid meet"
            className="fx-sprite phx-sprite"
          />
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
  const [show, setShow] = useState(!item.delay);
  const first = geom.cellById[item.line[0]];
  const last = geom.cellById[item.line[item.line.length - 1]];
  const x1 = px(first.x);
  const y1 = py(first.y);
  const x2 = px(last.x);
  const y2 = py(last.y);

  useEffect(() => {
    if (!item.delay) return;
    const t = setTimeout(() => setShow(true), item.delay);
    return () => clearTimeout(t);
  }, [item.delay]);

  useEffect(() => {
    if (!show) return;
    const t = setTimeout(
      () => {
        if (!done.current) {
          done.current = true;
          onDone(item.id);
        }
      },
      (item.kind === 'phoenix' ? 2900 : 2300) + (item.delay || 0),
    );
    return () => clearTimeout(t);
  }, [item.id, item.kind, item.delay, onDone, show]);

  if (!show) return null;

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
