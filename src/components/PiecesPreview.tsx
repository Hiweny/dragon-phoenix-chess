import { Piece, PieceDefs, type PieceStyle } from './Pieces';

const STYLES: { key: PieceStyle; name: string }[] = [
  { key: 'gem', name: '玉璧' },
  { key: 'stone', name: '围棋子' },
  { key: 'star', name: '星芒' },
  { key: 'scale', name: '鳞羽' },
];

export function PiecesPreview() {
  return (
    <div style={{ padding: '20px 12px', overflow: 'auto' }}>
      <svg viewBox="0 0 460 620" style={{ width: '100%', maxWidth: 460, display: 'block', margin: '0 auto' }}>
        <defs><PieceDefs /></defs>
        {STYLES.map((st, i) => (
          <g key={st.key} transform={`translate(0 ${i * 150 + 40})`}>
            <text x="8" y="10" fill="var(--ink-3)" fontSize="13" fontFamily="var(--font-sans)">
              {st.name} ({st.key})
            </text>
            <Piece x={130} y={70} color="red" role="normal" style={st.key} />
            <Piece x={250} y={70} color="blue" role="normal" style={st.key} />
            <Piece x={350} y={70} color="red" role="dragon" style={st.key} />
          </g>
        ))}
      </svg>
    </div>
  );
}
