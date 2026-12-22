import { useState } from "react";
import { SlidersVertical } from "lucide-react";
import { SpIcon } from "@/components/spotify/sp-bits";
import { isAutoMix, setAutoMix } from "@/lib/auto-mix";
import { useNpUi } from "@/lib/store/np-ui";
import { LISTEN_MODES, useListenMode } from "@/lib/store/listen-mode";
import {
  usePlaybackSettings,
  type EqPreset,
} from "@/lib/store/playback-settings";

const EQ_OPTIONS: { id: EqPreset; label: string }[] = [
  { id: "flat", label: "Plano" },
  { id: "bass", label: "Graves" },
  { id: "vocal", label: "Voces" },
  { id: "treble", label: "Agudos" },
  { id: "late", label: "Noche" },
];

/** Panel rápido de sonido: modos de escucha, fundido entre canciones, volumen parejo y ecualizador. */
export function SpAudio({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const mode = useListenMode((s) => s.mode);
  const apply = useListenMode((s) => s.apply);
  const cf = usePlaybackSettings((s) => s.crossfadeSec);
  const norm = usePlaybackSettings((s) => s.normalizeVolume);
  const eqOn = usePlaybackSettings((s) => s.eqEnabled);
  const eqPreset = usePlaybackSettings((s) => s.eqPreset);
  const set = usePlaybackSettings.getState();
  const active = mode !== null || cf > 0 || norm || eqOn;

  return (
    <span
      className={"sp-sleep " + className}
      style={{ position: "relative", display: "inline-flex" }}
    >
      <SpIcon
        title="Sonido y modos de escucha"
        on={active}
        className="has-dot"
        onClick={() => setOpen((o) => !o)}
      >
        <SlidersVertical />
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
            className="sp-menu sp-audio-menu"
            role="dialog"
            aria-label="Sonido"
            style={{ top: "auto", bottom: "calc(100% + 8px)", right: 0 }}
          >
            <div className="sp-audio-block">
              <b>Modo de escucha</b>
              <div className="sp-audio-chips">
                <button
                  type="button"
                  className={mode === null ? "is-on" : ""}
                  onClick={() => apply(null)}
                >
                  Normal
                </button>
                {LISTEN_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={mode === m.id ? "is-on" : ""}
                    onClick={() => apply(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <small>
                {LISTEN_MODES.find((m) => m.id === mode)?.hint ??
                  "Ajustes tal como los tienes"}
              </small>
            </div>

            <div className="sp-audio-block">
              <label className="sp-audio-row">
                <b>Mezcla automática (DJ)</b>
                <input
                  type="checkbox"
                  checked={isAutoMix({ crossfadeSec: cf })}
                  onChange={(e) => setAutoMix(e.target.checked)}
                />
              </label>
              <small>Fundido largo entre canciones y volumen parejo.</small>
              <label className="sp-audio-row">
                <b>Fundido entre canciones</b>
                <span>{cf === 0 ? "No" : `${cf} s`}</span>
              </label>
              <input
                type="range"
                min={0}
                max={12}
                step={1}
                value={cf}
                aria-label="Fundido entre canciones"
                onChange={(e) => set.setCrossfadeSec(Number(e.target.value))}
              />
            </div>

            <div className="sp-audio-block">
              <label className="sp-audio-row">
                <b>Volumen parejo</b>
                <input
                  type="checkbox"
                  checked={norm}
                  onChange={(e) => set.setNormalizeVolume(e.target.checked)}
                />
              </label>
              <label className="sp-audio-row">
                <b>Ecualizador</b>
                <input
                  type="checkbox"
                  checked={eqOn}
                  onChange={(e) => set.setEqEnabled(e.target.checked)}
                />
              </label>
              <button
                type="button"
                className="sp-audio-adv"
                onClick={() => {
                  set.setEqPreset("bass");
                  set.setEqEnabled(true);
                }}
              >
                Mejorar graves
              </button>
              <div className={"sp-audio-chips" + (eqOn ? "" : " is-off")}>
                {EQ_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={eqOn && eqPreset === o.id ? "is-on" : ""}
                    onClick={() => {
                      set.setEqPreset(o.id);
                      set.setEqEnabled(true);
                    }}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="sp-audio-adv"
                onClick={() => {
                  setOpen(false);
                  useNpUi.getState().setEqOpen(true);
                }}
              >
                Ecualizador de 9 bandas…
              </button>
            </div>
          </div>
        </>
      )}
    </span>
  );
}
