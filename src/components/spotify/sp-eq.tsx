import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import {
  EQ_BANDS,
  EQ_PRESETS,
  EQ_RANGE,
  eqGains,
  usePlaybackSettings,
  type EqPreset,
} from "@/lib/store/playback-settings";
import { useNpUi } from "@/lib/store/np-ui";
import { useEqByTrack } from "@/lib/store/eq-by-track";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";
import { toast } from "sonner";

const PRESETS: { id: EqPreset; label: string }[] = [
  { id: "flat", label: "Plano" },
  { id: "bass", label: "Graves" },
  { id: "vocal", label: "Voces" },
  { id: "treble", label: "Agudos" },
  { id: "late", label: "Noche" },
];

const freqLabel = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));
const dbLabel = (g: number) =>
  `${g > 0 ? "+" : ""}${Number.isInteger(g) ? g : g.toFixed(1)}`;

/** Un deslizador vertical de banda: arrastra, usa las flechas o pulsa dos veces para volver a 0. */
function Band({
  hz,
  gain,
  onChange,
}: {
  hz: number;
  gain: number;
  onChange: (g: number) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const fromY = (y: number) => {
    const r = track.current!.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (y - r.top) / r.height));
    let g = Math.round((EQ_RANGE - t * 2 * EQ_RANGE) * 2) / 2;
    if (Math.abs(g) <= 0.5) g = 0; // imán en el 0
    onChange(g);
  };
  const pct = ((gain + EQ_RANGE) / (2 * EQ_RANGE)) * 100; // 0 = abajo
  const up = gain >= 0;
  return (
    <div className="eq-band">
      <output className={gain !== 0 ? "is-on" : ""}>{dbLabel(gain)}</output>
      <div
        ref={track}
        className="eq-track"
        role="slider"
        tabIndex={0}
        aria-label={`${hz} Hz`}
        aria-orientation="vertical"
        aria-valuemin={-EQ_RANGE}
        aria-valuemax={EQ_RANGE}
        aria-valuenow={gain}
        aria-valuetext={`${dbLabel(gain)} dB`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          fromY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) fromY(e.clientY);
        }}
        onDoubleClick={() => onChange(0)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 3 : 1;
          if (e.key === "ArrowUp" || e.key === "ArrowRight")
            onChange(Math.min(EQ_RANGE, gain + step));
          else if (e.key === "ArrowDown" || e.key === "ArrowLeft")
            onChange(Math.max(-EQ_RANGE, gain - step));
          else if (e.key === "Home" || e.key === "0") onChange(0);
          else return;
          e.preventDefault();
        }}
      >
        <i className="eq-zero" />
        <i
          className={"eq-fill " + (up ? "is-up" : "is-down")}
          style={
            up
              ? { bottom: "50%", height: `${pct - 50}%` }
              : { top: "50%", height: `${50 - pct}%` }
          }
        />
        <b className="eq-thumb" style={{ bottom: `${pct}%` }} />
      </div>
      <span>{freqLabel(hz)}</span>
    </div>
  );
}

