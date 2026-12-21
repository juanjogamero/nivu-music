import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/layout/app-shell";
import { LoginForm } from "@/components/LoginForm";
import { useAuth } from "@/hooks/useAuth";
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
        <main className="nivu-login">
          <section className="nivu-login-intro" aria-label="NIVU Music">
            <div className="nivu-wordmark">
              <img src="/nivu-logo.svg" alt="" /> NIVU <span>MUSIC</span>
            </div>
            <div className="nivu-intro-copy">
              <span className="nivu-eyebrow">TU MÚSICA, A TU MANERA</span>
              <h1>
                Todo lo que te mueve,
                <br />
                <em>en un mismo lugar.</em>
              </h1>
              <p>
                Encuentra nueva música, organiza tus listas y vuelve a tus
                favoritos con una experiencia hecha para escuchar.
              </p>
            </div>
            <small>
              Una experiencia basada en el proyecto de código abierto YTubic.
            </small>
          </section>
          <section className="nivu-login-form">
            <div className="nivu-mobile-wordmark">
              <img src="/nivu-logo.svg" alt="" /> NIVU Music
            </div>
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
          </section>
        </main>
      )}
      <Toaster />
    </>
  );
}
