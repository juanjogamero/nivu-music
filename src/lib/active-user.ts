/** Usuario activo, para que el almacén local de la web guarde cada biblioteca aparte. */
let activeUid = "";
const listeners = new Set<(uid: string) => void>();

export const getActiveUid = () => activeUid;

export function setActiveUid(uid: string): void {
  if (uid === activeUid) return;
  activeUid = uid;
  for (const fn of listeners) fn(uid);
}

export function onActiveUidChange(fn: (uid: string) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
