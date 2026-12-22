import { useEffect } from "react";
import { streamUrlFor } from "@/lib/stream";
import { resolveStreamId, useTrackSourceStore } from "@/lib/store/track-source";
import { usePlaybackStore } from "@/lib/store/playback";
import { useDjStore, type DeckId } from "@/lib/store/dj";
import {
  clamp,
  crossfaderGains,
  eqKnobToDb,
  filterKnobToBiquad,
  nudgePosition,
} from "@/lib/dj-math";

type DeckAudioNodes = {
  el: HTMLAudioElement;
  low: BiquadFilterNode;
  mid: BiquadFilterNode;
  high: BiquadFilterNode;
  sweep: BiquadFilterNode;
  channelGain: GainNode;
  crossfadeGain: GainNode;
  analyser: AnalyserNode;
  analyserData: Uint8Array<ArrayBuffer>;
};

class DjAudioController {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private decks: Record<DeckId, DeckAudioNodes> | null = null;
  private loadTokens: Record<DeckId, number> = { A: 0, B: 0 };
  private loadedVideoIds: Record<DeckId, string | null> = { A: null, B: null };
  private autoFadeTimer: number | null = null;
  private meterRaf: number | null = null;

  private ensureInit(): Record<DeckId, DeckAudioNodes> | null {
    if (this.decks) return this.decks;
    if (typeof AudioContext === "undefined" || typeof Audio === "undefined") {
      return null;
    }

    const ctx = new AudioContext({ latencyHint: "interactive" });
    const masterGain = ctx.createGain();
    masterGain.gain.value = useDjStore.getState().masterVolume;
    masterGain.connect(ctx.destination);

    const buildDeck = (deckId: DeckId): DeckAudioNodes => {
      const el = new Audio();
      el.preload = "auto";
      el.crossOrigin = "anonymous";

      const source = ctx.createMediaElementSource(el);
      const low = ctx.createBiquadFilter();
      low.type = "lowshelf";
      low.frequency.value = 250;

      const mid = ctx.createBiquadFilter();
      mid.type = "peaking";
      mid.frequency.value = 1000;
      mid.Q.value = 1.0;

      const high = ctx.createBiquadFilter();
      high.type = "highshelf";
      high.frequency.value = 4000;

      const sweep = ctx.createBiquadFilter();
      sweep.type = "allpass";
      sweep.frequency.value = 1000;

      const channelGain = ctx.createGain();
      const crossfadeGain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;

      source.connect(low);
      low.connect(mid);
      mid.connect(high);
      high.connect(sweep);
      sweep.connect(channelGain);
      channelGain.connect(crossfadeGain);
      crossfadeGain.connect(analyser);
      analyser.connect(masterGain);

      el.addEventListener("timeupdate", () => {
        const st = useDjStore.getState();
        const deck = st.decks[deckId];
        if (
          deck.loop.active &&
          deck.loop.end > deck.loop.start + 0.15 &&
          el.currentTime >= deck.loop.end
        ) {
          el.currentTime = deck.loop.start;
        }
        st.setDeckPosition(deckId, el.currentTime);
      });

      el.addEventListener("durationchange", () => {
        if (Number.isFinite(el.duration) && el.duration > 0) {
          useDjStore.getState().setDeckDuration(deckId, el.duration);
        }
      });

      el.addEventListener("playing", () => {
        useDjStore.getState().setDeckStatus(deckId, "ready");
      });

      el.addEventListener("ended", () => {
        const st = useDjStore.getState();
        const deck = st.decks[deckId];
        if (deck.loop.active && deck.loop.end > deck.loop.start + 0.15) {
          el.currentTime = deck.loop.start;
          void el.play().catch(() => {});
          return;
        }
        st.setDeckPlaying(deckId, false);
      });

      el.addEventListener("error", () => {
        if (!el.src) return;
        const msg = el.error?.message || "No se pudo cargar el audio";
        useDjStore.getState().setDeckStatus(deckId, "error", msg);
        useDjStore.getState().setDeckPlaying(deckId, false);
      });

      return {
        el,
        low,
        mid,
        high,
        sweep,
        channelGain,
        crossfadeGain,
        analyser,
        analyserData: new Uint8Array(
          new ArrayBuffer(analyser.frequencyBinCount),
        ),
      };
    };

    this.ctx = ctx;
    this.masterGain = masterGain;
    this.decks = {
      A: buildDeck("A"),
      B: buildDeck("B"),
    };
    this.syncMixerParams();
    this.startMeterLoop();
    return this.decks;
  }

