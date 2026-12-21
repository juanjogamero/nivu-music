import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";

export function LoginForm() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === "register" && password.length < 6) {
      setError("La contraseña debe tener al menos 6 caracteres.");
      return;
    }
    if (mode === "register" && password !== confirmation) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (mode === "register") {
        await register(name, email, password);
        toast.success(
          "Cuenta creada. Te hemos enviado un correo para verificar tu dirección.",
        );
      } else {
        await login(email, password);
      }
    } catch (authError) {
      const code =
        typeof authError === "object" &&
        authError !== null &&
        "code" in authError &&
        typeof authError.code === "string"
          ? authError.code
          : "";
      const message = getAuthErrorMessage(code);
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className="flex w-full max-w-sm flex-col gap-3" onSubmit={submit}>
      {mode === "register" && (
        <label className="flex flex-col gap-1 text-sm">
          Nombre
          <input
            autoComplete="name"
            className="h-10 rounded-lg border border-w160 bg-w050 px-3 text-t1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onChange={(event) => setName(event.target.value)}
            required
            value={name}
          />
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm">
        Correo electrónico
        <input
          autoComplete="email"
          className="h-10 rounded-lg border border-w160 bg-w050 px-3 text-t1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onChange={(event) => setEmail(event.target.value)}
          required
          type="email"
          value={email}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Contraseña
        <input
          autoComplete={mode === "register" ? "new-password" : "current-password"}
          className="h-10 rounded-lg border border-w160 bg-w050 px-3 text-t1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onChange={(event) => setPassword(event.target.value)}
          minLength={mode === "register" ? 6 : undefined}
          required
          type="password"
          value={password}
        />
      </label>
      {mode === "register" && (
        <label className="flex flex-col gap-1 text-sm">
          Confirmar contraseña
          <input
            autoComplete="new-password"
            className="h-10 rounded-lg border border-w160 bg-w050 px-3 text-t1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onChange={(event) => setConfirmation(event.target.value)}
            minLength={6}
            required
            type="password"
            value={confirmation}
          />
        </label>
      )}
      {error && (
        <p aria-live="polite" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button disabled={loading} type="submit">
        {loading
          ? mode === "register"
            ? "Creando cuenta…"
            : "Iniciando sesión…"
          : mode === "register"
            ? "Crear cuenta"
            : "Iniciar sesión"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        {mode === "register" ? "¿Ya tienes una cuenta?" : "¿Aún no tienes cuenta?"}{" "}
        <button
          className="font-medium text-foreground underline-offset-4 hover:underline"
          onClick={() => {
            setMode(mode === "register" ? "login" : "register");
            setError(null);
          }}
          type="button"
        >
          {mode === "register" ? "Inicia sesión" : "Regístrate"}
        </button>
      </p>
    </form>
  );
}

function getAuthErrorMessage(code: string): string {
  switch (code) {
    case "auth/email-already-in-use":
      return "Ya existe una cuenta con ese correo electrónico.";
    case "auth/invalid-email":
      return "El correo electrónico no es válido.";
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "El correo o la contraseña son incorrectos.";
    case "auth/weak-password":
      return "La contraseña debe tener al menos 6 caracteres.";
    case "auth/network-request-failed":
      return "No se pudo conectar. Comprueba tu conexión e inténtalo de nuevo.";
    case "auth/too-many-requests":
      return "Demasiados intentos. Espera un momento e inténtalo de nuevo.";
    case "auth/operation-not-allowed":
      return "El registro con correo y contraseña no está habilitado.";
    default:
      return "No se pudo completar la solicitud. Inténtalo de nuevo.";
  }
}
