import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/layout/app-shell";
import { LoginForm } from "@/components/LoginForm";
import { AccessScreen } from "@/components/access-screen";
import { LoginShell } from "@/components/login-shell";
import { useAuth } from "@/hooks/useAuth";
import { useEffect } from "react";
import { useAccessSession, verifyAccess } from "@/lib/access";
import { ACCESS_REQUIRED } from "@/lib/platform";
import { FirebaseLibraryProvider } from "@/hooks/useLibrary";
import { Toaster } from "@/components/ui/sonner";
import { Loader2Icon } from "lucide-react";
import { firebaseConfigured } from "@/firebase/config";

type RouterContext = {
  queryClient: QueryClient;
};

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
});

function RootLayout() {
  const { user, loading, continueAsGuest } = useAuth();
  const session = useAccessSession();
  const locked = ACCESS_REQUIRED && !session;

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

  // Con acceso por contraseña y sin cuentas en la nube, la contraseña ya es la
  // cuenta: se entra directamente como invitado local.
  useEffect(() => {
    if (ACCESS_REQUIRED && session && !firebaseConfigured && !loading && !user) {
      continueAsGuest();
    }
  }, [session, loading, user, continueAsGuest]);

  if (locked) {
    return (
      <>
        <AccessScreen />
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
      ) : (
        <LoginShell>
          <span className="nivu-eyebrow">BIENVENIDO</span>
          <h2>Vuelve a tu música</h2>
          <p>Inicia sesión y sigue escuchando donde lo dejaste.</p>
          {firebaseConfigured ? (
            <LoginForm />
          ) : (
            <div className="nivu-setup-notice" role="status">
              Las cuentas en la nube aún no están activadas en esta
              instalación. Puedes usar NIVU Music sin cuenta: tus favoritos y
              listas se guardan en este dispositivo.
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
