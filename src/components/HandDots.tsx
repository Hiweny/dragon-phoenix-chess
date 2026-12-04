export function HandDots({ n, total }: { n: number; total: number }) {
  return (
    <div className="hand-dots" aria-hidden>
      {Array.from({ length: total }).map((_, i) => (
        <span key={i} className={i < n ? 'on' : ''} />
      ))}
    </div>
  );
}
