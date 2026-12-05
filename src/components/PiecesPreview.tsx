import { Piece, PieceDefs, RED_STYLES, BLUE_STYLES } from './Pieces';

export function PiecesPreview() {
  const rows = Math.max(RED_STYLES.length, BLUE_STYLES.length);
  const rowH = 132;
  const H = rows * rowH + 70;
  return (
    <div style={{ padding: '20px 12px', overflow: 'auto' }}>
      <div style={{ textAlign: 'center', color: 'var(--ink-3)', fontSize: 12, marginBottom: 8 }}>
        红方 ← 素材 / 矢量 → 蓝方 · 预览
      </div>
      <svg
        viewBox={`0 0 520 ${H}`}
        style={{ width: '100%', maxWidth: 520, display: 'block', margin: '0 auto' }}
      >
        <defs>
          <PieceDefs />
        </defs>
        {Array.from({ length: rows }).map((_, i) => {
          const r = RED_STYLES[i];
          const b = BLUE_STYLES[i];
          const y = i * rowH + 56;
          return (
            <g key={i}>
              {r && (
                <>
                  <text x="14" y={y + 4} fill="var(--ink-3)" fontSize="11">
                    {r.name}
                  </text>
                  <Piece x={90} y={y} color="red" role="normal" style={r.key} />
                  <Piece x={168} y={y} color="red" role="dragon" style={r.key} />
                  <Piece x={246} y={y} color="red" role="phoenix" style={r.key} />
                </>
              )}
              <line x1="300" y1={y - 46} x2="300" y2={y + 46} stroke="var(--panel-line)" />
              {b && (
                <>
                  <text x="326" y={y + 4} fill="var(--ink-3)" fontSize="11">
                    {b.name}
                  </text>
                  <Piece x={388} y={y} color="blue" role="normal" style={b.key} />
                  <Piece x={452} y={y} color="blue" role="dragon" style={b.key} />
                </>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
