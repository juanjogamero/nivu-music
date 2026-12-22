import { BINS, heatShape, useListenHeat } from "@/lib/store/listen-heat";

/** Barras finas sobre la barra de progreso con las zonas que más repites (solo si hay datos). */
export function SpHeat({ videoId }: { videoId: string }) {
  const bins = useListenHeat((s) => s.heat[videoId]);
  const shape = heatShape(bins);
  if (!shape) return null;
  return (
    <svg
      className="sp-heat"
      viewBox={`0 0 ${BINS} 10`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {shape.map((v, i) => (
        <rect
          key={i}
          x={i + 0.1}
          width={0.8}
          y={10 - Math.max(0.6, v * 10)}
          height={Math.max(0.6, v * 10)}
          rx={0.3}
        />
      ))}
    </svg>
  );
}
