import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@/lib/platform";
// Filled Tabler glyphs: the settings rows read as solid marks on their
// tinted tiles, not as line art.
import {
  IconBellFilled,
  IconBoltFilled,
  IconSquareXFilled,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { Group, SettingRow, TabPane } from "@/components/settings/primitives";
import { IS_MAC } from "@/lib/platform";
import { useSettingsStore } from "@/lib/store/settings";

export function GeneralTab() {
  return (
    <TabPane>
      <BehaviorGroup />
    </TabPane>
  );
}

/* ------------------------------------------------------------------ */
/* Behavior                                                            */
/* ------------------------------------------------------------------ */

function BehaviorGroup() {
  const closeAction = useSettingsStore((s) => s.closeAction);
  const setCloseAction = useSettingsStore((s) => s.setCloseAction);
  const playbackNotifications = useSettingsStore(
    (s) => s.playbackNotifications,
  );
  const setPlaybackNotifications = useSettingsStore(
    (s) => s.setPlaybackNotifications,
  );
  const qc = useQueryClient();
  const autostart = useQuery({
    queryKey: ["autostart"],
    queryFn: () => invoke<boolean>("autostart_is_enabled"),
    staleTime: 60_000,
    retry: false,
  });

  const toggleAutostart = async (enabled: boolean) => {
    try {
      await invoke("autostart_set", { enabled });
    } catch (e) {
      toast.error(String(e));
    }
    // Re-read the OS registration either way — it's the source of
    // truth, and the failed path needs the switch snapped back.
    await qc.invalidateQueries({ queryKey: ["autostart"] });
  };

  return (
    <Group>
      <SettingRow
        icon={IconBoltFilled}
        title="Iniciar con el sistema"
        description="Inicia NIVU Music automáticamente al iniciar sesión."
        control={
          <Switch
            checked={!!autostart.data}
            onCheckedChange={(v) => void toggleAutostart(v)}
            disabled={autostart.isLoading}
            aria-label="Iniciar con el sistema"
          />
        }
      />
      <SettingRow
        icon={IconBellFilled}
        title="Notificaciones de reproducción"
        description="Muestra una notificación del sistema cuando cambia la canción en segundo plano."
        control={
          <Switch
            checked={playbackNotifications}
            onCheckedChange={setPlaybackNotifications}
            aria-label="Notificaciones de reproducción"
          />
        }
      />
      <SettingRow
        icon={IconSquareXFilled}
        title={IS_MAC ? "Cerrar en la barra de menús" : "Cerrar en la bandeja"}
        description={
          IS_MAC
            ? "Oculta NIVU Music en la barra de menús al cerrar la ventana, en lugar de salir."
            : "Oculta NIVU Music en la bandeja al pulsar ✕, en lugar de salir."
        }
        control={
          <Switch
            checked={closeAction === "tray"}
            onCheckedChange={(v) => setCloseAction(v ? "tray" : "quit")}
            aria-label={IS_MAC ? "Cerrar en la barra de menús" : "Cerrar en la bandeja"}
          />
        }
      />
    </Group>
  );
}
