import { LoginShell } from "@/components/login-shell";
import { Button } from "@/components/ui/button";
import { refreshAppConfig, useAppConfig } from "@/lib/app-config";

/** Pantalla que sustituye a la app mientras la administración tiene activado el mantenimiento. */
export function MaintenanceScreen() {
  const message = useAppConfig((s) => s.maintenance.message);
  return (
    <LoginShell>
      <span className="nivu-eyebrow">MANTENIMIENTO</span>
      <h2>Volvemos enseguida</h2>
      <p>
        {message ||
          "Estamos haciendo ajustes en NIVU Music. Vuelve a intentarlo en unos minutos."}
      </p>
      <div className="flex w-full max-w-sm flex-col gap-3">
        <Button onClick={() => void refreshAppConfig()} type="button">
          Reintentar
        </Button>
      </div>
    </LoginShell>
  );
}
