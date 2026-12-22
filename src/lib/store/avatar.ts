import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "./safe-storage";

export const AVATAR_COLORS = [
  "#1ed760",
  "#3d91f4",
  "#a96bff",
  "#ff6b9d",
  "#ff8a3d",
  "#f5c518",
  "#2dd4bf",
  "#e5484d",
];
export const AVATAR_EMOJIS = [
  "",
  "🎧",
  "🎸",
  "🎹",
  "🔥",
  "🌙",
  "⚡",
  "🌴",
  "🦊",
];

export type AvatarStyle = { color: string; emoji: string };

/** Color y emoji del avatar de cada perfil, guardados en este dispositivo. */
type State = {
  byUid: Record<string, AvatarStyle>;
  set: (uid: string, patch: Partial<AvatarStyle>) => void;
};

export const useAvatarStore = create<State>()(
  persist(
    (set) => ({
      byUid: {},
      set: (uid, patch) =>
        set((s) => ({
          byUid: {
            ...s.byUid,
            [uid]: {
              color: AVATAR_COLORS[0],
              emoji: "",
              ...s.byUid[uid],
              ...patch,
            },
          },
        })),
    }),
    { name: "nivu-avatar", storage: createJSONStorage(() => safeLocalStorage) },
  ),
);

export function useAvatarStyle(uid: string | undefined): AvatarStyle {
  const style = useAvatarStore((s) => (uid ? s.byUid[uid] : undefined));
  return style ?? { color: AVATAR_COLORS[0], emoji: "" };
}
