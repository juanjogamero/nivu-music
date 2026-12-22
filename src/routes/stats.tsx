import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { computeStats, useListenLog, type Range } from "@/lib/store/listen-log";

export const Route = createFileRoute("/stats")({ component: StatsPage });

const RANGES: { id: Range; label: string }[] = [
  { id: "month", label: "Este mes" },
  { id: "year", label: "Este año" },
  { id: "all", label: "Siempre" },
];

const thumb = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

function fmtTime(secs: number): { big: string; unit: string } {
  const h = secs / 3600;
  if (h >= 1)
    return {
      big: h >= 10 ? String(Math.round(h)) : h.toFixed(1).replace(".", ","),
      unit: "horas",
    };
  return { big: String(Math.round(secs / 60)), unit: "minutos" };
}

function StatsPage() {
  const log = useListenLog((s) => s.log);
  const [range, setRange] = useState<Range>("month");
  const st = useMemo(() => computeStats(log, range), [log, range]);
  const empty = st.playCount === 0 && st.totalSecs < 60;
  const t = fmtTime(st.totalSecs);
  const maxHour = Math.max(1, ...st.byHour);
  const maxDay = Math.max(1, ...st.calendar.map((c) => c.secs));
  const top = st.topSongs[0];

  return (
    <div className="sp-stats px-6 pb-8 pt-3">
      <h1 className="text-3xl font-bold tracking-tight">Tu resumen</h1>
      <p className="sp-stats-sub">
        Calculado solo con lo que escuchas en este dispositivo.
      </p>
      <div className="sp-stats-chips" role="tablist">
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            className={"sp-chip" + (range === r.id ? " is-on" : "")}
            onClick={() => setRange(r.id)}
          >
            {r.label}
          </button>
        ))}
      </div>

      {empty ? (
        <p className="sp-stats-empty">
          Aún no hay datos en este periodo. Escucha algunas canciones (cuentan a
          partir de 30 segundos) y vuelve aquí.
        </p>
      ) : (
        <>
          <div className="sp-stats-hero">
            <div>
              <b>{t.big}</b>
              <span>{t.unit} de música</span>
            </div>
            <div>
              <b>{st.playCount}</b>
              <span>reproducciones</span>
            </div>
            <div>
              <b>{st.uniqueArtists}</b>
              <span>artistas distintos</span>
            </div>
            <div>
              <b>{st.streak}</b>
              <span>
                {st.streak === 1 ? "día" : "días"} seguidos (mejor:{" "}
                {st.bestStreak})
              </span>
            </div>
          </div>

          {top && (
            <section className="sp-stats-top1">
              <img src={thumb(top.id)} alt="" />
              <div>
                <small>Tu canción número 1</small>
                <b>{top.title}</b>
                <span>
                  {top.artist} · {top.count} {top.count === 1 ? "vez" : "veces"}
                </span>
              </div>
            </section>
          )}

          <div className="sp-stats-cols">
            <section>
              <h2>Canciones más escuchadas</h2>
              <ol>
                {st.topSongs.map((s) => (
                  <li key={s.id}>
                    <img src={thumb(s.id)} alt="" />
                    <span>
                      <b>{s.title}</b>
                      <small>{s.artist}</small>
                    </span>
                    <em>{s.count}</em>
                  </li>
                ))}
              </ol>
            </section>
            <section>
              <h2>Artistas más escuchados</h2>
              <ol>
                {st.topArtists.map((a, i) => (
                  <li key={a.name}>
                    <i>{i + 1}</i>
                    <span>
                      <b>{a.name}</b>
                    </span>
                    <em>{a.count}</em>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <section>
            <h2>
              Tu hora favorita
              {st.favHour !== null && (
                <> · {String(st.favHour).padStart(2, "0")}:00</>
              )}
            </h2>
            <div
              className="sp-stats-hours"
              role="img"
              aria-label="Reproducciones por hora del día"
            >
              {st.byHour.map((n, h) => (
                <span key={h} title={`${h}:00 · ${n}`}>
                  <i
                    style={{ height: `${Math.max(3, (n / maxHour) * 100)}%` }}
                    className={h === st.favHour ? "is-top" : ""}
                  />
                  {h % 6 === 0 && <small>{h}</small>}
                </span>
              ))}
            </div>
          </section>
        </>
      )}

      <section>
        <h2>Actividad de las últimas semanas</h2>
        <div
          className="sp-stats-cal"
          role="img"
          aria-label="Calendario de escucha"
        >
          {st.calendar.map((c) => {
            const lvl = c.future
              ? -1
              : c.secs <= 0
                ? 0
                : Math.min(4, 1 + Math.floor((c.secs / maxDay) * 3.99));
            return (
              <i
                key={c.key}
                data-l={lvl}
                title={`${c.key} · ${Math.round(c.secs / 60)} min`}
              />
            );
          })}
        </div>
      </section>
    </div>
  );
}
