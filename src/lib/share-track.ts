import { toast } from "sonner";
import type { QueueTrack } from "@/lib/store/playback";
import { bestThumb } from "@/lib/use-art-color";

const SITE = "https://nivu-music.pages.dev";

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max)
    t = t.slice(0, -1);
  return t + "…";
}

/** Dibuja una tarjeta 1080×1350 con la portada, el título y el artista. */
export async function makeShareCard(track: QueueTrack): Promise<Blob | null> {
  const W = 1080;
  const H = 1350;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const url = bestThumb(track.thumbnails);
  const img = url ? await loadImage(url) : null;

  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#1b5e3a");
  g.addColorStop(1, "#08110c");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  if (img) {
    ctx.save();
    ctx.filter = "blur(60px) saturate(1.4)";
    ctx.globalAlpha = 0.7;
    ctx.drawImage(img, -150, -150, W + 300, H + 300);
    ctx.restore();
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(140, 190, 800, 800, 36);
    ctx.clip();
    const s = Math.max(800 / img.width, 800 / img.height);
    const w = img.width * s;
    const h = img.height * s;
    ctx.drawImage(img, 140 + (800 - w) / 2, 190 + (800 - h) / 2, w, h);
    ctx.restore();
  }
  ctx.fillStyle = "#1ed760";
  ctx.font = "700 36px system-ui, sans-serif";
  ctx.fillText("ESCUCHANDO AHORA", 140, 130);
  ctx.fillStyle = "#fff";
  ctx.font = "800 68px system-ui, sans-serif";
  ctx.fillText(fit(ctx, track.title, 800), 140, 1090);
  ctx.fillStyle = "rgba(255,255,255,0.78)";
  ctx.font = "500 44px system-ui, sans-serif";
  const artist =
    track.artists?.map((a) => a.name).join(", ") || track.subtitle || "";
  ctx.fillText(fit(ctx, artist, 800), 140, 1160);
  ctx.fillStyle = "#fff";
  ctx.font = "800 44px system-ui, sans-serif";
  ctx.fillText("NIVU", 140, 1275);
  ctx.fillStyle = "#1ed760";
  ctx.fillText("Music", 262, 1275);
  try {
    return await new Promise((res) => c.toBlob(res, "image/png"));
  } catch {
    return null; // lienzo «contaminado» por una portada sin CORS
  }
}

/** Comparte la canción actual: tarjeta de imagen + texto (WhatsApp, etc.). */
export async function shareTrack(track: QueueTrack): Promise<void> {
  const artist = track.artists?.map((a) => a.name).join(", ") || "";
  const text = `Estoy escuchando «${track.title}»${artist ? ` de ${artist}` : ""} en NIVU Music`;
  const blob = await makeShareCard(track);
  const file = blob
    ? new File([blob], "nivu-escuchando.png", { type: "image/png" })
    : null;
  try {
    if (file && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text, title: "NIVU Music" });
      return;
    }
    if (navigator.share) {
      await navigator.share({ text, url: SITE, title: "NIVU Music" });
      return;
    }
  } catch (e) {
    if ((e as DOMException).name === "AbortError") return;
  }
  // Sin menú de compartir (ordenador): descargar la tarjeta y abrir WhatsApp Web con el texto.
  if (blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "nivu-escuchando.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  window.open(
    `https://wa.me/?text=${encodeURIComponent(text + " " + SITE)}`,
    "_blank",
    "noopener",
  );
  toast.message(
    blob ? "Tarjeta guardada; adjúntala en WhatsApp" : "Abriendo WhatsApp",
  );
}
