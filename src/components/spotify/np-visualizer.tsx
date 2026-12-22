import { useEffect, useRef } from "react";
import { audioTap } from "@/lib/audio-graph";
import { useNpUi } from "@/lib/store/np-ui";
import { usePlaybackStore } from "@/lib/store/playback";

const BARS = 40;

/** Barras que bailan con el audio, sobre la parte baja de la portada. */
export function NpVisualizer() {
  const on = useNpUi((s) => s.viz);
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!on || !canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let data: Uint8Array<ArrayBuffer> | null = null;
    const heights = new Float32Array(BARS);

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, canvas.clientWidth * dpr);
      canvas.height = Math.max(1, canvas.clientHeight * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const { width: w, height: h } = canvas;
      ctx.clearRect(0, 0, w, h);
      const analyser = audioTap.analyser;
      const playing = usePlaybackStore.getState().playing;
      if (analyser) {
        if (!data || data.length !== analyser.frequencyBinCount)
          data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
      }
      // Se reparten las frecuencias útiles (sin los agudos casi vacíos) entre las barras.
      const usable = data ? Math.floor(data.length * 0.75) : 0;
      const gap = w / BARS;
      const grad = ctx.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, "rgba(30,215,96,0.95)");
      grad.addColorStop(1, "rgba(255,255,255,0.85)");
      ctx.fillStyle = grad;
      for (let i = 0; i < BARS; i++) {
        let target = 0;
        if (data && playing && usable) {
          const from = Math.floor((i / BARS) ** 1.6 * usable);
          const to = Math.max(
            from + 1,
            Math.floor(((i + 1) / BARS) ** 1.6 * usable),
          );
          let sum = 0;
          for (let j = from; j < to; j++) sum += data[j];
          target = sum / (to - from) / 255;
        }
        // Sube rápido y baja suave.
        heights[i] +=
          (target - heights[i]) * (target > heights[i] ? 0.55 : 0.14);
        const bh = Math.max(3, heights[i] * h * 0.95);
        const bw = Math.max(2, gap * 0.62);
        const x = i * gap + (gap - bw) / 2;
        ctx.beginPath();
        ctx.roundRect(x, h - bh, bw, bh, bw / 2);
        ctx.fill();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [on]);

  if (!on) return null;
  return <canvas ref={ref} className="np-viz" aria-hidden />;
}
