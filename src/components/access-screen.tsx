import { useState, type FormEvent } from "react";
import { Loader2Icon } from "lucide-react";
import { LoginShell } from "@/components/login-shell";
import { Button } from "@/components/ui/button";
import { accessLogin, AccessError } from "@/lib/access";

/** Pide la contraseña del servidor de audio antes de mostrar la aplicación. */
export function AccessScreen() {
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!password) return;
    setLoading(true);
    setError(null);
    try {
      await accessLogin(password);
    } catch (e) {
      setError(e instanceof AccessError ? e.message : "No se pudo entrar.");
      setPassword("");
    } finally {
      setLoading(false);
    }
  };

  return (
    <LoginShell>
      <span className="nivu-eyebrow">ACCESO PRIVADO</span>
      <h2>Introduce tu contraseña</h2>
      <p>
        Este servidor de música es privado. Escribe la contraseña de acceso para
        continuar.
      </p>
      <form className="flex w-full max-w-sm flex-col gap-3" onSubmit={submit}>
        {/* Campo de usuario oculto: permite que el gestor de contraseñas guarde la clave. */}
        <input
          aria-hidden="true"
          autoComplete="username"
          className="sr-only"
          name="username"
          readOnly
          tabIndex={-1}
          type="text"
          value="nivu"
        />
        <label className="flex flex-col gap-1 text-sm">
          Contraseña
          <input
            autoComplete="current-password"
            autoFocus
            className="h-10 rounded-lg border border-w160 bg-w050 px-3 text-t1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            name="password"
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
        </label>
        {error && (
          <p className="nivu-access-error" role="alert">
            {error}
          </p>
        )}
        <Button disabled={loading || !password} type="submit">
          {loading ? <Loader2Icon className="size-4 animate-spin" /> : "Entrar"}
        </Button>
      </form>
    </LoginShell>
  );
}