/** Curva de respuesta: une las 9 bandas con una línea suave. */
function Curve({ gains }: { gains: number[] }) {
  const W = 900;
  const H = 70;
  const pts = gains.map((g, i) => [
    ((i + 0.5) / gains.length) * W,
    H / 2 - (g / EQ_RANGE) * (H / 2 - 6),
  ]);
  let d = `M0 ${pts[0][1]} L${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const mx = (x0 + x1) / 2;
    d += ` C${mx} ${y0} ${mx} ${y1} ${x1} ${y1}`;
  }
  const last = pts[pts.length - 1];
  d += ` L${W} ${last[1]}`;
  return (
    <svg
      className="eq-curve"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="eq-curve-zero" />
      <path d={`${d} L${W} ${H / 2} L0 ${H / 2} Z`} className="eq-curve-fill" />
      <path d={d} className="eq-curve-line" />
    </svg>
  );
}

/** Ecualizador de 9 bandas con deslizadores verticales. */
export function SpEqDialog() {
  const open = useNpUi((s) => s.eqOpen);
  const setOpen = useNpUi((s) => s.setEqOpen);
  const enabled = usePlaybackSettings((s) => s.eqEnabled);
  const preset = usePlaybackSettings((s) => s.eqPreset);
  const custom = usePlaybackSettings((s) => s.eqCustomGains);
  const norm = usePlaybackSettings((s) => s.normalizeVolume);
  const st = usePlaybackSettings.getState();
  const track = usePlaybackStore(currentTrack);
  const savedForTrack = useEqByTrack((s) =>
    track ? s.byId[track.videoId] : undefined,
  );
  const eqStore = useEqByTrack.getState();
  const gains = eqGains({ eqPreset: preset, eqCustomGains: custom });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open) return null;
  return (
    <div
      className="eq-root"
      role="dialog"
      aria-modal="true"
      aria-label="Ecualizador"
    >
      <button
        type="button"
        className="eq-scrim"
        aria-label="Cerrar"
        onClick={() => setOpen(false)}
      />
      <div className="eq-sheet">
        <span className="eq-grip" aria-hidden="true" />
        <header>
          <h2>Ecualizador</h2>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Activar ecualizador"
            className={"eq-switch" + (enabled ? " is-on" : "")}
            onClick={() => st.setEqEnabled(!enabled)}
          >
            <i />
          </button>
          <button
            type="button"
            className="eq-x"
            aria-label="Cerrar"
            onClick={() => setOpen(false)}
          >
            <X />
          </button>
        </header>

        <div className="eq-presets">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={enabled && preset === p.id ? "is-on" : ""}
              onClick={() => {
                st.setEqPreset(p.id);
                st.setEqEnabled(true);
              }}
            >
              {p.label}
            </button>
          ))}
          {preset === "custom" && (
            <button type="button" className={enabled ? "is-on" : ""}>
              Personalizado
            </button>
          )}
        </div>

        <div className="eq-quick">
          <button
            type="button"
            onClick={() => {
              st.setEqPreset("bass");
              st.setEqEnabled(true);
            }}
          >
            Mejorar graves
          </button>
          {track && (
            <button
              type="button"
              className={savedForTrack ? "is-on" : ""}
              onClick={() => {
                if (savedForTrack) {
                  eqStore.forget(track.videoId);
                  toast.message("Esta canción vuelve al ecualizador general");
                } else {
                  eqStore.save(track.videoId, [...gains]);
                  toast.success("Ecualizador guardado para esta canción");
                }
              }}
            >
              {savedForTrack
                ? "Olvidar ajuste de esta canción"
                : "Guardar para esta canción"}
            </button>
          )}
        </div>

        <div className={"eq-board" + (enabled ? "" : " is-off")}>
          <Curve gains={gains} />
          <div className="eq-bands">
            <div className="eq-scale" aria-hidden="true">
              <span>+{EQ_RANGE}</span>
              <span>0</span>
              <span>−{EQ_RANGE}</span>
            </div>
            {EQ_BANDS.map((hz, i) => (
              <Band
                key={hz}
                hz={hz}
                gain={gains[i]}
                onChange={(g) => {
                  st.setBandGain(i, g);
                  if (!usePlaybackSettings.getState().eqEnabled)
                    st.setEqEnabled(true);
                }}
              />
            ))}
          </div>
        </div>

        <footer>
          <label>
            <input
              type="checkbox"
              checked={norm}
              onChange={(e) => st.setNormalizeVolume(e.target.checked)}
            />
            Volumen parejo entre canciones
          </label>
          <button
            type="button"
            onClick={() => {
              st.setEqPreset("flat");
              usePlaybackSettings.setState({
                eqCustomGains: [...EQ_PRESETS.flat],
              });
            }}
          >
            Restablecer
          </button>
        </footer>
      </div>
    </div>
  );
}
