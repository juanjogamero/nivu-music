import { IconCloudUpload, IconLogout, IconUser } from "@tabler/icons-react";
import { useAccount, logoutAccount } from "@/lib/account";
import { syncNow, useSyncStatus } from "@/lib/account-sync";
import { Button } from "@/components/ui/button";
import { Group, SettingRow, TabPane } from "@/components/settings/primitives";
import { ACCESS_REQUIRED } from "@/lib/platform";

const when = (t: number | null) =>
  t
    ? new Date(t).toLocaleTimeString("es-ES", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "todavía no";

/** Cuenta: quién ha entrado y estado de la copia de seguridad. */
export function AccountTab() {
  const account = useAccount();
  const sync = useSyncStatus();
  if (!ACCESS_REQUIRED || !account) {
    return (
      <TabPane>
        <p className="py-4 text-sm text-t6">
          Las cuentas están disponibles en la versión web conectada al servidor
          de NIVU Music.
        </p>
      </TabPane>
    );
  }
  return (
    <TabPane>
      <Group>
        <SettingRow
          icon={IconUser}
          title={account.name}
          description={account.email}
          control={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                logoutAccount();
                location.reload();
              }}
            >
              <IconLogout className="mr-1.5 size-4" /> Cerrar sesión
            </Button>
          }
        />
        <SettingRow
          icon={IconCloudUpload}
          title="Copia de seguridad"
          description={
            sync.state === "error"
              ? `No se pudo sincronizar: ${sync.error}`
              : sync.state === "syncing"
                ? "Sincronizando…"
                : `Tus Me gusta, listas y ajustes están a salvo. Última sincronización: ${when(sync.last)}.`
          }
          control={
            <Button
              variant="outline"
              size="sm"
              disabled={sync.state === "syncing"}
              onClick={() => void syncNow(account)}
            >
              Sincronizar ahora
            </Button>
          }
        />
      </Group>
    </TabPane>
  );
}
