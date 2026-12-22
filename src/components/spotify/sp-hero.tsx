import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Play, Shuffle } from "lucide-react";
import { Thumbnail } from "@/components/shared/thumbnail";
import { SpIcon } from "@/components/spotify/sp-bits";
import { useEntityHeaderStore } from "@/lib/store/entity-header";
import { bestThumb, useArtColor } from "@/lib/use-art-color";

function kindLabel(path: string, round: boolean): string {
  if (round || path.startsWith("/artist")) return "Artista";
  if (path.startsWith("/album")) return "Álbum";
  if (path.startsWith("/playlist") || path.startsWith("/library"))
    return "Playlist";
  return "";
}

/** Tamaño del título según su longitud, como hace Spotify con los nombres largos. */
function titleSize(title: string): string {
  const n = title.length;
  if (n <= 14) return "is-xl";
  if (n <= 26) return "is-l";
  if (n <= 44) return "is-m";
  return "is-s";
}

/**
 * Cabecera de álbum / artista / playlist en la web: banda con el color de la
 * portada, título grande, barra de acciones y una barra compacta fija que
 * aparece al hacer scroll. Lee la configuración que publica cada ruta.
 */
export function SpHero() {
  const config = useEntityHeaderStore((s) => s.config);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const color = useArtColor(bestThumb(config?.thumbnails), config?.title ?? "");
  const actionsRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  const hasConfig = config !== null;

  useEffect(() => {
    const el = actionsRef.current;
    const root = document.querySelector("main.app-scroll");
    if (!el || !root) return;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting), {
      root,
      rootMargin: "-64px 0px 0px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasConfig]);

  // El degradado vive en el propio scroller (fondo que se desplaza con el contenido),
  // así no hay corte entre la cabecera y la lista.
  useEffect(() => {
    const main = document.querySelector<HTMLElement>("main.app-scroll");
    if (!main) return;
    main.style.setProperty("--hero", color);
    return () => {
      main.style.removeProperty("--hero");
    };
  }, [color]);

  if (!config) return null;
  const label = kindLabel(path, !!config.round);
  const style = { "--hero": color } as React.CSSProperties;

  return (
    <>
      <div
        className={"sp-sticky" + (stuck ? " is-shown" : "")}
        style={style}
        aria-hidden={!stuck}
      >
        {config.onPlay && (
          <button
            type="button"
            className="sp-fab is-md is-static"
            aria-label={`Reproducir ${config.title}`}
            tabIndex={stuck ? 0 : -1}
            onClick={config.onPlay}
          >
            <Play fill="currentColor" />
          </button>
        )}
        <b>{config.title}</b>
      </div>
      <section
        className={"sp-hero" + (config.round ? " is-artist" : "")}
        style={style}
      >
        <div className="sp-hero-band">
          <div className="sp-hero-cover">
            <Thumbnail
              thumbnails={config.thumbnails}
              alt={config.title}
              round={config.round}
              className={"sp-hero-img" + (config.round ? " is-round" : "")}
              targetSize={512}
              highRes
            />
          </div>
          <div className="sp-hero-info">
            {label && <span className="sp-hero-kind">{label}</span>}
            <h1
              className={"sp-hero-title " + titleSize(config.title)}
              title={config.title}
            >
              {config.title}
            </h1>
            {(config.subtitle || config.metadata) && (
              <p className="sp-hero-meta">
                {config.subtitle ? (
                  <span className="sp-hero-sub">{config.subtitle}</span>
                ) : null}
                {config.subtitle && config.metadata ? (
                  <span aria-hidden="true"> • </span>
                ) : null}
                {config.metadata ? <span>{config.metadata}</span> : null}
              </p>
            )}
          </div>
        </div>
        <div className="sp-hero-actions" ref={actionsRef}>
          <div className="sp-hero-actions-start">{config.actions}</div>
          <div className="sp-hero-actions-end">
            {config.onShuffle && (
              <SpIcon
                title="Reproducir en aleatorio"
                className="is-lg"
                onClick={config.onShuffle}
              >
                <Shuffle />
              </SpIcon>
            )}
            {config.onPlay && (
              <button
                type="button"
                className="sp-fab is-lg is-static"
                aria-label={`Reproducir ${config.title}`}
                onClick={config.onPlay}
              >
                <Play fill="currentColor" />
              </button>
            )}
          </div>
        </div>
        {config.toolbar ? (
          <div className="sp-hero-toolbar">{config.toolbar}</div>
        ) : null}
      </section>
    </>
  );
}
