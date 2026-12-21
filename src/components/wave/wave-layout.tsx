import type { ReactNode } from "react";
import { WaveHeader } from "@/components/wave/wave-header";
import { WaveSidebar } from "@/components/wave/wave-sidebar";
import { WavePlayer } from "@/components/wave/wave-player";
import { WaveBottomNav } from "@/components/wave/wave-bottom-nav";

/**
 * Estructura de WAVE (cabecera, barra lateral, panel central, reproductor y
 * navegación móvil) como rejilla CSS. `children` es el panel central.
 */
export function WaveLayout({
  hasTrack,
  children,
}: {
  hasTrack: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={"wshell" + (hasTrack ? " hasTrack" : "")}
      style={{ "--w-side": "245px", "--w-art": "161px" } as React.CSSProperties}
    >
      <WaveHeader />
      <WaveSidebar />
      <div className="wcontent">{children}</div>
      <WavePlayer />
      <WaveBottomNav />
    </div>
  );
}
