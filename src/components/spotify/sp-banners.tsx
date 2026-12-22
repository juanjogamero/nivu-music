import { useEffect, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import {
  useServerStatus,
  startServerStatusPolling,
} from "@/lib/store/server-status";
import {
  startUpdateCheck,
  useUpdateAvailable,
  applyUpdate,
} from "@/lib/update-check";

/** Avisos superiores: servidor bloqueado/caído y versión nueva disponible. */
export function SpBanners() {
  const router = useRouter();
  const state = useServerStatus((s) => s.state);
  const retryIn = useServerStatus((s) => s.retryIn);
  const checkedAt = useServerStatus((s) => s.checkedAt);
  const update = useUpdateAvailable((s) => s.available);
  const [hidden, setHidden] = useState<string | null>(null);
  useEffect(() => startServerStatusPolling(), []);
  useEffect(() => startUpdateCheck(), []);

  const left = Math.max(
    0,
    retryIn - Math.round((Date.now() - checkedAt) / 1000),
  );
  const server =
    state === "blocked"
      ? `YouTube bloquea ahora las canciones nuevas${left ? ` (reintento en ${left} s)` : ""}. Las descargadas y ya escuchadas suenan.`
      : state === "down"
        ? "No hay conexión con el servidor de audio. Las canciones descargadas siguen sonando."
        : null;

  return (
    <div className="sp-banners" role="status">
      {update && (
        <div className="sp-banner is-update">
          <span>Hay una versión nueva de NIVU Music.</span>
          <button type="button" onClick={applyUpdate}>
            Actualizar
          </button>
        </div>
      )}
      {server && hidden !== state && (
        <div className="sp-banner is-warn">
          <span>{server}</span>
          <button
            type="button"
            onClick={() => void router.navigate({ to: "/status" })}
          >
            Ver estado
          </button>
          <button
            type="button"
            aria-label="Ocultar aviso"
            onClick={() => setHidden(state)}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
