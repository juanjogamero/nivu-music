import { usePlaybackSettings } from "@/lib/store/playback-settings";

export const AUTO_MIX_SECONDS = 8;

export const isAutoMix = (s: { crossfadeSec: number }) => s.crossfadeSec >= 6;

/** Mezcla automática estilo DJ: fundido largo entre canciones y volumen parejo. */
export function setAutoMix(on: boolean): void {
  const st = usePlaybackSettings.getState();
  st.setCrossfadeSec(on ? AUTO_MIX_SECONDS : 0);
  if (on) st.setNormalizeVolume(true);
}
