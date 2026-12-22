import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Ban,
  Loader2Icon,
  LogOut,
  RefreshCw,
  Search,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  AdminError,
  adminBlock,
  adminDelete,
  adminLogin,
  adminLogout,
  adminRegistration,
  adminUsers,
  getAdminSession,
  type AdminData,
  type AdminUser,
} from "@/lib/admin";

export const Route = createFileRoute("/admin")({
  component: AdminPage,
});

const DAY = 86400_000;

function ago(t: number): string {
  if (!t) return "Nunca";
  const d = Date.now() - t;
  if (d < 2 * 60_000) return "Ahora mismo";
  if (d < 3600_000) return `Hace ${Math.floor(d / 60_000)} min`;
  if (d < DAY) return `Hace ${Math.floor(d / 3600_000)} h`;
  if (d < 2 * DAY) return "Ayer";
  if (d < 30 * DAY) return `Hace ${Math.floor(d / DAY)} días`;
  return new Date(t).toLocaleDateString("es-ES");
}

const day = (t: number) =>
  t
    ? new Date(t).toLocaleDateString("es-ES", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

function size(b: number): string {
  if (!b) return "—";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

/** Color estable por persona, dentro de la gama de la marca. */
function tone(s: string): string {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 45% 38%)`;
}

function AdminPage() {
  const [authed, setAuthed] = useState(() => !!getAdminSession());
  return (
    <div className="adm">
      {authed ? (
        <Panel onExit={() => setAuthed(false)} />
      ) : (
        <Gate onOk={() => setAuthed(true)} />
      )}
    </div>
  );
}

function Gate({ onOk }: { onOk: () => void }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await adminLogin(pw);
      onOk();
    } catch (x) {
      setErr(x instanceof AdminError ? x.message : "No se pudo entrar.");
      setPw("");
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="adm-gate">
      <form onSubmit={submit}>
        <div className="adm-brand">
          <img src="/nivu-logo.svg" alt="" /> NIVU <span>MUSIC</span>
        </div>
        <h1>Administración</h1>
        <p>Escribe la contraseña de acceso del servidor.</p>
        <input
          autoFocus
          type="password"
          autoComplete="current-password"
          placeholder="Contraseña de acceso"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          required
        />
        {err && (
          <p className="adm-err" role="alert">
            {err}
          </p>
        )}
        <button className="adm-btn is-primary" disabled={busy} type="submit">
          {busy ? <Loader2Icon className="adm-spin" /> : "Entrar"}
        </button>
      </form>
    </main>
  );
}

type Filter = "all" | "google" | "password" | "blocked";

function Panel({ onExit }: { onExit: () => void }) {
  const [data, setData] = useState<AdminData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const exit = useCallback(() => {
    adminLogout();
    onExit();
  }, [onExit]);

  const load = useCallback(async () => {
    try {
      setData(await adminUsers());
      setErr(null);
    } catch (e) {
      if (e instanceof AdminError && e.status === 401) return exit();
      setErr(e instanceof AdminError ? e.message : "No se pudo cargar.");
    }
  }, [exit]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(e instanceof AdminError ? e.message : "No se pudo completar.");
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  };

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.users ?? []).filter(
      (u) =>
        (filter === "all" ||
          (filter === "blocked" ? u.blocked : u.method === filter)) &&
        (!t ||
          u.name.toLowerCase().includes(t) ||
          u.email.toLowerCase().includes(t)),
    );
  }, [data, q, filter]);

  const s = data?.stats;
  const chips: [Filter, string][] = [
    ["all", "Todas"],
    ["google", "Google"],
    ["password", "Contraseña"],
    ["blocked", "Suspendidas"],
  ];

  return (
    <>
      <header className="adm-top">
        <div className="adm-brand">
          <img src="/nivu-logo.svg" alt="" /> NIVU <span>MUSIC</span>
          <em>Administración</em>
        </div>
        <div className="adm-top-actions">
          <button className="adm-btn" onClick={() => void load()} type="button">
            <RefreshCw /> <span>Actualizar</span>
          </button>
          <button className="adm-btn" onClick={exit} type="button">
            <LogOut /> <span>Salir</span>
          </button>
        </div>
      </header>

      <main className="adm-main">
        <h1>Personas</h1>
        {err && (
          <p className="adm-err" role="alert">
            {err}
          </p>
        )}
        {!data && !err && <Loader2Icon className="adm-spin adm-loading" />}

        {data && s && (
          <>
            <section className="adm-stats" aria-label="Resumen">
              <div>
                <b>
                  {s.total}
                  <small> / {data.max}</small>
                </b>
                <span>Personas</span>
              </div>
              <div>
                <b>{s.active7d}</b>
                <span>Activas esta semana</span>
              </div>
              <div>
                <b>{s.google}</b>
                <span>Con Google</span>
              </div>
              <div>
                <b>{s.password}</b>
                <span>Con contraseña</span>
              </div>
              <div className={s.blocked ? "is-warn" : ""}>
                <b>{s.blocked}</b>
                <span>Suspendidas</span>
              </div>
            </section>

            <section className="adm-reg">
              <div>
                <b>
                  {data.registration
                    ? "El registro está abierto"
                    : "El registro está cerrado"}
                </b>
                <p>
                  {data.registration
                    ? data.requireCode
                      ? "Cualquiera con el código de acceso puede crear una cuenta."
                      : "Cualquiera con el enlace puede crear una cuenta."
                    : "Nadie nuevo puede entrar. Quien ya tiene cuenta sigue usándola."}
                </p>
              </div>
              <button
                aria-checked={data.registration}
                aria-label="Registro abierto"
                className={"adm-switch" + (data.registration ? " is-on" : "")}
                disabled={busy === "reg"}
                onClick={() =>
                  void act("reg", () => adminRegistration(!data.registration))
                }
                role="switch"
                type="button"
              >
                <i />
              </button>
            </section>

            <div className="adm-tools">
              <label className="adm-search">
                <Search />
                <input
                  placeholder="Buscar por nombre o correo"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </label>
              <div className="adm-chips">
                {chips.map(([k, label]) => (
                  <button
                    className={"adm-chip" + (filter === k ? " is-on" : "")}
                    key={k}
                    onClick={() => setFilter(k)}
                    type="button"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {shown.length === 0 ? (
              <p className="adm-empty">
                {data.users.length === 0
                  ? "Todavía no se ha registrado nadie."
                  : "Ninguna persona coincide."}
              </p>
            ) : (
              <ul className="adm-list">
                <li className="adm-row adm-head" aria-hidden>
                  <span>Persona</span>
                  <span>Acceso</span>
                  <span>Alta</span>
                  <span>Última vez</span>
                  <span>Datos</span>
                  <span />
                </li>
                {shown.map((u) => (
                  <Row
                    busy={busy === u.id}
                    confirm={confirm === u.id}
                    key={u.id}
                    onAsk={() => setConfirm(u.id)}
                    onBlock={() =>
                      void act(u.id, () => adminBlock(u.id, !u.blocked))
                    }
                    onCancel={() => setConfirm(null)}
                    onDelete={() => void act(u.id, () => adminDelete(u.id))}
                    u={u}
                  />
                ))}
              </ul>
            )}
            <p className="adm-note">
              Suspender corta el acceso al instante y conserva sus datos; además
              no puede volver a registrarse. Expulsar borra la cuenta y su copia
              de datos.
            </p>
          </>
        )}
      </main>
    </>
  );
}

function Row(p: {
  u: AdminUser;
  busy: boolean;
  confirm: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onBlock: () => void;
  onDelete: () => void;
}) {
  const { u } = p;
  return (
    <li className={"adm-row" + (u.blocked ? " is-blocked" : "")}>
      <div className="adm-who">
        <span className="adm-avatar" style={{ background: tone(u.email) }}>
          {(u.name.trim()[0] ?? "?").toUpperCase()}
        </span>
        <div>
          <b>
            {u.name}
            {u.blocked && <em className="adm-tag">Suspendida</em>}
          </b>
          <small>{u.email}</small>
        </div>
      </div>
      <span className="adm-cell" data-l="Acceso">
        <span className={"adm-method " + u.method}>
          {u.method === "google" ? "Google" : "Contraseña"}
        </span>
      </span>
      <span className="adm-cell" data-l="Alta">
        {day(u.created)}
      </span>
      <span className="adm-cell" data-l="Última vez">
        {ago(u.last)}
      </span>
      <span className="adm-cell" data-l="Datos">
        {size(u.bytes)}
      </span>
      <div className="adm-acts">
        {p.busy ? (
          <Loader2Icon className="adm-spin" />
        ) : p.confirm ? (
          <>
            <span className="adm-ask">¿Borrar la cuenta?</span>
            <button className="adm-btn" onClick={p.onCancel} type="button">
              Cancelar
            </button>
            <button
              className="adm-btn is-danger"
              onClick={p.onDelete}
              type="button"
            >
              Sí, expulsar
            </button>
          </>
        ) : (
          <>
            <button className="adm-btn" onClick={p.onBlock} type="button">
              {u.blocked ? <Undo2 /> : <Ban />}
              <span>{u.blocked ? "Reactivar" : "Suspender"}</span>
            </button>
            <button
              aria-label={`Expulsar a ${u.name}`}
              className="adm-btn is-icon"
              onClick={p.onAsk}
              type="button"
            >
              <Trash2 />
            </button>
          </>
        )}
      </div>
    </li>
  );
}
