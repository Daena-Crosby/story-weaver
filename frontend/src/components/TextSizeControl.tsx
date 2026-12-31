import { useId } from 'react';
import { TEXT_SIZE } from '../services/profile';

type Props = {
  value: number;
  onChange: (size: number) => void;
  /** Hidden where the manuscript itself is on screen. */
  preview?: boolean;
};

/** Sets the size of manuscript text only; the rest of the interface and browser zoom are untouched. */
export function TextSizeControl({ value, onChange, preview = true }: Props) {
  const id = useId();
  const set = (size: number) => onChange(Math.min(TEXT_SIZE.max, Math.max(TEXT_SIZE.min, size)));
  return (
    <div role="group" aria-labelledby={`${id}-label`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="label" id={`${id}-label`}>Manuscript text size</span>
        <span className="meta text-[10px]" aria-hidden="true">{value} px</span>
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className="btn btn-sm min-w-11 font-reading text-xs" aria-label="A− smaller text" disabled={value <= TEXT_SIZE.min} onClick={() => set(value - 1)}>A−</button>
        <input type="range" min={TEXT_SIZE.min} max={TEXT_SIZE.max} value={value} aria-label="Manuscript text size" aria-valuetext={`${value} pixels`}
          className="min-w-0 flex-1 accent-[var(--brass)]" onChange={(e) => set(Number(e.target.value))} />
        <button type="button" className="btn btn-sm min-w-11 font-reading text-lg" aria-label="A+ larger text" disabled={value >= TEXT_SIZE.max} onClick={() => set(value + 1)}>A+</button>
      </div>
      {preview ? (
        <p className="paper mt-2 overflow-hidden border border-line-paper px-4 py-3 font-reading leading-relaxed" style={{ fontSize: value }} data-testid="text-size-preview">
          The lamp burned low while the tide came in.
        </p>
      ) : null}
      <p className="hint">Changes your manuscript text only.</p>
    </div>
  );
}
