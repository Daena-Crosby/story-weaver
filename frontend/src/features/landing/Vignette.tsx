/** An original line engraving: an arched library alcove, an open volume and a candle. */
export function Vignette({ className }: { className?: string }) {
  const shelves = [118, 168, 218];
  const spines = [14, 9, 17, 11, 8, 15, 12, 18, 10, 13, 9, 16, 11, 14, 8];
  return (
    <svg viewBox="0 0 520 480" className={className} role="img" aria-label="Engraving of an open book on a writing desk beneath a library arch">
      <g fill="none" stroke="#b08a50" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M60 372V190C60 86 150 26 260 26s200 60 200 164v182" />
        <path d="M76 372V192C76 98 158 42 260 42s184 56 184 150v180" opacity=".55" />
        <path d="M250 26l10-14 10 14M54 190h28M438 190h28" />
        {shelves.map((y, row) => (
          <g key={y} opacity={0.75 - row * 0.08}>
            <path d={`M92 ${y}H428`} />
            {spines.map((width, i) => {
              const x = 100 + spines.slice(0, i).reduce((sum, w) => sum + w + 6, 0);
              const height = 24 + ((i * 7 + row * 11) % 17);
              return x + width > 420 ? null : <path key={i} d={`M${x} ${y}v-${height}h${width}v${height}M${x} ${y - height + 6}h${width}`} />;
            })}
          </g>
        ))}
        <path d="M24 372h472M38 386h444M70 386l-12 80M450 386l12 80" />
      </g>
      <g stroke="#806641" strokeWidth="1.2" strokeLinejoin="round">
        <path d="M260 290c-34-24-86-30-150-16v82c64-14 116-8 150 16 34-24 86-30 150-16v-82c-64-14-116-8-150 16z" fill="#f1e9da" />
        <path d="M260 290v82M104 280v84c66-12 122-6 156 18 34-24 90-30 156-18v-84" fill="none" />
        <g fill="none" opacity=".75">
          {[296, 307, 318, 329, 340].map((y, i) => (
            <g key={y}>
              <path d={`M130 ${y - 10}c38-6 ${i === 4 ? 40 : 76}-2 ${i === 4 ? 56 : 108} 9`} />
              <path d={`M282 ${y - 1}c32-11 70-15 108-9`} />
            </g>
          ))}
        </g>
      </g>
      <g stroke="#b08a50" strokeWidth="1.2" fill="none">
        <path d="M444 372v-52h16v52M436 372h32" />
        <path d="M452 320v-8" />
        <path d="M452 286c9 10 9 22 0 26-9-4-9-16 0-26z" fill="#e7c27d" />
        <circle cx="452" cy="300" r="34" opacity=".25" />
        <path d="M88 372c-2-20 8-30 20-30s22 10 20 30zM108 342c6-44 30-78 64-104-10 40-26 70-58 92M124 312l18-4M132 296l20-6M141 280l18-8" />
      </g>
    </svg>
  );
}
