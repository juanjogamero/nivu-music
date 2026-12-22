import { useEffect } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CircleCheck, CircleX, TriangleAlert } from "lucide-react";
import {
  useServerStatus,
  refreshServerStatus,
} from "@/lib/store/server-status";
import { useOffline } from "@/lib/offline-store";

export const Route = createFileRoute("/status")({
  component: StatusPage,
});

const EXIT: Record<string, string> = {
  movil: "Tu móvil (salida doméstica)",
  warp: "Cloudflare WARP",
  directo: "Directa desde el servidor",
};

function StatusPage() {
  const s = useServerStatus();
  const offline = useOffline((o) => Object.keys(o.items).length);
  useEffect(() => {
    void refreshServerStatus();
  }, []);
  const view =
    s.state === "ok"
      ? {
          icon: <CircleCheck />,
          cls: "is-ok",
          title: "Todo funciona",
          text: "El servidor de audio responde y YouTube no está bloqueando.",
        }
      : s.state === "blocked"
        ? {
            icon: <TriangleAlert />,
            cls: "is-warn",
            title: "YouTube está bloqueando canciones nuevas",
            text: `Las que ya has escuchado o descargado suenan igual. Reintento automático${s.retryIn ? ` en unos ${s.retryIn} s` : ""}. Si pasa a menudo, conecta el móvil como salida (guía MOVIL-CASA).`,
          }
        : s.state === "down"
          ? {
              icon: <CircleX />,
              cls: "is-bad",
              title: "Sin conexión con el servidor",
              text: "No responde. Comprueba tu internet; el servidor puede estar reiniciándose.",
            }
          : {
              icon: <TriangleAlert />,
              cls: "",
              title: "Comprobando…",
              text: "Consultando el servidor de audio.",
            };
  return (
    <div className="sp-stats px-6 pb-8 pt-3">
      <h1 className="text-3xl font-bold tracking-tight">Estado del servidor</h1>
      <div className={"sp-status-card " + view.cls}>
        {view.icon}
        <div>
          <b>{view.title}</b>
          <p>{view.text}</p>
        </div>
      </div>
      <dl className="sp-status-list">
        <div>
          <dt>Salida a YouTube</dt>
          <dd>
            {s.exit ? EXIT[s.exit] : "No disponible (servidor sin actualizar)"}
          </dd>
        </div>
        <div>
          <dt>Canciones en este dispositivo</dt>
          <dd>
            {offline} · <Link to="/downloads">Ver descargas</Link>
          </dd>
        </div>
        <div>
          <dt>Última comprobación</dt>
          <dd>
            {s.checkedAt
              ? new Date(s.checkedAt).toLocaleTimeString("es-ES")
              : "—"}
          </dd>
        </div>
      </dl>
      <button
        type="button"
        className="sp-chip is-on"
        onClick={() => void refreshServerStatus()}
      >
        Comprobar ahora
      </button>
    </div>
  );
}
