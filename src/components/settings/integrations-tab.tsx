import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { invoke, isTauri } from "@/lib/platform";

type UnlistenFn = () => void;
import { toast } from "sonner";
import { IconLoader2, IconRefresh } from "@tabler/icons-react";
import { IconPlugConnectedXFilled } from "@/components/shared/filled-icons";

import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Group, SettingRow, TabPane } from "@/components/settings/primitives";
import { useSettingsStore } from "@/lib/store/settings";
import { DiscordIcon, LastfmIcon } from "@/components/shared/brand-icons";
import { syncLibraryNow } from "@/lib/use-library-sync";
import { useLibrary } from "@/hooks/useLibrary";
import type { SyncProgress } from "@/lib/library-local";

/** Return shape of the `lastfm_begin_auth` command (camelCased by serde). */
type BeginAuth = { token: string; authUrl: string };
/** Return shape of `lastfm_poll_session`: the connected account, or null while
 *  the token is still awaiting the user's approval. */
type LastfmSession = { name: string; key: string };

// The desktop auth flow can't catch a browser callback, so after opening the
// approval page we poll auth.getSession every POLL_INTERVAL_MS until the user
// clicks Allow, giving up after POLL_TIMEOUT_MS.
const POLL_INTERVAL_MS = 3000;
const POLL_TIMEOUT_MS = 120000;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Last.fm block: connect an account, then scrobble every played track.
 * Connect opens Last.fm's approval page and then auto-detects approval by
 * polling, so there's no manual confirmation step. Signing, scrobble
 * submission, and the offline retry queue live in `src-tauri/src/lastfm.rs`;
 * the play-time timing lives in `lib/lastfm-scrobbler.ts`.
 */
