import {
  AlertCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Disc3Icon,
  Loader2Icon,
  PauseIcon,
  PlayIcon,
  RepeatIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { formatTime } from "@/components/layout/player-bar";
import { djEngine } from "@/lib/dj-engine";
import { useDjStore, type DeckId } from "@/lib/store/dj";
import { cn } from "@/lib/utils";

type DjDeckProps = {
  deckId: DeckId;
  activeTarget: boolean;
  onSelectTarget: () => void;
};

export function DjDeck({
  deckId,
  activeTarget,
  onSelectTarget,
}: DjDeckProps) {
  const deck = useDjStore((s) => s.decks[deckId]);
  const toggleDeck = useDjStore((s) => s.toggleDeck);
  const unloadDeck = useDjStore((s) => s.unloadDeck);
  const setDeckRate = useDjStore((s) => s.setDeckRate);
  const setDeckPreservesPitch = useDjStore((s) => s.setDeckPreservesPitch);

  const isA = deckId === "A";
  const accentText = isA ? "text-primary" : "text-[#d4823c]";
  const accentBorder = isA
    ? activeTarget
      ? "border-primary/60 shadow-[0_0_24px_-10px_rgba(201,168,76,0.45)]"
      : "border-primary/25"
    : activeTarget
      ? "border-[#d4823c]/65 shadow-[0_0_24px_-10px_rgba(212,130,60,0.45)]"
      : "border-[#d4823c]/25";
  const accentBg = isA ? "bg-primary/15 text-primary" : "bg-[#d4823c]/15 text-[#d4823c]";
  const progressColor = isA ? "bg-primary" : "bg-[#d4823c]";

  const track = deck.track;
  const coverUrl = track?.thumbnails[track.thumbnails.length - 1]?.url;
  const artistLabel =
    track?.artists?.map((a) => a.name).join(", ") ||
    track?.subtitle ||
    "Sin artista";

  const duration = deck.duration > 0 ? deck.duration : (track?.duration ?? 0);
  const cuePct =
    duration > 0 ? Math.min(100, Math.max(0, (deck.cuePoint / duration) * 100)) : 0;
  const loopStartPct =
    deck.loop.active && duration > 0
      ? Math.min(100, Math.max(0, (deck.loop.start / duration) * 100))
      : 0;
  const loopWidthPct =
    deck.loop.active && duration > 0
      ? Math.min(
          100 - loopStartPct,
          Math.max(0, ((deck.loop.end - deck.loop.start) / duration) * 100),
        )
      : 0;

  return (
    <section
      className={cn(
        "flex flex-col gap-3 rounded-2xl border bg-glass1 p-4 backdrop-blur-xl transition-colors",
        accentBorder,
      )}
    >
      {/* Deck header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSelectTarget}
            className={cn(
              "cursor-pointer rounded-md px-2.5 py-1 text-xs font-bold tracking-wider uppercase transition-all",
              accentBg,
              activeTarget && "ring-1 ring-current",
            )}
            title="Seleccionar este deck como destino al elegir canciones abajo"
          >
            Deck {deckId}
          </button>

          {deck.status === "loading" && (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Loader2Icon className="size-3 animate-spin" />
              Cargando…
            </span>
          )}
          {deck.status === "error" && (
            <span
              className="inline-flex items-center gap-1 text-xs text-destructive"
              title={deck.error}
            >
              <AlertCircleIcon className="size-3" />
              Error
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={onSelectTarget}
          >
            Elegir canción
          </Button>
          {track && (
            <Button
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground hover:text-foreground"
              aria-label={`Vaciar Deck ${deckId}`}
              onClick={() => unloadDeck(deckId)}
            >
              <XIcon className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Platter + Track info */}
      <div className="flex items-center gap-3.5">
        <div className="relative flex size-20 shrink-0 items-center justify-center">
          <div
            className={cn(
              "relative size-20 overflow-hidden rounded-full border-2 border-white/15 bg-black/70 shadow-inner",
              deck.playing && "animate-spin",
            )}
            style={
              deck.playing
                ? { animationDuration: `${(6 / deck.rate).toFixed(2)}s` }
                : undefined
            }
          >
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={track?.title ?? `Deck ${deckId}`}
                className="size-full object-cover opacity-90"
              />
            ) : (
              <div className="flex size-full items-center justify-center bg-muted/40">
                <Disc3Icon className={cn("size-8 opacity-60", accentText)} />
              </div>
            )}
            {/* Vinyl grooves & center spindle */}
            <div className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-white/15" />
            <div className="pointer-events-none absolute inset-1/3 rounded-full border border-white/25 bg-background/90" />
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {track ? (
            <>
              <p className="truncate text-sm font-semibold text-foreground">
                {track.title}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {artistLabel}
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-muted-foreground">
                Deck vacío
              </p>
              <p className="text-xs text-muted-foreground/75">
                Elige una canción abajo para cargar en Deck {deckId}
              </p>
            </>
          )}

          {/* Live VU meter bar */}
          <div className="mt-1 flex items-center gap-2">
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Nivel
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
              <div
                className={cn("h-full rounded-full transition-[width] duration-75", progressColor)}
                style={{ width: `${Math.round(deck.level * 100)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Waveform / Scrub timeline */}
      <div className="flex flex-col gap-1.5">
        <div className="relative flex h-6 items-center">
          {/* Loop highlight overlay */}
          {deck.loop.active && loopWidthPct > 0 && (
            <div
              aria-hidden
              className={cn(
                "pointer-events-none absolute top-1 bottom-1 z-10 rounded-sm opacity-30",
                progressColor,
              )}
              style={{
                left: `${loopStartPct}%`,
                width: `${loopWidthPct}%`,
              }}
            />
          )}
          {/* Cue marker */}
          {track && deck.cuePoint > 0 && (
            <div
              aria-hidden
              title={`Cue: ${formatTime(deck.cuePoint)}`}
              className="pointer-events-none absolute top-0.5 bottom-0.5 z-20 w-0.5 bg-white/80"
              style={{ left: `${cuePct}%` }}
            />
          )}
          <Slider
            aria-label={`Posición Deck ${deckId}`}
            disabled={!track || duration <= 0}
            min={0}
            max={duration > 0 ? duration : 100}
            step={0.1}
            value={[Math.min(deck.position, duration > 0 ? duration : 100)]}
            onValueChange={([v]) => djEngine.seek(deckId, v)}
          />
        </div>

        <div className="flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
          <span>{formatTime(deck.position)}</span>
          <span>
            -{formatTime(Math.max(0, duration - deck.position))} /{" "}
            {formatTime(duration)}
          </span>
        </div>
      </div>

      {/* Transport + Cue + Nudge + Loop */}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          disabled={!track}
          onClick={() => toggleDeck(deckId)}
          className={cn(
            "h-8 min-w-22 gap-1.5 font-semibold",
            !isA &&
              "bg-[#d4823c] text-black hover:bg-[#e0924d]",
          )}
        >
          {deck.playing ? (
            <>
              <PauseIcon className="size-3.5 fill-current" />
              Pausa
            </>
          ) : (
            <>
              <PlayIcon className="size-3.5 fill-current" />
              Play
            </>
          )}
        </Button>

        <Button
          variant="outline"
          size="sm"
          disabled={!track}
          className="h-8 px-2.5 text-xs font-semibold"
          onClick={() => djEngine.jumpToCue(deckId)}
          title="Ir al punto CUE y pausar"
        >
          CUE
        </Button>

        <Button
          variant="ghost"
          size="sm"
          disabled={!track}
          className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
          onClick={() => djEngine.setCueHere(deckId)}
          title="Marcar posición actual como punto CUE"
        >
          Set CUE
        </Button>

        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="outline"
            size="icon"
            disabled={!track}
            className="size-8"
            onClick={() => djEngine.nudge(deckId, -0.15)}
            title="Atrasar 0.15s (sincronizar beat)"
          >
            <ChevronLeftIcon className="size-4" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            disabled={!track}
            className="size-8"
            onClick={() => djEngine.nudge(deckId, 0.15)}
            title="Adelantar 0.15s (sincronizar beat)"
          >
            <ChevronRightIcon className="size-4" />
          </Button>
          <Button
            variant={deck.loop.active ? "default" : "outline"}
            size="sm"
            disabled={!track}
            className={cn(
              "h-8 gap-1 px-2.5 text-xs",
              deck.loop.active && !isA && "bg-[#d4823c] text-black hover:bg-[#e0924d]",
            )}
            onClick={() => djEngine.toggleAutoLoop(deckId, 8)}
            title="Bucle de 8 segundos desde la posición actual"
          >
            <RepeatIcon className="size-3.5" />
            Loop 8s
          </Button>
        </div>
      </div>

      {/* Tempo / Pitch */}
      <div className="flex items-center gap-2.5 rounded-xl border border-white/8 bg-black/25 px-3 py-2">
        <span className="text-[11px] font-medium text-muted-foreground">
          Velocidad
        </span>
        <div className="flex-1">
          <Slider
            aria-label={`Velocidad Deck ${deckId}`}
            min={0.75}
            max={1.25}
            step={0.01}
            value={[deck.rate]}
            onValueChange={([v]) => setDeckRate(deckId, v)}
          />
        </div>
        <span className="w-12 text-right text-xs font-semibold tabular-nums text-foreground">
          {deck.rate.toFixed(2)}x
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="size-6"
          onClick={() => setDeckRate(deckId, 1)}
          title="Restablecer velocidad 1.00x"
        >
          <RotateCcwIcon className="size-3" />
        </Button>
        <Button
          variant={deck.preservesPitch ? "secondary" : "outline"}
          size="sm"
          className="h-6 px-2 text-[11px]"
          onClick={() => setDeckPreservesPitch(deckId, !deck.preservesPitch)}
          title="Mantener el tono original al cambiar la velocidad"
        >
          {deck.preservesPitch ? "Tono fijo" : "Pitch libre"}
        </Button>
      </div>
    </section>
  );
}
