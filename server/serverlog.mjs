/**
 * Registro en memoria de lo que escribe el servidor (stdout/stderr), para verlo en el panel de
 * administración sin entrar por SSH. Guarda las últimas 600 líneas y oculta claves, sesiones y tokens.
 */
const MAX = 600;
const lines = [];
const secrets = new Set();
let seq = 0;

export const addSecret = (s) => {
  if (typeof s === "string" && s.length >= 8) secrets.add(s);
};

export function redact(text) {
  let t = String(text);
  for (const s of secrets) t = t.split(s).join("•••");
  return t
    .replace(/u\.[A-Za-z0-9_-]{16}\.\d{1,12}\.[A-Za-z0-9_-]{43}/g, "u.•••")
    .replace(/a\.\d{1,12}\.[A-Za-z0-9_-]{43}/g, "a.•••")
    .replace(/Bearer\s+\S+/gi, "Bearer •••")
    .replace(/\b[0-9a-f]{32,}\b/gi, "•••")
    .replace(/((?:password|passwd|token|cookie|credential)=)\S+/gi, "$1•••");
}

function push(level, text) {
  let l = level;
  if (l === "error" && /^\s*WARNING/i.test(text)) l = "warn";
  lines.push({
    n: ++seq,
    t: Date.now(),
    level: l,
    text: redact(text).slice(0, 600),
  });
  if (lines.length > MAX) lines.splice(0, lines.length - MAX);
}

let installed = false;
export function installLog() {
  if (installed) return;
  installed = true;
  for (const [stream, level] of [
    [process.stdout, "info"],
    [process.stderr, "error"],
  ]) {
    const orig = stream.write.bind(stream);
    let partial = "";
    stream.write = (chunk, ...rest) => {
      try {
        partial += Buffer.isBuffer(chunk)
          ? chunk.toString("utf8")
          : String(chunk);
        const parts = partial.split(/\r?\n/);
        partial = parts.pop().slice(-4000);
        for (const l of parts) if (l.trim()) push(level, l);
      } catch {
        /* el registro nunca debe romper al servidor */
      }
      return orig(chunk, ...rest);
    };
  }
}

/** Anota una línea propia (nivel info, warn o error). */
export const note = (level, text) => push(level, text);

export function getLogs({ level = "all", q = "", limit = 300 } = {}) {
  const rank = { info: 0, warn: 1, error: 2 };
  const min = level === "error" ? 2 : level === "warn" ? 1 : 0;
  const needle = String(q || "")
    .toLowerCase()
    .slice(0, 100);
  const out = lines.filter(
    (l) =>
      rank[l.level] >= min &&
      (!needle || l.text.toLowerCase().includes(needle)),
  );
  return out.slice(-Math.min(Math.max(Number(limit) || 300, 1), MAX)).reverse();
}