function LastfmSection() {
  const enabled = useSettingsStore((s) => s.lastfmEnabled);
  const setEnabled = useSettingsStore((s) => s.setLastfmEnabled);
  const username = useSettingsStore((s) => s.lastfmUsername);
  const sessionKey = useSettingsStore((s) => s.lastfmSessionKey);
  const setSession = useSettingsStore((s) => s.setLastfmSession);
  const clearSession = useSettingsStore((s) => s.clearLastfmSession);
  const loveSync = useSettingsStore((s) => s.lastfmLoveSync);
  const setLoveSync = useSettingsStore((s) => s.setLastfmLoveSync);
  const avatar = useSettingsStore((s) => s.lastfmAvatar);
  const setAvatar = useSettingsStore((s) => s.setLastfmAvatar);
  const connected = !!sessionKey;

  // null while we ask Rust whether API credentials are baked into this build.
  const [configured, setConfigured] = useState<boolean | null>(null);
  // "awaiting" while the browser approval page is open and we poll for the
  // user clicking Allow. There's no manual confirmation step.
  const [phase, setPhase] = useState<"idle" | "awaiting">("idle");
  // Bumped to invalidate an in-flight poll loop (cancel, unmount, or restart).
  const pollIdRef = useRef(0);

  useEffect(() => {
    void invoke<boolean>("lastfm_is_configured")
      .then(setConfigured)
      .catch(() => setConfigured(false));
  }, []);

  // Stop polling if the tab unmounts (e.g. the Settings dialog closes). The
  // exhaustive-deps rule assumes a ref holds a DOM node that goes stale; here
  // pollIdRef is a plain counter and reading its latest value at cleanup is the
  // whole point: invalidate whichever poll loop is live at that moment.
  useEffect(() => {
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      pollIdRef.current++;
    };
  }, []);

  // Fetch the Last.fm profile avatar (cosmetic, for the account card).
  const fetchProfile = useCallback(
    async (user: string) => {
      try {
        const info = await invoke<{ image: string }>("lastfm_user_info", {
          user,
        });
        setAvatar(info.image || null);
      } catch {
        /* avatar is cosmetic; ignore failures */
      }
    },
    [setAvatar],
  );

  // Backfill the avatar when already connected (persisted from a previous run,
  // or connected before this feature existed) but none is cached yet.
  useEffect(() => {
    if (configured === true && connected && username && !avatar) {
      void fetchProfile(username);
    }
  }, [configured, connected, username, avatar, fetchProfile]);

  // Poll auth.getSession until the user approves the token in the browser.
  // lastfm_poll_session returns null while pending, the account once approved,
  // and rejects on a real failure (expired token, network).
  const pollForApproval = async (token: string) => {
    const myId = ++pollIdRef.current;
    const deadline = Date.now() + POLL_TIMEOUT_MS;
    while (pollIdRef.current === myId) {
      await sleep(POLL_INTERVAL_MS);
      if (pollIdRef.current !== myId) return; // cancelled or superseded
      let session: LastfmSession | null;
      try {
        session = await invoke<LastfmSession | null>("lastfm_poll_session", {
          token,
        });
      } catch (e) {
        if (pollIdRef.current === myId) {
          setPhase("idle");
          toast.error(`No se pudo iniciar sesión en Last.fm: ${String(e)}`);
        }
        return;
      }
      if (pollIdRef.current !== myId) return;
      if (session) {
        setSession(session.name, session.key);
        void fetchProfile(session.name);
        setPhase("idle");
        toast.success(`Conectado a Last.fm como ${session.name}`);
        return;
      }
      if (Date.now() >= deadline) {
        setPhase("idle");
        toast.error(
          "Se agotó el tiempo de espera de la autorización. Pulsa «Conectar» para intentarlo de nuevo.",
        );
        return;
      }
    }
  };

  const beginConnect = async () => {
    try {
      const { token, authUrl } = await invoke<BeginAuth>("lastfm_begin_auth");
      if (isTauri()) {
        const { openUrl } = await import("@tauri-apps/plugin-opener");
        await openUrl(authUrl);
      } else {
        window.open(authUrl, "_blank", "noopener,noreferrer");
      }
      setPhase("awaiting");
      void pollForApproval(token);
    } catch (e) {
      toast.error(`No se pudo iniciar el acceso a Last.fm: ${String(e)}`);
    }
  };

  const cancelConnect = () => {
    pollIdRef.current++; // invalidate the running poll loop
    setPhase("idle");
  };

  const disconnect = () => {
    pollIdRef.current++;
    clearSession();
    setPhase("idle");
    toast.success("Se ha desconectado Last.fm");
  };

  const description = (() => {
    if (configured === false)
      return "Esta versión no incluye las credenciales de la API de Last.fm.";
    if (phase === "awaiting") return "Esperando la autorización en el navegador…";
    // The connected account identity lives in the account card below, so this
    // stays a description of the feature itself in every state.
    return "Envía a tu perfil de Last.fm las canciones que reproduzcas.";
  })();

  let control: ReactNode = null;
  if (configured === true) {
    if (connected) {
      control = (
        <Switch
          checked={enabled}
          onCheckedChange={setEnabled}
          aria-label="Registro de reproducciones de Last.fm"
        />
      );
    } else if (phase === "awaiting") {
      control = (
        <div className="flex items-center gap-2">
          <IconLoader2 className="size-4 animate-spin text-t6" />
          <Button variant="ghost" size="sm" onClick={cancelConnect}>
            Cancelar
          </Button>
        </div>
      );
    } else {
      control = (
        <Button variant="outline" size="sm" onClick={() => void beginConnect()}>
          Conectar
        </Button>
      );
    }
  }

  return (
    <div className="flex flex-col">
      <SettingRow
        icon={LastfmIcon}
        title="Registro de reproducciones de Last.fm"
        description={description}
        control={control}
      />
      {configured === true && connected ? (
        <div className="flex flex-col gap-4 pb-4 pl-12">
          {/* Connected-account card: avatar, username, profile link, and the
              Disconnect action, matching the surface-panel language. The
              parent's pl-12 lines the whole block up with the row titles
              above (past the icon-chip column). */}
          <div className="flex items-center gap-3 rounded-xl border border-w075 bg-w028 px-3 py-2.5">
            {avatar ? (
              <img
                src={avatar}
                alt=""
                className="size-10 shrink-0 rounded-full object-cover"
              />
            ) : (
              <div className="grid size-10 shrink-0 place-items-center rounded-full border border-w070 bg-w050">
                <LastfmIcon className="size-5 text-t5" />
              </div>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-semibold leading-tight text-t2">
                {username ?? "Last.fm"}
              </span>
              {username ? (
                <span className="truncate text-xs text-t7">
                  last.fm/user/{username}
                </span>
              ) : null}
            </div>
            <Button variant="outline" size="sm" onClick={disconnect}>
              <IconPlugConnectedXFilled className="size-3.5" />
              Desconectar
            </Button>
          </div>
          {/* Sync liked songs: a sub-setting of the connection (no icon chip
              of its own); inherits the parent's pl-12. */}
          <div className="flex items-center gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
              <span className="text-sm font-semibold leading-none text-t2">
                Sincronizar canciones favoritas
              </span>
              <span className="text-[12.5px] leading-snug text-t7">
                Marca también como favoritas en Last.fm las canciones que te gusten en YouTube Music.
              </span>
            </div>
            <Switch
              checked={loveSync}
              onCheckedChange={setLoveSync}
              aria-label="Sincronizar canciones favoritas con Last.fm"
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function LibrarySyncSection() {
  const [progress, setProgress] = useState<SyncProgress>({
    total: 0,
    processed: 0,
    status: "idle",
  });
  const [manualSyncing, setManualSyncing] = useState(false);
  const { error: libraryError } = useLibrary();

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    let unlisten: UnlistenFn | undefined;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen<SyncProgress>("sync_progress", (event) => {
        setProgress(event.payload);
      }).then((stopListening) => {
        if (cancelled) stopListening();
        else unlisten = stopListening;
      }),
    );
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const syncNow = async () => {
    setManualSyncing(true);
    try {
      await syncLibraryNow();
    } catch (error) {
      const message = String(error);
      setProgress({
        total: 0,
        processed: 0,
        status: "error",
        message,
      });
      toast.error(`No se pudo sincronizar la biblioteca: ${message}`);
    } finally {
      setManualSyncing(false);
    }
  };

  const statusText = (() => {
    if (progress.status === "syncing") {
      return progress.total > 0
        ? `Sincronizando ${progress.processed} de ${progress.total} cambios…`
        : "Preparando la sincronización…";
    }
    if (progress.status === "synced") {
      return `Sincronización completada (${progress.processed} cambios).`;
    }
    if (progress.status === "offline") return "Sin conexión. Se sincronizará al volver a conectarte.";
    if (progress.status === "error") return progress.message || "Error al sincronizar.";
    return "Sincronización automática al iniciar sesión y cada 24 horas.";
  })();
  const progressPercent =
    progress.total > 0
      ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
      : 0;

  return (
    <Group>
      <SettingRow
        icon={IconRefresh}
        title="Biblioteca NIVU Music"
        description="Guarda los cambios en este dispositivo y sincroniza la biblioteca con Firebase."
        control={
          <Button
            variant="outline"
            size="sm"
            disabled={manualSyncing || progress.status === "syncing"}
            onClick={() => void syncNow()}
          >
            {manualSyncing || progress.status === "syncing" ? (
              <IconLoader2 className="size-4 animate-spin" />
            ) : null}
            Sincronizar ahora
          </Button>
        }
      />
      <div className="flex flex-col gap-2 pb-4 pl-12" aria-live="polite">
        <span
          className={`text-xs ${
            progress.status === "error" || libraryError
              ? "text-red-400"
              : "text-t7"
          }`}
        >
          {libraryError
            ? `Aviso de carga: ${libraryError.message}`
            : statusText}
        </span>
        {progress.status === "syncing" && progress.total > 0 ? (
          <div
            className="h-1.5 overflow-hidden rounded-full bg-w075"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.processed}
            aria-label="Progreso de sincronización de biblioteca"
          >
            <div
              className="h-full rounded-full bg-accent transition-[width]"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        ) : null}
      </div>
    </Group>
  );
}

/**
 * Integrations tab: third-party services YTubic can broadcast to.
 * Discord Rich Presence and Last.fm scrobbling both react to the same
 * now-playing state, mirrored out over their own backends.
 */
export function IntegrationsTab() {
  const discordRichPresence = useSettingsStore((s) => s.discordRichPresence);

  return (
    <TabPane>
      <Group>
        <SettingRow
          icon={DiscordIcon}
          title="Actividad de Discord"
          description="Muestra en tu perfil de Discord la canción que estás reproduciendo."
          control={
            <Switch
              checked={discordRichPresence}
              disabled
              aria-label="Actividad de Discord"
            />
          }
        />
      </Group>
      <LastfmSection />
      <LibrarySyncSection />
    </TabPane>
  );
}
