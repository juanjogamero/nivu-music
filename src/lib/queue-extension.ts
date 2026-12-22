import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { fetchRadio, fetchWatchQueueContinuation } from "@/lib/innertube/radio";
import { usePlaybackStore } from "@/lib/store/playback";

/**
 * Mantiene la cola llena: drena la continuación de una lista mezclada en el
 * servidor y, al llegar al final, añade canciones de la radio automática.
 * Compartido por el motor de escritorio (audio-engine) y el web (youtube-engine).
 */
export function useQueueExtension() {
  // Auto-extend the queue with radio tracks when we're near the end, so
  // playback continues past the explicit queue.
  const autoRadio = usePlaybackStore((s) => s.autoRadio);
  const { qLen, qIndex, seedVideoId, radioEpoch } = usePlaybackStore(
    useShallow((s) => ({
      qLen: s.queue.length,
      qIndex: s.index,
      seedVideoId: s.index >= 0 ? s.queue[s.index]?.videoId : undefined,
      radioEpoch: s.radioEpoch,
    })),
  );

  // Drain a pending server-side shuffle continuation: when playback nears
  // the tail of the queue, pull the next ~50 tracks of the permutation and
  // append them. Deduped against the queue — once the permutation is
  // exhausted YTM starts repeating tracks, which is the signal to stop.
  const queueContinuation = usePlaybackStore((s) => s.queueContinuation);
  const continuationFetchingRef = useRef(false);
  useEffect(() => {
    if (!queueContinuation) return;
    if (qIndex < 0 || qLen === 0) return;
    // Only fetch once the playhead is close to the tail, so a freshly
    // built 50-track queue doesn't immediately drain its whole source.
    if (qLen - 1 - qIndex > 5) return;
    if (continuationFetchingRef.current) return;
    continuationFetchingRef.current = true;
    const token = queueContinuation;
    fetchWatchQueueContinuation(token)
      .then((page) => {
        const s = usePlaybackStore.getState();
        // Stale guard: the queue was replaced while the fetch was in flight.
        if (s.queueContinuation !== token) return;
        const seen = new Set(s.queue.map((t) => t.videoId));
        const fresh = page.tracks.filter((t) => !seen.has(t.id));
        if (fresh.length) s.appendToQueue(fresh);
        s.setQueueContinuation(
          fresh.length > 0 ? page.continuationToken : undefined,
        );
      })
      .catch(() => {
        // Fail open: drop the token so auto-radio (if on) can take over at
        // the end of the queue instead of wedging on a broken continuation.
        const s = usePlaybackStore.getState();
        if (s.queueContinuation === token) s.setQueueContinuation(undefined);
      })
      .finally(() => {
        continuationFetchingRef.current = false;
      });
  }, [queueContinuation, qIndex, qLen]);

  const radioFetchedForRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!autoRadio) return;
    // A pending shuffle continuation owns the tail; radio only takes over
    // once it's exhausted (the drain effect clears it).
    if (queueContinuation) return;
    if (qIndex < 0 || !seedVideoId) return;
    // Only fire when the current track is the last queued one.
    if (qIndex < qLen - 1) return;
    // One fetch per seed, unless the queue was cleared since: then the
    // same track is the tail again and gets a fresh batch.
    const seedKey = `${seedVideoId}#${radioEpoch}`;
    if (radioFetchedForRef.current === seedKey) return;
    radioFetchedForRef.current = seedKey;
    fetchRadio(seedVideoId)
      .then((tracks) => {
        // Guard against a stale fetch: the user may have replaced the queue
        // (playNow/setQueue) while the radio request was in flight. Only
        // append if this seed is still the current, last-in-queue track.
        const s = usePlaybackStore.getState();
        const cur = s.index >= 0 ? s.queue[s.index]?.videoId : undefined;
        if (cur !== seedVideoId || s.index < s.queue.length - 1) return;
        const inQueue = new Set(s.queue.map((t) => t.videoId));
        const rest = tracks.filter((t) => !inQueue.has(t.id));
        if (rest.length) s.appendToQueue(rest);
        // «Siguiente» se pulsó mientras llegaba la radio: avanzar ahora.
        if (s.advanceWhenRadio) {
          usePlaybackStore.setState({ advanceWhenRadio: false });
          if (rest.length) usePlaybackStore.getState().next();
        }
      })
      .catch(() => {
        // Allow a retry on transient failure.
        radioFetchedForRef.current = undefined;
        usePlaybackStore.setState({ advanceWhenRadio: false });
      });
  }, [autoRadio, queueContinuation, qIndex, qLen, seedVideoId, radioEpoch]);
}
