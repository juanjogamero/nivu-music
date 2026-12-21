import type { ButtonHTMLAttributes } from "react";

/** Botón de icono de WAVE (clase `.icon`). */
export function WIcon({
  title,
  on,
  children,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { title: string; on?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={title}
      title={title}
      className={"icon " + className + (on ? " active" : "")}
      {...rest}
    >
      {children}
    </button>
  );
}

/** Logotipo de WAVE (la onda), con el nombre de NIVU. */
export function WBrand() {
  return (
    <span className="brand">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <path
          d="M10 48l14 23 19-46-8 49 25-54-10 54 26-49-9 42 23-28"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="7.5"
        />
      </svg>
      NIVU<span>Music</span>
    </span>
  );
}

import { Link } from "@tanstack/react-router";
import type { ComponentProps } from "react";

/** Link sin la clase `active` automática (en WAVE `.active` significa «activado»). */
export function WLink(props: ComponentProps<typeof Link>) {
  return <Link activeProps={{ className: "" }} {...props} />;
}
