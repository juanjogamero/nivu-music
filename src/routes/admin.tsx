import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  HealthTab,
  PulseTab,
  LogsTab,
  MessagesTab,
  SettingsTab,
} from "@/components/admin/extra-tabs";
import {
  Ban,
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2Icon,
  LogOut,
  MessageSquare,
  MonitorOff,
  RefreshCw,
  Search,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  AdminError,
  adminActivity,
  adminBlock,
  adminCloseSessions,
  adminDelete,
  adminDetail,
  adminLogin,
  adminLogout,
  adminRegistration,
  adminRename,
  adminServer,
  adminSetPassword,
  adminUsers,
  getAdminSession,
  type AdminData,
  type AdminDetail,
  type AdminEvent,
  type AdminServer,
  type AdminUser,
} from "@/lib/admin";

export const Route = createFileRoute("/admin")({
  component: AdminPage,
});

const DAY = 86400_000;

function ago(t: number): string {
  if (!t) return "Nunca";
  const d = Date.now() - t;
  if (d < 3 * 60_000) return "Ahora mismo";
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

const dayTime = (t: number) =>
  t
    ? new Date(t).toLocaleString("es-ES", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

function size(b: number): string {
  if (!b) return "—";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 ** 3).toFixed(1)} GB`;
}

function uptime(s: number): string {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  return `${m} min`;
}

/** Color estable por persona, dentro de la gama de la marca. */
function tone(s: string): string {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 45% 38%)`;
}

const online = (u: { last: number }) => Date.now() - u.last < 180_000;

