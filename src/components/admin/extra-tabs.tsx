import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Check,
  Loader2Icon,
  Megaphone,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import {
  adminBroadcast,
  adminClearThread,
  adminConfig,
  adminConversations,
  adminHealth,
  adminLogs,
  adminMetrics,
  adminOp,
  adminSaveConfig,
  adminSend,
  adminThread,
  type AdminCheck,
  type AdminConfig,
  type AdminConv,
  type AdminHealth,
  type AdminLog,
  type AdminThread,
} from "@/lib/admin";

type OnError = (e: unknown) => void;

const when = (t: number) =>
  new Date(t).toLocaleString("es-ES", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const ago = (t: number) => {
  if (!t) return "nunca";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 90) return "hace un momento";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} d`;
};

/* ---------- Mensajes ---------- */
export function MessagesTab({
  onError,
  focusId,
  onUnread,
}: {
  onError: OnError;
  focusId: string | null;
  onUnread: (n: number) => void;
}) {
  const [convs, setConvs] = useState<AdminConv[] | null>(null);
  const [sel, setSel] = useState<string | null>(focusId);
  const [thread, setThread] = useState<AdminThread | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const loadList = useCallback(
    () =>
      adminConversations()
        .then((r) => {
          setConvs(r.conversations);
          onUnread(r.unread);
        })
        .catch(onError),
    [onError, onUnread],
  );
  const loadThread = useCallback(
    (id: string) =>
      adminThread(id)
        .then((t) => {
          setThread(t);
          void loadList();
        })
        .catch(onError),
    [onError, loadList],
  );

  useEffect(() => {
    void loadList();
    const t = setInterval(() => {
      void loadList();
      if (sel) void loadThread(sel);
    }, 20_000);
    return () => clearInterval(t);
  }, [loadList, loadThread, sel]);

  useEffect(() => {
    setThread(null);
    if (sel) void loadThread(sel);
  }, [sel, loadThread]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [thread?.messages.length]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try {
      if (all) {
        await adminBroadcast(body);
        setAll(false);
      } else if (sel) {
        await adminSend(sel, body);
      } else return;
      setText("");
      if (sel) await loadThread(sel);
      await loadList();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (!sel || !confirm("¿Borrar toda la conversación con esta persona?"))
      return;
    try {
      await adminClearThread(sel);
      setSel(null);
      await loadList();
    } catch (err) {
      onError(err);
    }
  };

  if (!convs) return <Loader2Icon className="adm-spin adm-loading" />;
  const composing = all || !!sel;

  return (
    <div className={"adm-chat" + (sel || all ? " has-sel" : "")}>
      <aside className="adm-chat-list">
        <button
          className={"adm-btn is-primary adm-chat-all" + (all ? " is-on" : "")}
          onClick={() => {
            setAll(true);
            setSel(null);
          }}
          type="button"
        >
          <Megaphone /> Mensaje a todos
        </button>
        {convs.length === 0 && (
          <p className="adm-muted">
            Aún no hay conversaciones. Abre la ficha de una persona y pulsa
            «Enviar mensaje» para escribirle.
          </p>
        )}
        {convs.map((c) => (
          <button
            className={"adm-conv" + (sel === c.id ? " is-on" : "")}
            key={c.id}
            onClick={() => {
              setAll(false);
              setSel(c.id);
            }}
            type="button"
          >
            <b>
              {c.name || c.email}
              {c.unread > 0 && <i className="adm-badge">{c.unread}</i>}
            </b>
            <span>
              {c.last.from === "admin" ? "Tú: " : ""}
              {c.last.body}
            </span>
            <small>{ago(c.last.t)}</small>
          </button>
        ))}
      </aside>

      <section className="adm-chat-pane">
        {!composing && (
          <p className="adm-muted adm-chat-empty">
            Elige una conversación o escribe a todos a la vez.
          </p>
        )}
        {composing && (
          <>
            <header className="adm-chat-head">
              <button
                className="adm-btn is-icon adm-chat-back"
                onClick={() => {
                  setSel(null);
                  setAll(false);
                }}
                type="button"
                aria-label="Volver"
              >
                ←
              </button>
              <b>
                {all
                  ? "Aviso para todas las personas"
                  : thread?.user.name || thread?.user.email || "…"}
              </b>
              {!all && sel && (
                <button
                  className="adm-btn is-icon"
                  onClick={() => void clear()}
                  type="button"
                  aria-label="Borrar conversación"
                  title="Borrar conversación"
                >
                  <Trash2 />
                </button>
              )}
            </header>
            <div className="adm-chat-msgs">
              {all && (
                <p className="adm-muted">
                  Se enviará a todas las cuentas activas y aparecerá en su
                  bandeja de Mensajes.
                </p>
              )}
              {!all &&
                thread?.messages.map((m) => (
                  <div className={"adm-msg is-" + m.from} key={m.id}>
                    {m.all && <small>Aviso a todos</small>}
                    <p>{m.body}</p>
                    <time>
                      {when(m.t)}
                      {m.from === "admin" && m.rd ? " · leído" : ""}
                    </time>
                  </div>
                ))}
              <div ref={end} />
            </div>
            <form className="adm-chat-form" onSubmit={(e) => void send(e)}>
              <textarea
                aria-label="Mensaje"
                maxLength={1000}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={all ? "Escribe el aviso…" : "Escribe un mensaje…"}
                rows={1}
                value={text}
              />
              <button
                aria-label="Enviar"
                className="adm-btn is-primary"
                disabled={busy || !text.trim()}
                type="submit"
              >
                <Send />
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}

/* ---------- Estado y arreglos ---------- */
const OPS: Record<string, { label: string; confirm?: string }> = {
  "probe-youtube": { label: "Probar YouTube ahora" },
  "reset-blocks": { label: "Reintentar ahora" },
  "warm-library": { label: "Precargar la música de todas las cuentas" },
  "clear-cache": {
    label: "Vaciar caché",
    confirm:
      "Se borrarán las canciones guardadas en el servidor y se volverán a descargar al reproducirlas. ¿Continuar?",
  },
};

export function HealthTab({ onError }: { onError: OnError }) {
  const [h, setH] = useState<AdminHealth | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(
    (force = false) => adminHealth(force).then(setH).catch(onError),
    [onError],
  );
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const run = async (
    op: "probe-youtube" | "reset-blocks" | "clear-cache" | "warm-library",
  ) => {
    const cfg = OPS[op];
    if (cfg.confirm && !confirm(cfg.confirm)) return;
    setRunning(op);
    setNote(null);
    try {
      const r = await adminOp<Record<string, unknown>>(op);
      if (op === "probe-youtube")
        setNote(
          r.ok
            ? `YouTube responde bien (${Math.round(Number(r.ms) / 100) / 10} s).`
            : `YouTube no responde: ${String(r.error || "sin detalle").slice(0, 200)}`,
        );
      else if (op === "warm-library")
        setNote(
          Number(r.found) === 0
            ? "Aún no hay canciones guardadas en las cuentas."
            : `${r.found} canciones encontradas; ${r.queued} se bajarán poco a poco (una cada pocos segundos) y el resto ya estaba guardado.`,
        );
      else if (op === "clear-cache") setNote("Caché vaciada.");
      else setNote("Bloqueos reiniciados: se vuelve a intentar.");
      await load(true);
    } catch (e) {
      onError(e);
    } finally {
      setRunning(null);
    }
  };

  if (!h) return <Loader2Icon className="adm-spin adm-loading" />;
  const bad = h.checks.filter((c) => c.status !== "ok").length;

  return (
    <div>
      <div className="adm-health-head">
        <p>
          {bad === 0
            ? "Todo funciona con normalidad."
            : `${bad} ${bad === 1 ? "punto necesita" : "puntos necesitan"} atención.`}{" "}
          <span className="adm-muted">Comprobado {ago(h.checkedAt)}.</span>
        </p>
        <button
          className="adm-btn"
          onClick={() => void load(true)}
          type="button"
        >
          <RefreshCw /> Comprobar ahora
        </button>
      </div>
      {note && <p className="adm-note">{note}</p>}
      <div className="adm-checks">
        {h.checks.map((c: AdminCheck) => (
          <div className={"adm-check is-" + c.status} key={c.id}>
            <i className="adm-dot" />
            <div>
              <b>{c.name}</b>
              <p>{c.detail}</p>
              {c.fix && c.status !== "ok" && (
                <p className="adm-fix">Qué hacer: {c.fix}</p>
              )}
              {c.actions && c.actions.length > 0 && (
                <div className="adm-check-actions">
                  {c.actions.map((a) => (
                    <button
                      className="adm-btn"
                      disabled={running !== null}
                      key={a}
                      onClick={() => void run(a)}
                      type="button"
                    >
                      {running === a ? (
                        <Loader2Icon className="adm-spin" />
                      ) : null}
                      {OPS[a]?.label ?? a}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="adm-card adm-warm">
        <span>Música lista antes de que la pidan</span>
        <p>
          Baja al servidor las canciones de «Me gusta» y las más escuchadas de
          todas las cuentas (hasta 300), a ritmo suave para no levantar
          sospechas en YouTube. Así suenan al instante aunque YouTube bloquee
          después.
        </p>
        <div className="adm-check-actions">
          <button
            className="adm-btn is-primary"
            disabled={running !== null}
            onClick={() => void run("warm-library")}
            type="button"
          >
            {running === "warm-library" ? (
              <Loader2Icon className="adm-spin" />
            ) : null}
            {OPS["warm-library"].label}
          </button>
        </div>
      </div>
      <div className="adm-srv adm-yt">
        <div className="adm-card">
          <span>Descargas OK</span>
          <b>{h.yt.ok}</b>
          <small>última {ago(h.yt.lastOk)}</small>
        </div>
        <div className="adm-card">
          <span>Descargas fallidas</span>
          <b>{h.yt.fail}</b>
          <small>
            {h.yt.lastError
              ? h.yt.lastError.slice(0, 120)
              : `última ${ago(h.yt.lastFail)}`}
          </small>
        </div>
      </div>
    </div>
  );
}

/* ---------- Registros ---------- */
export function LogsTab({ onError }: { onError: OnError }) {
  const [level, setLevel] = useState("all");
  const [q, setQ] = useState("");
  const [lines, setLines] = useState<AdminLog[] | null>(null);
  const [auto, setAuto] = useState(true);

  const load = useCallback(
    () =>
      adminLogs(level, q)
        .then((r) => setLines(r.lines))
        .catch(onError),
    [level, q, onError],
  );
  useEffect(() => {
    const t0 = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(t0);
  }, [load, q]);
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => void load(), 5_000);
    return () => clearInterval(t);
  }, [auto, load]);

  return (
    <div>
      <div className="adm-tools">
        <div className="adm-chips">
          {(
            [
              ["all", "Todo"],
              ["warn", "Avisos"],
              ["error", "Errores"],
            ] as const
          ).map(([k, l]) => (
            <button
              className={"adm-chip" + (level === k ? " is-on" : "")}
              key={k}
              onClick={() => setLevel(k)}
              type="button"
            >
              {l}
            </button>
          ))}
        </div>
        <label className="adm-search">
          <Search />
          <input
            aria-label="Buscar en el registro"
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar…"
            value={q}
          />
        </label>
        <label className="adm-auto">
          <input
            checked={auto}
            onChange={(e) => setAuto(e.target.checked)}
            type="checkbox"
          />{" "}
          Actualizar solo
        </label>
      </div>
      {!lines ? (
        <Loader2Icon className="adm-spin adm-loading" />
      ) : lines.length === 0 ? (
        <p className="adm-muted">No hay líneas con ese filtro.</p>
      ) : (
        <div className="adm-log" role="log">
          {lines.map((l) => (
            <div className={"adm-logline is-" + l.level} key={l.n}>
              <time>
                {new Date(l.t).toLocaleTimeString("es-ES", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </time>
              <span>{l.text}</span>
            </div>
          ))}
        </div>
      )}
      <p className="adm-muted">
        Se guardan las últimas líneas en memoria; las contraseñas y tokens se
        ocultan automáticamente.
      </p>
    </div>
  );
}

/* ---------- Ajustes de la plataforma ---------- */
export function SettingsTab({ onError }: { onError: OnError }) {
  const [c, setC] = useState<AdminConfig | null>(null);
  const [mMsg, setMMsg] = useState("");
  const [aTxt, setATxt] = useState("");
  const [max, setMax] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    adminConfig()
      .then((r) => {
        setC(r);
        setMMsg(r.maintenance.message);
        setATxt(r.announcement.text);
        setMax(String(r.maxAccounts));
      })
      .catch(onError);
  }, [onError]);

  const save = async (
    label: string,
    patch: Parameters<typeof adminSaveConfig>[0],
  ) => {
    setBusy(true);
    try {
      await adminSaveConfig(patch);
      const r = await adminConfig();
      setC(r);
      setSaved(label);
      setTimeout(() => setSaved(null), 2500);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  if (!c) return <Loader2Icon className="adm-spin adm-loading" />;

  return (
    <div className="adm-settings">
      {saved && (
        <p className="adm-note">
          <Check /> {saved}
        </p>
      )}

      <section className="adm-set">
        <div>
          <h3>Registro de cuentas nuevas</h3>
          <p>Si lo cierras, nadie más podrá crear cuenta con el enlace.</p>
        </div>
        <button
          aria-pressed={c.registration}
          className={"adm-switch" + (c.registration ? " is-on" : "")}
          disabled={busy}
          onClick={() =>
            void save(
              c.registration ? "Registro cerrado" : "Registro abierto",
              { registration: !c.registration },
            )
          }
          type="button"
        >
          <i />
        </button>
      </section>

      <section className="adm-set is-col">
        <div>
          <h3>Límite de cuentas</h3>
          <p>
            Máximo de personas que pueden registrarse (1–500). Por defecto{" "}
            {c.envMax}.
          </p>
        </div>
        <div className="adm-set-row">
          <input
            aria-label="Límite de cuentas"
            className="adm-input"
            inputMode="numeric"
            onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))}
            value={max}
          />
          <button
            className="adm-btn"
            disabled={busy || !max || Number(max) < 1 || Number(max) > 500}
            onClick={() =>
              void save("Límite guardado", { maxAccounts: Number(max) })
            }
            type="button"
          >
            Guardar
          </button>
        </div>
      </section>

      <section className="adm-set is-col">
        <div className="adm-set-top">
          <div>
            <h3>Modo mantenimiento</h3>
            <p>
              Bloquea el acceso y la reproducción para todo el mundo y muestra
              tu mensaje. Este panel sigue funcionando.
            </p>
          </div>
          <button
            aria-pressed={c.maintenance.on}
            className={"adm-switch" + (c.maintenance.on ? " is-on" : "")}
            disabled={busy}
            onClick={() =>
              void save(
                c.maintenance.on
                  ? "Mantenimiento desactivado"
                  : "Mantenimiento activado",
                { maintenance: { on: !c.maintenance.on, message: mMsg } },
              )
            }
            type="button"
          >
            <i />
          </button>
        </div>
        <div className="adm-set-row">
          <input
            aria-label="Mensaje de mantenimiento"
            className="adm-input"
            maxLength={280}
            onChange={(e) => setMMsg(e.target.value)}
            placeholder="Mensaje (opcional): volvemos en 10 minutos"
            value={mMsg}
          />
          <button
            className="adm-btn"
            disabled={busy}
            onClick={() =>
              void save("Mensaje guardado", {
                maintenance: { on: c.maintenance.on, message: mMsg },
              })
            }
            type="button"
          >
            Guardar
          </button>
        </div>
      </section>

      <section className="adm-set is-col">
        <div className="adm-set-top">
          <div>
            <h3>Anuncio en la aplicación</h3>
            <p>
              Una franja visible arriba para todos. Cada persona puede cerrarla;
              si cambias el texto vuelve a aparecer.
            </p>
          </div>
          <button
            aria-pressed={c.announcement.on}
            className={"adm-switch" + (c.announcement.on ? " is-on" : "")}
            disabled={busy || !aTxt.trim()}
            onClick={() =>
              void save(
                c.announcement.on ? "Anuncio retirado" : "Anuncio publicado",
                { announcement: { on: !c.announcement.on, text: aTxt } },
              )
            }
            type="button"
          >
            <i />
          </button>
        </div>
        <div className="adm-set-row">
          <input
            aria-label="Texto del anuncio"
            className="adm-input"
            maxLength={280}
            onChange={(e) => setATxt(e.target.value)}
            placeholder="Ej.: El sábado hacemos mejoras, puede haber cortes"
            value={aTxt}
          />
          <button
            className="adm-btn"
            disabled={busy || !aTxt.trim()}
            onClick={() =>
              void save("Anuncio guardado", {
                announcement: { on: c.announcement.on, text: aTxt },
              })
            }
            type="button"
          >
            Guardar
          </button>
        </div>
      </section>
    </div>
  );
}

/* ---------- Latidos ---------- */
function Spark({
  values,
  max,
  warn,
  bad,
}: {
  values: number[];
  max: number;
  warn: number;
  bad: number;
}) {
  const W = 300;
  const H = 56;
  const n = Math.max(values.length, 2);
  const top = Math.max(max, ...values, 1);
  const pts = values.map(
    (v, i) =>
      `${((i / (n - 1)) * W).toFixed(1)},${(H - 2 - (v / top) * (H - 6)).toFixed(1)}`,
  );
  const last = values[values.length - 1] ?? 0;
  const cls = last >= bad ? "is-bad" : last >= warn ? "is-warn" : "";
  return (
    <svg
      aria-hidden
      className={"adm-spark " + cls}
      preserveAspectRatio="none"
      viewBox={`0 0 ${W} ${H}`}
    >
      {pts.length > 1 && (
        <>
          <polyline
            className="adm-spark-fill"
            points={`0,${H} ${pts.join(" ")} ${W},${H}`}
          />
          <polyline className="adm-spark-line" points={pts.join(" ")} />
        </>
      )}
    </svg>
  );
}

function Beat({
  label,
  value,
  sub,
  values,
  max,
  warn,
  bad,
}: {
  label: string;
  value: string;
  sub: string;
  values: number[];
  max: number;
  warn: number;
  bad: number;
}) {
  return (
    <div className="adm-card adm-beat">
      <span>{label}</span>
      <b>{value}</b>
      <Spark bad={bad} max={max} values={values} warn={warn} />
      <small>{sub}</small>
    </div>
  );
}

export function PulseTab({ onError }: { onError: OnError }) {
  const [m, setM] = useState<Awaited<ReturnType<typeof adminMetrics>> | null>(
    null,
  );
  useEffect(() => {
    const go = () => adminMetrics().then(setM).catch(onError);
    void go();
    const t = setInterval(() => void go(), 5_000);
    return () => clearInterval(t);
  }, [onError]);

  if (!m) return <Loader2Icon className="adm-spin adm-loading" />;
  const s = m.samples;
  if (s.length < 2)
    return (
      <p className="adm-muted">
        Recogiendo datos… en unos segundos aparecerán las gráficas. Si no
        aparecen, el servidor no está actualizado.
      </p>
    );
  const last = s[s.length - 1];
  const perMin = (x: number) => Math.round((x * 60_000) / m.every);
  const reqMin = s.map((x) => perMin(x.req));
  const errTotal = s.slice(-12).reduce((a, x) => a + x.err, 0);
  const reqTotal = s.slice(-12).reduce((a, x) => a + x.req, 0);
  const loadPerCore = last.load / m.cores;
  const level =
    last.cpu >= 90 || last.lag >= 500 || loadPerCore >= 1.5
      ? "bad"
      : last.cpu >= 70 || last.lag >= 150 || loadPerCore >= 1 || errTotal > 0
        ? "warn"
        : "ok";
  const msg = {
    ok: "El servidor va holgado.",
    warn: "El servidor está algo cargado o ha dado algún error reciente.",
    bad: "El servidor está saturado.",
  }[level];
  const stale = Date.now() - last.t > 30_000;

  return (
    <div>
      <div className={"adm-pulse is-" + (stale ? "bad" : level)}>
        <i className="adm-heart" />
        <div>
          <b>{stale ? "Sin latidos recientes" : msg}</b>
          <p>
            Últimos {Math.round((s.length * m.every) / 60_000)} min · último
            latido {ago(last.t)} ·{" "}
            {errTotal > 0
              ? `${errTotal} ${errTotal === 1 ? "error" : "errores"} de ${reqTotal} peticiones en el último minuto`
              : `${reqTotal} peticiones en el último minuto, sin errores`}
          </p>
        </div>
      </div>
      <div className="adm-srv adm-beats">
        <Beat
          bad={90}
          label="Procesador"
          max={100}
          sub={`${m.cores} ${m.cores === 1 ? "núcleo" : "núcleos"} · carga ${last.load}`}
          value={`${last.cpu}%`}
          values={s.map((x) => x.cpu)}
          warn={70}
        />
        <Beat
          bad={92}
          label="Memoria"
          max={100}
          sub={`el servidor usa ${(last.rss / 1048576).toFixed(0)} MB`}
          value={`${last.mem}%`}
          values={s.map((x) => x.mem)}
          warn={80}
        />
        <Beat
          bad={500}
          label="Reacción del servidor"
          max={200}
          sub="retraso interno; si sube, va saturado"
          value={`${last.lag} ms`}
          values={s.map((x) => x.lag)}
          warn={150}
        />
        <Beat
          bad={5000}
          label="Tiempo de respuesta"
          max={1000}
          sub="el 95 % de las peticiones tarda menos"
          value={`${last.p95} ms`}
          values={s.map((x) => x.p95)}
          warn={2000}
        />
        <Beat
          bad={1e9}
          label="Peticiones por minuto"
          max={30}
          sub="lo que piden las apps"
          value={String(perMin(last.req))}
          values={reqMin}
          warn={1e9}
        />
        <Beat
          bad={1e9}
          label="Descargas de YouTube"
          max={4}
          sub={`${last.waiting} en espera · ${last.queue} precargas en cola`}
          value={`${last.active} activas`}
          values={s.map((x) => x.active + x.waiting)}
          warn={5}
        />
      </div>
    </div>
  );
}
