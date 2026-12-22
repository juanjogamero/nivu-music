import { useEffect, useState } from "react";
import { Moon } from "lucide-react";
import { SpIcon } from "@/components/spotify/sp-bits";
import { useSleepTimer } from "@/lib/store/sleep-timer";

const OPTIONS = [5, 15, 30, 45, 60];

/** Temporizador para dormir: menú con duraciones y «al terminar la canción». */
export function SpSleep({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const endsAt = useSleepTimer((s) => s.endsAt);
  const endOfTrack = useSleepTimer((s) => s.endOfTrackFor);
  const { setMinutes, setEndOfTrack, cancel } = useSleepTimer.getState();
  const active = endsAt !== null || endOfTrack !== null;
  const [, tick] = useState(0);
  useEffect(() => {
    if (endsAt === null) return;
    const id = window.setInterval(() => tick((n) => n + 1), 15_000);
    return () => window.clearInterval(id);
  }, [endsAt]);
  const left = endsAt
    ? Math.max(1, Math.ceil((endsAt - Date.now()) / 60_000))
    : 0;
  const label = endsAt
    ? `Temporizador: quedan ${left} min`
    : endOfTrack
      ? "Temporizador: al terminar la canción"
      : "Temporizador para dormir";

  return (
    <span
      className={"sp-sleep " + className}
      style={{ position: "relative", display: "inline-flex" }}
    >
      <SpIcon
        title={label}
        on={active}
        className="has-dot"
        onClick={() => setOpen((o) => !o)}
      >
        <Moon />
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
            <div className="sp-menu-head">
              <div>
                <b>Temporizador</b>
                <small>
                  {active
                    ? label.replace("Temporizador: ", "")
                    : "La música baja de volumen y se pausa sola"}
                </small>
              </div>
            </div>
            {OPTIONS.map((m) => (
              <button
                key={m}
                type="button"
                role="menuitem"
                onClick={() => {
                  setMinutes(m);
                  setOpen(false);
                }}
              >
                {m} minutos
              </button>
            ))}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setEndOfTrack();
                setOpen(false);
              }}
            >
              Al terminar la canción
            </button>
            {active && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  cancel();
                  setOpen(false);
                }}
              >
                Desactivar
              </button>
            )}
          </div>
        </>
      )}
    </span>
  );
}