  private startMeterLoop(): void {
    if (this.meterRaf !== null) return;
    const tick = () => {
      if (!this.decks) {
        this.meterRaf = null;
        return;
      }
      const st = useDjStore.getState();
      for (const id of ["A", "B"] as const) {
        const d = st.decks[id];
        const nodes = this.decks[id];
        if (d.playing) {
          nodes.analyser.getByteTimeDomainData(nodes.analyserData);
          let sumSq = 0;
          for (let i = 0; i < nodes.analyserData.length; i++) {
            const norm = (nodes.analyserData[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.min(
            1,
            Math.sqrt(sumSq / nodes.analyserData.length) * 2.4,
          );
          if (Math.abs(rms - d.level) > 0.015) {
            st.setDeckLevel(id, rms);
          }
        } else if (d.level !== 0) {
          st.setDeckLevel(id, 0);
        }
      }
      this.meterRaf = window.requestAnimationFrame(tick);
    };
    this.meterRaf = window.requestAnimationFrame(tick);
  }

  syncTrack(deckId: DeckId, rawVideoId: string | null): void {
    const byVideoId = useTrackSourceStore.getState().byVideoId;
    const streamVideoId = rawVideoId
      ? resolveStreamId(rawVideoId, byVideoId)
      : null;

    if (this.loadedVideoIds[deckId] === streamVideoId) return;
    this.loadedVideoIds[deckId] = streamVideoId;

    if (!streamVideoId) {
      const existing = this.decks?.[deckId];
      if (existing) {
        existing.el.pause();
        existing.el.removeAttribute("src");
        existing.el.load();
      }
      return;
    }

    const decks = this.ensureInit();
    if (!decks) return;
    const nodes = decks[deckId];
    const token = ++this.loadTokens[deckId];

    nodes.el.pause();
    nodes.el.removeAttribute("src");
    useDjStore.getState().setDeckStatus(deckId, "loading");

    streamUrlFor(streamVideoId)
      .then((src) => {
        if (token !== this.loadTokens[deckId]) return;
        nodes.el.src = src;
        nodes.el.load();
        const st = useDjStore.getState().decks[deckId];
        this.applyDeckPlaybackRate(nodes.el, st.rate, st.preservesPitch);
        useDjStore.getState().setDeckStatus(deckId, "ready");
        if (st.playing) {
          this.resumeContext();
          void nodes.el.play().catch((err) => {
            if (err?.name === "AbortError") return;
            useDjStore
              .getState()
              .setDeckStatus(deckId, "error", err?.message ?? String(err));
          });
        }
      })
      .catch((err: Error) => {
        if (token !== this.loadTokens[deckId]) return;
        useDjStore.getState().setDeckStatus(deckId, "error", err.message);
        useDjStore.getState().setDeckPlaying(deckId, false);
      });
  }

  private resumeContext(): void {
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
  }

  private applyDeckPlaybackRate(
    el: HTMLAudioElement,
    rate: number,
    preservesPitch: boolean,
  ): void {
    el.playbackRate = clamp(rate, 0.75, 1.25);
    const pitchCapable = el as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    if ("preservesPitch" in pitchCapable) {
      pitchCapable.preservesPitch = preservesPitch;
    }
    if ("webkitPreservesPitch" in pitchCapable) {
      pitchCapable.webkitPreservesPitch = preservesPitch;
    }
  }

  syncMixerParams(): void {
    if (!this.decks || !this.ctx || !this.masterGain) return;
    const st = useDjStore.getState();
    const now = this.ctx.currentTime;
    const { gainA, gainB } = crossfaderGains(st.crossfader);
    const cfMap: Record<DeckId, number> = { A: gainA, B: gainB };

    this.masterGain.gain.setTargetAtTime(st.masterVolume ** 2, now, 0.015);

    for (const id of ["A", "B"] as const) {
      const d = st.decks[id];
      const n = this.decks[id];

      n.low.gain.setTargetAtTime(eqKnobToDb(d.eq.low), now, 0.02);
      n.mid.gain.setTargetAtTime(eqKnobToDb(d.eq.mid), now, 0.02);
      n.high.gain.setTargetAtTime(eqKnobToDb(d.eq.high), now, 0.02);

      const f = filterKnobToBiquad(d.filter);
      if (n.sweep.type !== f.type) n.sweep.type = f.type;
      n.sweep.frequency.setTargetAtTime(f.frequency, now, 0.02);
      n.sweep.Q.setTargetAtTime(f.q, now, 0.02);

      const vol = d.muted ? 0 : d.volume ** 2;
      n.channelGain.gain.setTargetAtTime(vol, now, 0.015);
      n.crossfadeGain.gain.setTargetAtTime(cfMap[id], now, 0.015);

      this.applyDeckPlaybackRate(n.el, d.rate, d.preservesPitch);

      if (d.track && n.el.src) {
        if (d.playing && n.el.paused) {
          this.resumeContext();
          void n.el.play().catch((err) => {
            if (err?.name === "AbortError") return;
            useDjStore
              .getState()
              .setDeckStatus(id, "error", err?.message ?? String(err));
          });
        } else if (!d.playing && !n.el.paused) {
          n.el.pause();
        }
      }
    }
  }

  seek(deckId: DeckId, seconds: number): void {
    const nodes = this.decks?.[deckId];
    const st = useDjStore.getState();
    const dur = st.decks[deckId].duration;
    const clamped = clamp(seconds, 0, dur > 0 ? dur : Infinity);
    st.setDeckPosition(deckId, clamped);
    if (nodes && nodes.el.readyState >= HTMLMediaElement.HAVE_METADATA) {
      try {
        nodes.el.currentTime = clamped;
      } catch {
        /* ignore seek error while buffering */
      }
    }
  }

  nudge(deckId: DeckId, deltaSec: number): void {
    const nodes = this.decks?.[deckId];
    const st = useDjStore.getState();
    const deck = st.decks[deckId];
    const current = nodes ? nodes.el.currentTime : deck.position;
    const target = nudgePosition(current, deltaSec, deck.duration);
    this.seek(deckId, target);
  }

  jumpToCue(deckId: DeckId): void {
    const st = useDjStore.getState();
    const cue = st.decks[deckId].cuePoint;
    st.setDeckPlaying(deckId, false);
    this.seek(deckId, cue);
  }

  setCueHere(deckId: DeckId): void {
    const nodes = this.decks?.[deckId];
    const pos = nodes
      ? nodes.el.currentTime
      : useDjStore.getState().decks[deckId].position;
    useDjStore.getState().setDeckCuePoint(deckId, pos);
  }

  toggleAutoLoop(deckId: DeckId, lengthSec = 8): void {
    const st = useDjStore.getState();
    const deck = st.decks[deckId];
    if (!deck.track) return;
    if (deck.loop.active) {
      st.setDeckLoop(deckId, { active: false });
      return;
    }
    const nodes = this.decks?.[deckId];
    const start = nodes ? nodes.el.currentTime : deck.position;
    const maxEnd = deck.duration > 0 ? deck.duration : start + lengthSec;
    const end = Math.min(maxEnd, start + lengthSec);
    if (end - start < 0.5) return;
    st.setDeckLoop(deckId, { active: true, start, end });
  }

  cancelAutoCrossfade(): void {
    if (this.autoFadeTimer !== null) {
      window.clearInterval(this.autoFadeTimer);
      this.autoFadeTimer = null;
      useDjStore.getState().setAutoFading(false);
    }
  }

  autoCrossfadeTo(target: number, durationMs = 4000): void {
    this.cancelAutoCrossfade();
    const st = useDjStore.getState();
    const from = st.crossfader;
    const to = clamp(target, 0, 1);
    if (Math.abs(to - from) < 0.01) {
      st.setCrossfader(to);
      return;
    }

    // Start the incoming deck automatically if it has a track loaded and paused.
    if (to > 0.6 && st.decks.B.track && !st.decks.B.playing) {
      st.setDeckPlaying("B", true);
    } else if (to < 0.4 && st.decks.A.track && !st.decks.A.playing) {
      st.setDeckPlaying("A", true);
    }

    st.setAutoFading(true);
    const started = performance.now();
    this.autoFadeTimer = window.setInterval(() => {
      const progress = Math.min(1, (performance.now() - started) / durationMs);
      const eased = 0.5 - 0.5 * Math.cos(progress * Math.PI);
      useDjStore.getState().setCrossfader(from + (to - from) * eased);
      if (progress >= 1) {
        this.cancelAutoCrossfade();
      }
    }, 30);
  }

  stopAll(): void {
    this.cancelAutoCrossfade();
    const st = useDjStore.getState();
    if (st.decks.A.playing) st.setDeckPlaying("A", false);
    if (st.decks.B.playing) st.setDeckPlaying("B", false);
  }

  dispose(): void {
    this.cancelAutoCrossfade();
    if (this.meterRaf !== null) {
      window.cancelAnimationFrame(this.meterRaf);
      this.meterRaf = null;
    }
    if (this.decks) {
      for (const id of ["A", "B"] as const) {
        this.decks[id].el.pause();
        this.decks[id].el.src = "";
      }
      this.decks = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.loadedVideoIds = { A: null, B: null };
  }
}

export const djEngine = new DjAudioController();

/**
 * Mount once in AppShell so DJ decks keep playing even while browsing Search
 * or Library to pick the next track for a mashup.
 */
export function useDjEngine(): void {
  const trackAId = useDjStore((s) => s.decks.A.track?.videoId ?? null);
  const trackBId = useDjStore((s) => s.decks.B.track?.videoId ?? null);
  const playingA = useDjStore((s) => s.decks.A.playing);
  const playingB = useDjStore((s) => s.decks.B.playing);
  const mainPlaying = usePlaybackStore((s) => s.playing);

  useEffect(() => {
    djEngine.syncTrack("A", trackAId);
  }, [trackAId]);

  useEffect(() => {
    djEngine.syncTrack("B", trackBId);
  }, [trackBId]);

  // Pause main player when a DJ deck starts playing so streams never overlap.
  useEffect(() => {
    if (playingA || playingB) {
      const main = usePlaybackStore.getState();
      if (main.playing) main.setPlaying(false);
    }
  }, [playingA, playingB]);

  // Pause DJ decks if the user starts playback on the main player.
  useEffect(() => {
    if (mainPlaying) {
      djEngine.stopAll();
    }
  }, [mainPlaying]);

  useEffect(() => {
    djEngine.syncMixerParams();
    return useDjStore.subscribe(() => {
      djEngine.syncMixerParams();
    });
  }, []);

  useEffect(() => {
    return () => {
      djEngine.dispose();
    };
  }, []);
}
