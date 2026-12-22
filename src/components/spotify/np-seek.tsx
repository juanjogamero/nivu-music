import { useRef } from "react";

/**
 * Barra deslizante propia (div + eventos de puntero) para «Reproduciendo»:
 * se ve igual en todos los navegadores, sin depender de los estilos internos
 * de <input type="range">. Soporta ratón, táctil y teclado.
 */
export function NpSeek({
  label,
  value,
  max,
  step,
  disabled,
  onChange,
  onCommit,
  className = "",
}: {
  label: string;
  value: number;
  max: number;
  step: number;
  disabled?: boolean;
  onChange: (v: number) => void;
  onCommit?: (v: number) => void;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(value);
  const pct = max > 0 ? Math.min(100, Math.max(0, (100 * value) / max)) : 0;
  const at = (x: number) => {
    const r = ref.current!.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (x - r.left) / r.width));
    const v = Math.round((t * max) / step) * step;
    last.current = v;
    onChange(v);
  };
  return (
    <div
      ref={ref}
      className={"np-seek " + className + (disabled ? " is-disabled" : "")}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.round(value * 10) / 10}
      aria-disabled={disabled}
      onPointerDown={(e) => {
        if (disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        at(e.clientX);
      }}
      onPointerMove={(e) => {
        if (!disabled && e.currentTarget.hasPointerCapture(e.pointerId))
          at(e.clientX);
      }}
      onPointerUp={(e) => {
        if (disabled || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        e.currentTarget.releasePointerCapture(e.pointerId);
        onCommit?.(last.current);
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        const d = max > 20 ? 5 : max / 20;
        let v: number | null = null;
        if (e.key === "ArrowRight" || e.key === "ArrowUp")
          v = Math.min(max, value + d);
        else if (e.key === "ArrowLeft" || e.key === "ArrowDown")
          v = Math.max(0, value - d);
        else if (e.key === "Home") v = 0;
        else if (e.key === "End") v = max;
        if (v === null) return;
        e.preventDefault();
        onChange(v);
        onCommit?.(v);
      }}
    >
      <i className="np-seek-fill" style={{ width: `${pct}%` }} />
      <b className="np-seek-thumb" style={{ left: `${pct}%` }} />
    </div>
  );
}
