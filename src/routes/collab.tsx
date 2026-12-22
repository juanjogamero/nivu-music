import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useLibrary } from "@/hooks/useLibrary";
import { toSavedPlaylistSong } from "@/lib/saved-song";
import { fetchSearch } from "@/lib/innertube/search";
import type { ShelfItem } from "@/lib/innertube/types";
import { usePlaybackStore } from "@/lib/store/playback";
import {
  addSongs,
  COLLAB_URL,
  collabLink,
  deleteList,
  getList,
  removeSong,
  renameList,
  useCollab,
  type CollabSong,
} from "@/lib/collab";

export const Route = createFileRoute("/collab")({
  validateSearch: (s: Record<string, unknown>) => ({
    id: typeof s.id === "string" ? s.id : undefined,
  }),
  component: CollabPage,
});

const thumb = (id: string) => [
  { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` },
];
const toShelf = (s: CollabSong): ShelfItem => ({
  kind: "song",
  id: s.id,
  title: s.title,
  subtitle: s.artist,
  artists: s.artist ? [{ name: s.artist }] : [],
  thumbnails: thumb(s.id),
});

function CollabPage() {
  const { id } = Route.useSearch();
  return id ? <CollabList id={id} /> : <CollabHome />;
}

function CollabHome() {
  const lists = useCollab((s) => s.lists);
  const entries = Object.entries(lists).sort((a, b) => b[1].ts - a[1].ts);
  return (
    <div className="sp-stats px-6 pb-8 pt-3">
      <h1 className="text-3xl font-bold tracking-tight">
        Listas colaborativas
      </h1>
      <p className="sp-stats-sub">
        Crea una desde cualquiera de tus playlists (icono de personas) y
        comparte el enlace: quien lo abra podrá añadir canciones sin cuenta.
      </p>
      {!COLLAB_URL && (
        <p className="sp-stats-empty">
          Esta función no está activada en esta instalación.
        </p>
      )}
      {entries.length === 0 ? (
        <p className="sp-stats-empty">Aún no tienes ninguna.</p>
      ) : (
        <ol className="sp-dl-list">
          {entries.map(([id, k]) => (
            <li key={id}>
              <Link to="/collab" search={{ id }} className="sp-dl-row">
                <span>
                  <b>{k.name}</b>
                  <small>
                    {k.key ? "Creada por ti" : "Abierta por enlace"}
                  </small>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function CollabList({ id }: { id: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { createPlaylist } = useLibrary();
  const known = useCollab((s) => s.lists[id]);
  const key = known?.key;
  const { data, error, isLoading } = useQuery({
    queryKey: ["collab", id],
    queryFn: () => getList(id),
    refetchInterval: 15_000,
    retry: false,
  });

  useEffect(() => {
    if (data) useCollab.getState().remember(id, { name: data.name });
  }, [data, id]);

  const set = (l: Awaited<ReturnType<typeof getList>>) =>
    qc.setQueryData(["collab", id], l);
  const add = useMutation({
    mutationFn: (s: CollabSong) => addSongs(id, [s]),
    onSuccess: (l) => {
      set(l);
      toast.success("Añadida a la lista");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (song: string) => removeSong(id, song, key!),
    onSuccess: set,
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) return <p className="px-6 pt-6">Cargando lista…</p>;
  if (error || !data) {
    return (
      <div className="px-6 pt-6">
        <h1 className="text-2xl font-bold">No se pudo abrir la lista</h1>
        <p className="sp-stats-sub">
          {(error as Error | null)?.message ?? "Enlace no válido"}
        </p>
      </div>
    );
  }

  const items = data.songs.map(toShelf);
  const inList = new Set(data.songs.map((s) => s.id));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(collabLink(id));
      toast.success("Enlace copiado");
    } catch {
      window.prompt("Copia este enlace:", collabLink(id));
    }
  };
  const save = async () => {
    const pid = crypto.randomUUID();
    try {
      await createPlaylist({
        id: pid,
        name: data.name,
        browseId: null,
        isEditable: true,
        thumbnailUrl: data.songs[0] ? thumb(data.songs[0].id)[0].url : null,
        createdAt: new Date().toISOString(),
        songs: items.map((t, position) => ({
          ...toSavedPlaylistSong(t),
          position,
        })),
      });
      toast.success(`«${data.name}» guardada en tu biblioteca (copia de hoy)`);
      void navigate({ to: "/library", search: { pl: pid } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="sp-stats px-6 pb-8 pt-3">
      <small className="sp-stats-sub">
        Lista colaborativa · {data.songs.length} canciones
      </small>
      <h1 className="text-3xl font-bold tracking-tight">{data.name}</h1>
      <div className="sp-stats-chips" style={{ marginTop: 12 }}>
        <button
          type="button"
          className="sp-chip is-on"
          disabled={!items.length}
          onClick={() => usePlaybackStore.getState().playShelfItems(items, 0)}
        >
          <Play /> Reproducir
        </button>
        <button type="button" className="sp-chip" onClick={() => void copy()}>
          <Link2 /> Copiar enlace
        </button>
        <button
          type="button"
          className="sp-chip"
          disabled={!items.length}
          onClick={() => void save()}
        >
          Guardar copia
        </button>
        {key && (
          <>
            <button
              type="button"
              className="sp-chip"
              onClick={() => {
                const n = window
                  .prompt("Nuevo nombre de la lista", data.name)
                  ?.trim();
                if (n)
                  void renameList(id, n, key)
                    .then(set)
                    .catch((e: Error) => toast.error(e.message));
              }}
            >
              Renombrar
            </button>
            <button
              type="button"
              className="sp-chip"
              onClick={() => {
                if (
                  !window.confirm(
                    "¿Borrar la lista para todos? No se puede deshacer.",
                  )
                )
                  return;
                void deleteList(id, key)
                  .then(() => {
                    useCollab.getState().forget(id);
                    void navigate({ to: "/collab", search: { id: undefined } });
                  })
                  .catch((e: Error) => toast.error(e.message));
              }}
            >
              Borrar lista
            </button>
          </>
        )}
      </div>

      <AddSongs
        inList={inList}
        onAdd={(s) => add.mutate(s)}
        busy={add.isPending}
      />

      <ol className="sp-dl-list">
        {data.songs.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              className="sp-dl-row"
              onClick={() =>
                usePlaybackStore.getState().playShelfItems(items, i)
              }
            >
              <img src={thumb(s.id)[0].url} alt="" />
              <span>
                <b>{s.title}</b>
                <small>{s.artist}</small>
              </span>
            </button>
            {key && (
              <button
                type="button"
                className="sp-ic"
                title="Quitar de la lista"
                aria-label={`Quitar ${s.title}`}
                onClick={() => remove.mutate(s.id)}
              >
                <Trash2 />
              </button>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function AddSongs({
  inList,
  onAdd,
  busy,
}: {
  inList: Set<string>;
  onAdd: (s: CollabSong) => void;
  busy: boolean;
}) {
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDq(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data } = useQuery({
    queryKey: ["search", dq, "songs"],
    queryFn: () => fetchSearch(dq, "songs"),
    enabled: dq.length > 1,
    staleTime: 30_000,
  });
  const songs = (data?.shelves.flatMap((s) => s.items) ?? [])
    .filter((i) => i.kind === "song")
    .slice(0, 6);
  return (
    <section>
      <h2>Añadir canciones</h2>
      <input
        className="sp-collab-input"
        type="search"
        placeholder="Busca una canción para añadirla…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="Buscar canciones para añadir"
      />
      {songs.length > 0 && (
        <ol className="sp-dl-list">
          {songs.map((s) => (
            <li key={s.id}>
              <span className="sp-dl-row">
                <img src={thumb(s.id)[0].url} alt="" />
                <span>
                  <b>{s.title}</b>
                  <small>{s.artists?.map((a) => a.name).join(", ")}</small>
                </span>
              </span>
              <button
                type="button"
                className="sp-ic"
                disabled={busy || inList.has(s.id)}
                title={
                  inList.has(s.id) ? "Ya está en la lista" : "Añadir a la lista"
                }
                aria-label={`Añadir ${s.title}`}
                onClick={() =>
                  onAdd({
                    id: s.id,
                    title: s.title,
                    artist: s.artists?.[0]?.name ?? "",
                  })
                }
              >
                <Plus />
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
