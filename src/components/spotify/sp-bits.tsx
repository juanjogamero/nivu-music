import { Link } from "@tanstack/react-router";
import type { ButtonHTMLAttributes, ComponentProps } from "react";

/** Botón redondo de icono. `on` = estado activado (aleatorio, repetir, me gusta…). */
export function SpIcon({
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
      className={"sp-ic " + className + (on ? " is-on" : "")}
      {...rest}
    >
      {children}
    </button>
  );
}

/** Link sin la clase `active` automática de TanStack (la marcamos nosotros). Conserva los tipos de ruta. */
export const SpLink = ((props: ComponentProps<typeof Link>) => (
  <Link activeProps={{ className: "" }} {...props} />
)) as typeof Link;

/** Marca NIVU: el mismo logotipo de la pantalla de acceso + nombre. */
export function SpBrand({ compact = false }: { compact?: boolean }) {
  return (
    <span className="sp-brand" aria-label="NIVU Music">
      <img src="/nivu-logo.svg" alt="" width="32" height="32" />
      {!compact && (
        <b>
          NIVU<span>Music</span>
        </b>
      )}
    </span>
  );
}

/** Portada vacía con icono (playlists sin canciones, Me gusta…). */
export function SpTile({
  kind,
  children,
}: {
  kind?: "liked" | "plain";
  children?: React.ReactNode;
}) {
  return (
    <span className={"sp-tile" + (kind === "liked" ? " is-liked" : "")}>
      {children}
    </span>
  );
}