function Methods({ u }: { u: { google: boolean; password: boolean } }) {
  return (
    <span className="adm-methods">
      {u.google && <span className="adm-method google">Google</span>}
      {u.password && <span className="adm-method">Contraseña</span>}
      {!u.google && !u.password && <span className="adm-method">—</span>}
    </span>
  );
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

type Tab =
  | "people"
  | "messages"
  | "health"
  | "pulse"
  | "logs"
  | "settings"
  | "activity"
  | "server";
type Filter = "all" | "google" | "password" | "blocked";
type Sort = "new" | "name" | "last";

function Panel({ onExit }: { onExit: () => void }) {
  const [tab, setTab] = useState<Tab>("people");
  const [data, setData] = useState<AdminData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("new");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [unreadMsgs, setUnreadMsgs] = useState<number | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);

  const exit = useCallback(() => {
    adminLogout();
    onExit();
  }, [onExit]);

  /** Gestiona un error de la API: si la sesión ha caducado, vuelve a pedir contraseña. */
  const onError = useCallback(
    (e: unknown) => {
      if (e instanceof AdminError && e.status === 401) return exit();
      setErr(e instanceof AdminError ? e.message : "No se pudo completar.");
    },
    [exit],
  );

  const load = useCallback(async () => {
    try {
      setData(await adminUsers());
      setErr(null);
    } catch (e) {
      onError(e);
    }
  }, [onError]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const run = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await fn();
      await load();
    } catch (e) {
      onError(e);
    } finally {
      setBusy(null);
    }
  };

  const counts = useMemo(() => {
    const us = data?.users ?? [];
    return {
      all: us.length,
      google: us.filter((u) => u.google).length,
      password: us.filter((u) => u.password).length,
      blocked: us.filter((u) => u.blocked).length,
    };
  }, [data]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = (data?.users ?? []).filter(
      (u) =>
        (filter === "all" || (filter === "blocked" ? u.blocked : u[filter])) &&
        (!t ||
          u.name.toLowerCase().includes(t) ||
          u.email.toLowerCase().includes(t)),
    );
    return list.sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name, "es")
        : sort === "last"
          ? b.last - a.last
          : b.created - a.created,
    );
  }, [data, q, filter, sort]);

  const exportCsv = () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = [
      ["Nombre", "Correo", "Acceso", "Alta", "Última vez", "Suspendida"],
      ...(data?.users ?? []).map((u) => [
        u.name,
        u.email,
        [u.google && "Google", u.password && "Contraseña"]
          .filter(Boolean)
          .join(" + "),
        u.created ? new Date(u.created).toISOString().slice(0, 10) : "",
        u.last
          ? new Date(u.last).toISOString().slice(0, 16).replace("T", " ")
          : "",
        u.blocked ? "Sí" : "No",
      ]),
    ];
    const blob = new Blob(
      ["\ufeff" + rows.map((r) => r.map(esc).join(",")).join("\n")],
      {
        type: "text/csv;charset=utf-8",
      },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "nivu-personas.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const s = data?.stats;
  const chips: [Filter, string][] = [
    ["all", "Todas"],
    ["google", "Google"],
    ["password", "Contraseña"],
    ["blocked", "Suspendidas"],
  ];
  const tabs: [Tab, string][] = [
    ["people", "Personas"],
    ["messages", "Mensajes"],
    ["pulse", "Latidos"],
    ["health", "Estado"],
    ["logs", "Registros"],
    ["settings", "Ajustes"],
    ["activity", "Actividad"],
    ["server", "Servidor"],
  ];
  const unread = unreadMsgs ?? data?.unreadMessages ?? 0;
  const current = data?.users.find((u) => u.id === openId) ?? null;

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
        <nav className="adm-tabs" role="tablist">
          {tabs.map(([k, label]) => (
            <button
              aria-selected={tab === k}
              className={"adm-tab" + (tab === k ? " is-on" : "")}
              key={k}
              onClick={() => setTab(k)}
              role="tab"
              type="button"
            >
              {label}
              {k === "messages" && unread > 0 && (
                <i className="adm-badge">{unread}</i>
              )}
            </button>
          ))}
        </nav>

        {err && (
          <p className="adm-err" role="alert">
            {err}
          </p>
        )}

        {tab === "people" && (
          <>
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
                  <div className={s.online ? "is-live" : ""}>
                    <b>{s.online}</b>
                    <span>En línea ahora</span>
                  </div>
                  <div>
                    <b>{s.active7d}</b>
                    <span>Activas esta semana</span>
                  </div>
                  <div>
                    <b>{s.google}</b>
                    <span>Entran con Google</span>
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
                    className={
                      "adm-switch" + (data.registration ? " is-on" : "")
                    }
                    disabled={busy === "reg"}
                    onClick={() =>
                      void run("reg", () =>
                        adminRegistration(!data.registration),
                      )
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
                  <select
                    aria-label="Ordenar"
                    className="adm-select"
                    onChange={(e) => setSort(e.target.value as Sort)}
                    value={sort}
                  >
                    <option value="new">Más recientes</option>
                    <option value="last">Última actividad</option>
                    <option value="name">Nombre</option>
                  </select>
                  <button className="adm-btn" onClick={exportCsv} type="button">
                    <Download /> <span>Exportar</span>
                  </button>
                </div>
                <div className="adm-chips">
                  {chips.map(([k, label]) => (
                    <button
                      className={"adm-chip" + (filter === k ? " is-on" : "")}
                      key={k}
                      onClick={() => setFilter(k)}
                      type="button"
                    >
                      {label} <small>{counts[k]}</small>
                    </button>
                  ))}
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
                        key={u.id}
                        onBlock={() =>
                          void run(u.id, () => adminBlock(u.id, !u.blocked))
                        }
                        onOpen={() => setOpenId(u.id)}
                        u={u}
                      />
                    ))}
                  </ul>
                )}
                <p className="adm-note">
                  Pulsa en una persona para ver su ficha y gestionarla: cambiar
                  el nombre, poner una contraseña nueva, cerrar sus sesiones,
                  suspenderla o expulsarla.
                </p>
              </>
            )}
          </>
        )}

        {tab === "messages" && (
          <MessagesTab
            focusId={chatId}
            key={chatId ?? "none"}
            onError={onError}
            onUnread={setUnreadMsgs}
          />
        )}
        {tab === "pulse" && <PulseTab onError={onError} />}
        {tab === "health" && <HealthTab onError={onError} />}
        {tab === "logs" && <LogsTab onError={onError} />}
        {tab === "settings" && <SettingsTab onError={onError} />}
        {tab === "activity" && <Activity onError={onError} />}
        {tab === "server" && <ServerTab data={data} onError={onError} />}
      </main>

      {current && (
        <Drawer
          onClose={() => setOpenId(null)}
          onError={onError}
          onChanged={() => void load()}
          onMessage={() => {
            setChatId(current.id);
            setTab("messages");
            setOpenId(null);
          }}
          u={current}
        />
      )}
    </>
  );
}

