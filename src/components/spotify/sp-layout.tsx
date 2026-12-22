import { useEffect, type ReactNode, type RefObject } from "react";
import { useRouterState } from "@tanstack/react-router";
import { SpHeader, SpMobileTop } from "@/components/spotify/sp-header";
import { SpLibrary } from "@/components/spotify/sp-library";
import { SpPlayer } from "@/components/spotify/sp-player";
import { SpLyrics } from "@/components/spotify/sp-lyrics";
import { SpBottomNav } from "@/components/spotify/sp-bottom-nav";
import { SpHero } from "@/components/spotify/sp-hero";
import { useEntityHeaderStore } from "@/lib/store/entity-header";

/**
 * Estructura web al estilo Spotify: cabecera, «Tu biblioteca» a la izquierda,
 * panel central y reproductor abajo. En móvil: sin cabecera ni lateral, con
 * mini-reproductor flotante y pestañas inferiores (todo con CSS, sin saltos).
 */
export function SpLayout({
  hasTrack,
  children,
}: {
  hasTrack: boolean;
  children: ReactNode;
}) {
  return (
    <div className={"sp" + (hasTrack ? " has-track" : "")}>
      <SpHeader />
      <aside className="sp-side">
        <SpLibrary />
      </aside>
      <div className="sp-content">{children}</div>
      <SpPlayer />
      <SpLyrics />
      <SpBottomNav />
    </div>
  );
}

/** Scroller del panel central: barra móvil + cabecera de entidad + contenido de la ruta. */
export function SpScroller({
  mainRef,
  children,
}: {
  mainRef: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  // iOS Safari solo aplica :active si hay algún listener táctil en el documento.
  useEffect(() => {
    const noop = () => {};
    document.addEventListener("touchstart", noop, { passive: true });
    return () => document.removeEventListener("touchstart", noop);
  }, []);
  const hasHero = useEntityHeaderStore((s) => s.config !== null);
  const path = useRouterState({ select: (s) => s.location.pathname });
  return (
    <main
      ref={mainRef}
      className={"app-scroll sp-main" + (hasHero ? " has-hero" : "")}
      data-path={path}
    >
      <SpMobileTop />
      <SpHero />
      <div key={path} className="app-scroll-content sp-page">
        {children}
      </div>
    </main>
  );
}
