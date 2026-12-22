import { useEffect, useState } from "react";

const cache = new Map<string, string>();

/** Color estable derivado de un texto, para cuando la imagen no deja leer sus píxeles. */
function hashColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 45% 32%)`;
}

/** Oscurece y satura ligeramente para que el texto blanco siempre se lea encima. */
function tune(r: number, g: number, b: number): string {
  const max = Math.max(r, g, b);
  const k = max > 150 ? 150 / max : 1;
  return `rgb(${Math.round(r * k)} ${Math.round(g * k)} ${Math.round(b * k)})`;
}

function sample(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.decoding = "async";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 12;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, 12, 12);
        const d = ctx.getImageData(0, 0, 12, 12).data;
        // Media ponderada por saturación: evita que fondos grises o negros
        // apaguen el color protagonista de la portada.
        let r = 0,
          g = 0,
          b = 0,
          w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]);
          const mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const weight = 1 + (mx - mn) / 16 + (mx > 30 ? 1 : 0);
          r += d[i] * weight;
          g += d[i + 1] * weight;
          b += d[i + 2] * weight;
          w += weight;
        }
        resolve(tune(r / w, g / w, b / w));
      } catch {
        resolve(null); // lienzo "contaminado" (sin CORS)
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Color dominante de una portada (con caché); mientras carga, uno derivado del título. */
export function useArtColor(url: string | undefined, seed = ""): string {
  const fallback = hashColor(seed || url || "nivu");
  const [color, setColor] = useState(() => (url && cache.get(url)) || fallback);
  useEffect(() => {
    if (!url) {
      setColor(fallback);
      return;
    }
    const hit = cache.get(url);
    if (hit) {
      setColor(hit);
      return;
    }
    let alive = true;
    void sample(url).then((c) => {
      const value = c ?? fallback;
      cache.set(url, value);
      if (alive) setColor(value);
    });
    return () => {
      alive = false;
    };
  }, [url, fallback]);
  return color;
}

/** La miniatura más grande de una lista de YouTube. */
export function bestThumb(
  thumbs: { url: string; width?: number }[] | undefined,
): string | undefined {
  if (!thumbs?.length) return undefined;
  return [...thumbs].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0].url;
}
