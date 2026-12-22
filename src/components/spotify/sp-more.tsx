import { useState } from "react";
import {
  AudioLines,
  Car,
  Ellipsis,
  Mic2,
  Radio,
  Share2,
  Users,
  Wand2,
} from "lucide-react";
import { SpIcon } from "@/components/spotify/sp-bits";
import { isAutoMix, setAutoMix } from "@/lib/auto-mix";
import { startRadio } from "@/lib/radio-start";
import { shareTrack } from "@/lib/share-track";
import { useParty } from "@/lib/party";
import { useNpUi } from "@/lib/store/np-ui";
import { usePlaybackSettings } from "@/lib/store/playback-settings";
import type { QueueTrack } from "@/lib/store/playback";

/** Menú «Más» de «Reproduciendo»: radio, karaoke, modo coche, mezcla y compartir. */
export function SpMore({ track }: { track: QueueTrack }) {
  const [open, setOpen] = useState(false);
  const mix = usePlaybackSettings(isAutoMix);
  const viz = useNpUi((s) => s.viz);
  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <SpIcon title="Más opciones" on={open} onClick={() => setOpen((o) => !o)}>
        <Ellipsis />
      </SpIcon>
      {open && (
        <>
          <button
            type="button"
            className="sp-scrim"
            aria-label="Cerrar"
            onClick={() => setOpen(false)}
          />
          <div
            className="sp-menu sp-sleep-menu"
            role="menu"
            style={{ top: "auto", bottom: "calc(100% + 8px)", right: 0 }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={run(
                () =>
                  void startRadio({
                    kind: "song",
                    id: track.videoId,
                    title: track.title,
                    artists: track.artists,
                    thumbnails: track.thumbnails,
                    album: track.album,
                    duration: track.duration,
                  }),
              )}
            >
              <Radio /> Iniciar radio de esta canción
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={run(() => {
                useNpUi.getState().setTab("lyrics");
                useNpUi.getState().setMode("karaoke");
              })}
            >
              <Mic2 /> Modo karaoke
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={run(() => useNpUi.getState().setMode("car"))}
            >
              <Car /> Modo coche
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={run(() => useParty.getState().setOpen(true))}
            >
              <Users /> Escuchar juntos
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => useNpUi.getState().setViz(!viz)}
            >
              <AudioLines /> Visualizador {viz ? "· activado" : ""}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => setAutoMix(!mix)}
            >
              <Wand2 /> Mezcla automática {mix ? "· activada" : ""}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={run(() => void shareTrack(track))}
            >
              <Share2 /> Compartir lo que escucho
            </button>
          </div>
        </>
      )}
    </span>
  );
}
