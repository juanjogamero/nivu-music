import type { ReactNode } from "react";

/** Marco de las pantallas de entrada (acceso al servidor y cuenta). */
export function LoginShell({ children }: { children: ReactNode }) {
  return (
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
        {children}
      </section>
    </main>
  );
}
