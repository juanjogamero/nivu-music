import {
  createRootRouteWithContext,
  Outlet,
  useRouterState,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/layout/app-shell";
import { LoginForm } from "@/components/LoginForm";
import { AccessScreen } from "@/components/access-screen";
import { AuthScreen } from "@/components/auth-screen";
import { useAccount, useLegacyServer } from "@/lib/account";
import { useAccountSync } from "@/lib/account-sync";
import { LoginShell } from "@/components/login-shell";
import { useAuth } from "@/hooks/useAuth";
import { useEffect } from "react";
import { useAccessSession, verifyAccess } from "@/lib/access";
import { ACCESS_REQUIRED } from "@/lib/platform";
import { FirebaseLibraryProvider } from "@/hooks/useLibrary";
import { Toaster } from "@/components/ui/sonner";
import { Loader2Icon } from "lucide-react";
import { firebaseConfigured } from "@/firebase/config";
import { ProfilePicker } from "@/components/profile-picker";
import { MaintenanceScreen } from "@/components/maintenance-screen";
import { startAppConfigPolling, useAppConfig } from "@/lib/app-config";

type RouterContext = {
  queryClient: QueryClient;
};

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
});

function RootLayout() {
  const isAdmin = useRouterState({
    select: (r) => r.location.pathname.replace(/\/+$/, "") === "/admin",
  });
  const { user, loading, continueAsGuest } = useAuth();
  const session = useAccessSession();
  const account = useAccount();
  // Con servidor de audio privado hace falta una cuenta (la sesión de contraseña única ya no basta).
  const legacy = useLegacyServer(ACCESS_REQUIRED && !account);
  const locked = ACCESS_REQUIRED && (!session || (!account && legacy !== true));
  useAccountSync(ACCESS_REQUIRED ? account : null);
  const maintenance = useAppConfig((s) => s.maintenance.on);
  useEffect(() => (ACCESS_REQUIRED ? startAppConfigPolling() : undefined), []);

  // Comprueba que la sesión sigue valiendo al abrir y al volver a la aplicación.
  useEffect(() => {
    if (!ACCESS_REQUIRED) return;
    void verifyAccess();
    const onVisible = () => {
      if (document.visibilityState === "visible") void verifyAccess();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // El panel de administración va aparte: tiene su propia contraseña y no usa la cuenta de música.
  if (isAdmin) {
    return (
      <>
        <Outlet />
        <Toaster />
      </>
    );
  }

  if (ACCESS_REQUIRED && maintenance) {
    return (
      <>
        <MaintenanceScreen />
        <Toaster />
      </>
    );
  }

  if (locked) {
    return (
      <>
        {legacy === true ? <AccessScreen /> : <AuthScreen />}
        <Toaster />
      </>
    );
  }

  return (
    <>
      {loading ? (
        <div className="flex h-screen items-center justify-center">
          <Loader2Icon className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : user ? (
        <FirebaseLibraryProvider>
          <AppShell>
            <Outlet />
          </AppShell>
        </FirebaseLibraryProvider>
      ) : !firebaseConfigured ? (
        // Sin cuentas en la nube: cada persona elige su perfil local.
        <ProfilePicker />
      ) : (
        <LoginShell>
          <span className="nivu-eyebrow">BIENVENIDO</span>
          <h2>Vuelve a tu música</h2>
          <p>Inicia sesión y sigue escuchando donde lo dejaste.</p>
          {firebaseConfigured ? (
            <LoginForm />
          ) : (
            <div className="nivu-setup-notice" role="status">
              Las cuentas en la nube aún no están activadas en esta instalación.
              Puedes usar NIVU Music sin cuenta: tus favoritos y listas se
              guardan en este dispositivo.
            </div>
          )}
          <button
            type="button"
            onClick={continueAsGuest}
            className="nivu-guest-button"
          >
            Continuar sin cuenta
          </button>
        </LoginShell>
      )}
      <Toaster />
    </>
  );
}