function Row(p: {
  u: AdminUser;
  busy: boolean;
  onBlock: () => void;
  onOpen: () => void;
}) {
  const { u } = p;
  return (
    <li
      className={"adm-row is-click" + (u.blocked ? " is-blocked" : "")}
      onClick={p.onOpen}
    >
      <div className="adm-who">
        <span className="adm-avatar" style={{ background: tone(u.email) }}>
          {(u.name.trim()[0] ?? "?").toUpperCase()}
          {online(u) && <i className="adm-dot" title="En línea" />}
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
        <Methods u={u} />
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
      <div className="adm-acts" onClick={(e) => e.stopPropagation()}>
        {p.busy ? (
          <Loader2Icon className="adm-spin" />
        ) : (
          <button className="adm-btn" onClick={p.onBlock} type="button">
            {u.blocked ? <Undo2 /> : <Ban />}
            <span>{u.blocked ? "Reactivar" : "Suspender"}</span>
          </button>
        )}
        <button className="adm-btn" onClick={p.onOpen} type="button">
          Ficha
        </button>
      </div>
    </li>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="adm-sec">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Drawer(p: {
  u: AdminUser;
  onClose: () => void;
  onChanged: () => void;
  onError: (e: unknown) => void;
  onMessage: () => void;
}) {
  const { u } = p;
  const [d, setD] = useState<AdminDetail | null>(null);
  const [name, setName] = useState(u.name);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [sure, setSure] = useState<"delete" | "sessions" | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    adminDetail(u.id)
      .then((r) => live && setD(r))
      .catch(p.onError);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [u.id, u.last]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && p.onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [p]);

  const act = async (key: string, ok: string, fn: () => Promise<unknown>) => {
    setWorking(key);
    setMsg(null);
    try {
      await fn();
      setMsg(ok);
      p.onChanged();
    } catch (e) {
      p.onError(e);
    } finally {
      setWorking(null);
      setSure(null);
    }
  };

  const lib = d?.library;
  return (
    <div className="adm-overlay" onClick={p.onClose}>
      <aside
        aria-label={`Ficha de ${u.name}`}
        className="adm-drawer"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
      >
        <header>
          <span
            className="adm-avatar is-lg"
            style={{ background: tone(u.email) }}
          >
            {(u.name.trim()[0] ?? "?").toUpperCase()}
          </span>
          <div>
            <b>
              {u.name}
              {u.blocked && <em className="adm-tag">Suspendida</em>}
            </b>
            <small>{u.email}</small>
          </div>
          <button
            aria-label="Copiar correo"
            className="adm-btn is-icon"
            onClick={() => {
              void navigator.clipboard?.writeText(u.email);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            type="button"
          >
            {copied ? <Check /> : <Copy />}
          </button>
          <button
            aria-label="Cerrar"
            className="adm-btn is-icon"
            onClick={p.onClose}
            type="button"
          >
            <X />
          </button>
        </header>

        {msg && <p className="adm-ok">{msg}</p>}

        <Section title="Cuenta">
          <dl className="adm-dl">
            <div>
              <dt>Acceso</dt>
              <dd>
                <Methods u={u} />
              </dd>
            </div>
            <div>
              <dt>Alta</dt>
              <dd>{dayTime(u.created)}</dd>
            </div>
            <div>
              <dt>Última actividad</dt>
              <dd>{online(u) ? "En línea ahora" : ago(u.last)}</dd>
            </div>
            <div>
              <dt>Copia de datos</dt>
              <dd>{size(u.bytes)}</dd>
            </div>
          </dl>
        </Section>

        <Section title="Biblioteca">
          {!lib ? (
            <Loader2Icon className="adm-spin" />
          ) : !lib.synced ? (
            <p className="adm-muted">Todavía no ha sincronizado nada.</p>
          ) : (
            <>
              <div className="adm-figs">
                <div>
                  <b>{lib.tracks}</b>
                  <span>Canciones guardadas</span>
                </div>
                <div>
                  <b>{lib.playlists}</b>
                  <span>Listas</span>
                </div>
                <div>
                  <b>{lib.artists}</b>
                  <span>Artistas</span>
                </div>
                <div>
                  <b>{lib.hours}</b>
                  <span>Horas escuchadas</span>
                </div>
              </div>
              <p className="adm-muted">
                Última sincronización: {dayTime(lib.at)}. Solo se ven cifras: lo
                que escucha cada persona no se muestra.
              </p>
            </>
          )}
        </Section>

        <Section title="Nombre">
          <form
            className="adm-inline"
            onSubmit={(e) => {
              e.preventDefault();
              void act("name", "Nombre cambiado.", () =>
                adminRename(u.id, name),
              );
            }}
          >
            <input
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              value={name}
            />
            <button
              className="adm-btn"
              disabled={working === "name" || !name.trim() || name === u.name}
              type="submit"
            >
              Guardar
            </button>
          </form>
        </Section>

        <Section title="Contraseña">
          <form
            className="adm-inline"
            onSubmit={(e) => {
              e.preventDefault();
              void act(
                "pw",
                "Contraseña nueva guardada. Sus sesiones abiertas se han cerrado.",
                () => adminSetPassword(u.id, pw),
              ).then(() => setPw(""));
            }}
          >
            <input
              autoComplete="new-password"
              minLength={8}
              onChange={(e) => setPw(e.target.value)}
              placeholder="Nueva contraseña (mín. 8)"
              type="text"
              value={pw}
            />
            <button
              className="adm-btn"
              disabled={working === "pw" || pw.length < 8}
              type="submit"
            >
              <KeyRound /> Poner
            </button>
          </form>
          <p className="adm-muted">
            Útil si alguien la olvida o solo entraba con Google. Pásasela tú; no
            se guarda en claro.
          </p>
        </Section>

        <Section title="Acciones">
          <div className="adm-actions">
            <button className="adm-btn" onClick={p.onMessage} type="button">
              <MessageSquare /> Enviar mensaje
            </button>
            <button
              className="adm-btn"
              disabled={working === "block"}
              onClick={() =>
                void act(
                  "block",
                  u.blocked ? "Cuenta reactivada." : "Cuenta suspendida.",
                  () => adminBlock(u.id, !u.blocked),
                )
              }
              type="button"
            >
              {u.blocked ? <Undo2 /> : <Ban />}
              {u.blocked ? "Reactivar cuenta" : "Suspender cuenta"}
            </button>
            {sure === "sessions" ? (
              <span className="adm-confirm">
                ¿Cerrar todas sus sesiones?
                <button
                  className="adm-btn"
                  onClick={() => setSure(null)}
                  type="button"
                >
                  No
                </button>
                <button
                  className="adm-btn is-primary-sm"
                  onClick={() =>
                    void act("sessions", "Sesiones cerradas.", () =>
                      adminCloseSessions(u.id),
                    )
                  }
                  type="button"
                >
                  Sí
                </button>
              </span>
            ) : (
              <button
                className="adm-btn"
                onClick={() => setSure("sessions")}
                type="button"
              >
                <MonitorOff /> Cerrar sus sesiones
              </button>
            )}
          </div>
        </Section>

        <Section title="Zona de peligro">
          {sure === "delete" ? (
            <div className="adm-danger">
              <p>
                Se borrarán la cuenta y toda su copia de datos. No se puede
                deshacer.
              </p>
              <div>
                <button
                  className="adm-btn"
                  onClick={() => setSure(null)}
                  type="button"
                >
                  Cancelar
                </button>
                <button
                  className="adm-btn is-danger"
                  onClick={() =>
                    void adminDelete(u.id)
                      .then(() => {
                        p.onChanged();
                        p.onClose();
                      })
                      .catch(p.onError)
                  }
                  type="button"
                >
                  Sí, expulsar
                </button>
              </div>
            </div>
          ) : (
            <button
              className="adm-btn is-outline-danger"
              onClick={() => setSure("delete")}
              type="button"
            >
              <Trash2 /> Expulsar y borrar sus datos
            </button>
          )}
        </Section>
      </aside>
    </div>
  );
}

function eventText(e: AdminEvent): string {
  const who = e.name || e.email || "Alguien";
  switch (e.type) {
    case "alta":
      return `${who} creó su cuenta ${e.info === "google" ? "con Google" : "con contraseña"}`;
    case "entrada":
      return `${who} entró ${e.info === "google" ? "con Google" : "con contraseña"}`;
    case "vinculo":
      return `${who} añadió el acceso con Google a su cuenta`;
    case "suspension":
      return `Suspendiste la cuenta de ${who}`;
    case "reactivacion":
      return `Reactivaste la cuenta de ${who}`;
    case "expulsion":
      return `Expulsaste a ${who} (${e.email})`;
    case "nombre":
      return `Cambiaste el nombre de ${e.info}`;
    case "contrasena":
      return `Pusiste una contraseña nueva a ${who}`;
    case "sesiones":
      return `Cerraste las sesiones de ${who}`;
    case "registro":
      return `Registro ${e.info}`;
    default:
      return who;
  }
}

const mine = new Set([
  "suspension",
  "reactivacion",
  "expulsion",
  "nombre",
  "contrasena",
  "sesiones",
  "registro",
]);

function Activity({ onError }: { onError: (e: unknown) => void }) {
  const [events, setEvents] = useState<AdminEvent[] | null>(null);
  useEffect(() => {
    const go = () =>
      adminActivity()
        .then((r) => setEvents(r.events))
        .catch(onError);
    void go();
    const t = setInterval(() => void go(), 30_000);
    return () => clearInterval(t);
  }, [onError]);
  if (!events) return <Loader2Icon className="adm-spin adm-loading" />;
  if (!events.length)
    return <p className="adm-empty">Aún no hay actividad que mostrar.</p>;
  return (
    <ul className="adm-feed">
      {events.map((e, i) => (
        <li key={`${e.t}-${i}`}>
          <i
            className={"adm-pip " + (mine.has(e.type) ? "is-admin" : e.type)}
          />
          <span>{eventText(e)}</span>
          <time title={dayTime(e.t)}>{ago(e.t)}</time>
        </li>
      ))}
    </ul>
  );
}

function ServerTab({
  data,
  onError,
}: {
  data: AdminData | null;
  onError: (e: unknown) => void;
}) {
  const [s, setS] = useState<AdminServer | null>(null);
  useEffect(() => {
    const go = () => adminServer().then(setS).catch(onError);
    void go();
    const t = setInterval(() => void go(), 30_000);
    return () => clearInterval(t);
  }, [onError]);
  if (!s) return <Loader2Icon className="adm-spin adm-loading" />;
  const pct = s.cache ? Math.min(100, (s.cache.bytes / s.cache.max) * 100) : 0;
  return (
    <div className="adm-srv">
      <div className="adm-card">
        <span>Servidor</span>
        <b>{s.uptime != null ? uptime(s.uptime) : "—"}</b>
        <small>en marcha{s.node ? ` · Node ${s.node}` : ""}</small>
      </div>
      <div className="adm-card">
        <span>Cuentas</span>
        <b>
          {s.accounts} <small>de {s.max}</small>
        </b>
        <small>
          {s.blobs} {s.blobs === 1 ? "copia" : "copias"} de datos ·{" "}
          {size(s.blobBytes)}
        </small>
      </div>
      <div className="adm-card">
        <span>Entrar con Google</span>
        <b>{s.google ? "Activo" : "Desactivado"}</b>
        <small>
          {s.google
            ? `${data?.stats.google ?? 0} personas lo usan`
            : "Falta GOOGLE_CLIENT_ID en el servidor"}
        </small>
      </div>
      <div className="adm-card">
        <span>Escuchar juntos</span>
        <b>{s.parties}</b>
        <small>{s.parties === 1 ? "sesión activa" : "sesiones activas"}</small>
      </div>
      {s.cache && (
        <div className="adm-card is-wide">
          <span>Caché de audio</span>
          <b>
            {size(s.cache.bytes)} <small>de {size(s.cache.max)}</small>
          </b>
          <div className="adm-bar">
            <i style={{ width: `${pct}%` }} />
          </div>
          <small>
            {s.cache.files}{" "}
            {s.cache.files === 1 ? "canción guardada" : "canciones guardadas"}{" "}
            en el servidor
          </small>
        </div>
      )}
      {s.uptime == null && (
        <p className="adm-muted">
          Algunos datos no aparecen porque el servidor no está actualizado.
        </p>
      )}
    </div>
  );
}
