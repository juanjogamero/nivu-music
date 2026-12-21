import { useQueryClient } from "@tanstack/react-query";
import { PROFILES, selectProfile } from "@/lib/guest";
import { LoginShell } from "@/components/login-shell";

/** «¿Quién escucha?»: cada perfil tiene su biblioteca, historial y recomendaciones. */
export function ProfilePicker() {
  const queryClient = useQueryClient();
  return (
    <LoginShell>
      <span className="nivu-eyebrow">PERFILES</span>
      <h2>¿Quién escucha?</h2>
      <p>
        Cada perfil guarda sus favoritos, listas e historial por separado, y
        recibe sus propias recomendaciones.
      </p>
      <div className="nivu-profiles" role="list">
        {PROFILES.map((name) => (
          <button
            key={name}
            type="button"
            role="listitem"
            className="nivu-profile"
            onClick={() => {
              queryClient.clear();
              selectProfile(name);
            }}
          >
            <span aria-hidden>{name.slice(0, 1).toUpperCase()}</span>
            {name}
          </button>
        ))}
      </div>
    </LoginShell>
  );
}
