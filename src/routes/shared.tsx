import { useMemo } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLibrary } from "@/hooks/useLibrary";
import { decodeShared } from "@/lib/share-playlist";
import { toSavedPlaylistSong } from "@/lib/saved-song";
import { usePlaybackStore } from "@/lib/store/playback";
import type { ShelfItem } from "@/lib/innertube/types";

export const Route = createFileRoute("/shared")({
  validateSearch: (s: Record<string, unknown>) => ({
    d: typeof s.d === "string" ? s.d : undefined,
  }),
  component: SharedPage,
});

const thumb = (id: string) => [
  { url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` },
];

function SharedPage() {
  const { d } = Route.useSearch();
  const navigate = useNavigate();
  const { createPlaylist } = useLibrary();
  const shared = useMemo(() => (d ? decodeShared(d) : null), [d]);

  if (!shared) {
    return (
      <div style={{ padding: 32 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700 }}>Enlace no válido</h1>
        <p style={{ marginTop: 8, opacity: 0.7 }}>
          Este enlace de lista está incompleto o dañado. Pide que te lo vuelvan
          a enviar.
        </p>
      </div>
    );
  }

  const items: ShelfItem[] = shared.songs.map((s) => ({
    kind: "song",
    id: s.id,
    title: s.title,
    subtitle: s.artist,
    artists: s.artist ? [{ name: s.artist }] : [],
    thumbnails: thumb(s.id),
  }));

  const save = async () => {
    const id = crypto.randomUUID();
    try {
      await createPlaylist({
        id,
        name: shared.name,
        browseId: null,
        isEditable: true,
        thumbnailUrl: thumb(shared.songs[0].id)[0].url,
        createdAt: new Date().toISOString(),
        songs: items.map((t, position) => ({
          ...toSavedPlaylistSong(t),
          position,
        })),
      });
      toast.success(`«${shared.name}» guardada en tu biblioteca`);
      void navigate({ to: "/library", search: { pl: id } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div style={{ padding: "32px 24px", maxWidth: 720 }}>
      <p
        style={{
          fontSize: 12,
          letterSpacing: ".12em",
          textTransform: "uppercase",
          opacity: 0.6,
        }}
      >
        Lista compartida
      </p>
      <h1 style={{ fontSize: 32, fontWeight: 800, margin: "4px 0 4px" }}>
        {shared.name}
      </h1>
      <p style={{ opacity: 0.7 }}>{shared.songs.length} canciones</p>
      <div style={{ display: "flex", gap: 8, margin: "16px 0 24px" }}>
        <Button
          onClick={() => usePlaybackStore.getState().playShelfItems(items, 0)}
        >
          <Play className="fill-current" /> Reproducir
        </Button>
        <Button variant="outline" onClick={() => void save()}>
          Guardar en mi biblioteca
        </Button>
      </div>
      <ol
        style={{ display: "grid", gap: 6, paddingLeft: 0, listStyle: "none" }}
      >
        {shared.songs.map((s, i) => (
          <li
            key={s.id + i}
            style={{ display: "flex", gap: 12, alignItems: "center" }}
          >
            <img
              src={thumb(s.id)[0].url}
              alt=""
              width={40}
              height={40}
              style={{ borderRadius: 4, objectFit: "cover" }}
            />
            <span>
              <b style={{ display: "block", fontWeight: 600 }}>{s.title}</b>
              <small style={{ opacity: 0.6 }}>{s.artist}</small>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
