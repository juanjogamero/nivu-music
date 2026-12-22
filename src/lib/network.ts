type NetInfo = { type?: string; saveData?: boolean };

/** ¿Hay wifi (o cable)? Si el navegador no lo dice (iPhone), se asume que sí. */
export function onWifi(): boolean {
  const c = (navigator as unknown as { connection?: NetInfo }).connection;
  if (!c) return true;
  if (c.saveData) return false;
  if (!c.type || c.type === "unknown" || c.type === "other") return true;
  return c.type === "wifi" || c.type === "ethernet";
}
