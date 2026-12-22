/** "1.4 MB"-style human size. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

/** "3h ago"-style relative time from unix seconds; dates past a week. */
export function formatRelative(unixSecs: number): string {
  if (!unixSecs) return "";
  const diff = Math.max(0, Date.now() / 1000 - unixSecs);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  const d = new Date(unixSecs * 1000);
  return d.toLocaleDateString();
}

/** "Jul 11, 2026, 3:42 PM"-style absolute date + time from unix ms,
 *  localized to the user's system settings. */
export function formatDateTime(unixMs: number): string {
  return new Date(unixMs).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/** "3 minutes, 6 seconds" / "1 hour, 5 minutes" (lo que devuelve YouTube Music) → "3 min 6 s" / "1 h 5 min". */
export function esDuration(text?: string | null): string | undefined {
  if (!text) return undefined;
  if (!/\b(hours?|minutes?|seconds?)\b/i.test(text)) return text;
  return text
    .replace(/,/g, "")
    .replace(/\bhours?\b/gi, "h")
    .replace(/\bminutes?\b/gi, "min")
    .replace(/\bseconds?\b/gi, "s");
}
