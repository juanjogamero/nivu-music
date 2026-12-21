import {
  ArrowLeftIcon,
  ArrowRightIcon,
  RotateCcwIcon,
  SparklesIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { djEngine } from "@/lib/dj-engine";
import { MASHUP_PRESETS, type DeckEqValues } from "@/lib/dj-math";
import { useDjStore, type DeckId } from "@/lib/store/dj";
import { cn } from "@/lib/utils";

const EQ_BANDS: { key: keyof DeckEqValues; label: string }[] = [
  { key: "high", label: "Agudos" },
  { key: "mid", label: "Medios" },
  { key: "low", label: "Graves" },
];

function ChannelStrip({ deckId }: { deckId: DeckId }) {
  const eq = useDjStore((s) => s.decks[deckId].eq);
  const filter = useDjStore((s) => s.decks[deckId].filter);
  const volume = useDjStore((s) => s.decks[deckId].volume);
  const muted = useDjStore((s) => s.decks[deckId].muted);
  const setDeckEq = useDjStore((s) => s.setDeckEq);
  const resetDeckEq = useDjStore((s) => s.resetDeckEq);
  const setDeckFilter = useDjStore((s) => s.setDeckFilter);
  const setDeckVolume = useDjStore((s) => s.setDeckVolume);
  const toggleDeckMute = useDjStore((s) => s.toggleDeckMute);

  const isA = deckId === "A";

  return (
    <div className="flex flex-1 flex-col gap-2.5 rounded-xl border border-white/8 bg-black/25 p-3">
      <div className="flex items-center justify-between">
        <span
          className={cn(
            "text-xs font-bold tracking-wider uppercase",
            isA ? "text-primary" : "text-[#d4823c]",
          )}
        >
          Canal {deckId}
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            onClick={() => resetDeckEq(deckId)}
            title="Restablecer EQ y filtro"
          >
            <RotateCcwIcon className="size-3" />
          </Button>
          <Button
            variant={muted ? "destructive" : "ghost"}
            size="icon"
            className="size-6"
            onClick={() => toggleDeckMute(deckId)}
            title={muted ? "Activar canal" : "Silenciar canal"}
          >
            {muted ? (
              <VolumeXIcon className="size-3.5" />
            ) : (
              <Volume2Icon className="size-3.5" />
            )}
          </Button>
        </div>
      </div>

      {/* 3-Band EQ */}
      <div className="flex flex-col gap-2">
        {EQ_BANDS.map(({ key, label }) => {
          const val = eq[key];
          const isKilled = val <= 0.05;
          return (
            <div key={key} className="flex items-center gap-2">
              <span className="w-12 text-[11px] text-muted-foreground">
                {label}
              </span>
              <div className="flex-1">
                <Slider
                  aria-label={`${label} Deck ${deckId}`}
                  min={0}
                  max={1}
                  step={0.01}
                  value={[val]}
                  onValueChange={([v]) => setDeckEq(deckId, key, v)}
                />
              </div>
              <button
                type="button"
                onClick={() => setDeckEq(deckId, key, isKilled ? 0.5 : 0)}
                className={cn(
                  "cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors",
                  isKilled
                    ? "bg-destructive/80 text-destructive-foreground"
                    : "bg-white/8 text-muted-foreground hover:bg-white/15 hover:text-foreground",
                )}
                title={isKilled ? "Restaurar banda" : "Cortar banda (Kill)"}
              >
                {isKilled ? "OFF" : "KILL"}
              </button>
            </div>
          );
        })}

        {/* Sweep Filter */}
        <div className="flex items-center gap-2">
          <span className="w-12 text-[11px] text-muted-foreground">Filtro</span>
          <div className="flex-1">
            <Slider
              aria-label={`Filtro Deck ${deckId}`}
              min={-1}
              max={1}
              step={0.02}
              value={[filter]}
              onValueChange={([v]) => setDeckFilter(deckId, v)}
            />
          </div>
          <button
            type="button"
            onClick={() => setDeckFilter(deckId, 0)}
            className="w-9 cursor-pointer rounded bg-white/8 px-1 py-0.5 text-center text-[10px] font-medium text-muted-foreground hover:bg-white/15 hover:text-foreground"
            title="Centrar filtro"
          >
            {Math.abs(filter) < 0.04
              ? "FLAT"
              : filter < 0
                ? "LPF"
                : "HPF"}
          </button>
        </div>
      </div>

      {/* Channel Volume Fader */}
      <div className="mt-1 flex items-center gap-2 border-t border-white/8 pt-2">
        <span className="w-12 text-[11px] font-medium text-muted-foreground">
          Volumen
        </span>
        <div className="flex-1">
          <Slider
            aria-label={`Volumen Deck ${deckId}`}
            min={0}
            max={1}
            step={0.01}
            value={[muted ? 0 : volume]}
            onValueChange={([v]) => setDeckVolume(deckId, v)}
          />
        </div>
        <span className="w-9 text-right text-[11px] tabular-nums text-muted-foreground">
          {Math.round((muted ? 0 : volume) * 100)}%
        </span>
      </div>
    </div>
  );
}

export function DjMixer() {
  const crossfader = useDjStore((s) => s.crossfader);
  const masterVolume = useDjStore((s) => s.masterVolume);
  const autoFading = useDjStore((s) => s.autoFading);
  const setCrossfader = useDjStore((s) => s.setCrossfader);
  const setMasterVolume = useDjStore((s) => s.setMasterVolume);
  const applyPreset = useDjStore((s) => s.applyPreset);

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-w110 bg-glass1 p-4 backdrop-blur-xl">
      {/* Top row: Mixer title + Master volume */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <SparklesIcon className="size-4 text-primary" />
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            Mesa de Mezcla y Mashup
          </h2>
        </div>

        <div className="flex min-w-48 items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Master
          </span>
          <div className="w-28">
            <Slider
              aria-label="Volumen Master DJ"
              min={0}
              max={1}
              step={0.01}
              value={[masterVolume]}
              onValueChange={([v]) => setMasterVolume(v)}
            />
          </div>
          <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">
            {Math.round(masterVolume * 100)}%
          </span>
        </div>
      </div>

      {/* Channel strips */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <ChannelStrip deckId="A" />
        <ChannelStrip deckId="B" />
      </div>

      {/* Crossfader + Auto transition */}
      <div className="flex flex-col gap-2 rounded-xl border border-white/8 bg-black/30 px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-primary">A</span>
          <span className="text-[11px] font-medium text-muted-foreground">
            Crossfader{" "}
            {crossfader < 0.45
              ? "(Dominando A)"
              : crossfader > 0.55
                ? "(Dominando B)"
                : "(Mezcla 50/50)"}
          </span>
          <span className="font-bold text-[#d4823c]">B</span>
        </div>

        <Slider
          aria-label="Crossfader A / B"
          min={0}
          max={1}
          step={0.01}
          value={[crossfader]}
          onValueChange={([v]) => {
            djEngine.cancelAutoCrossfade();
            setCrossfader(v);
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2.5 text-xs"
              onClick={() => djEngine.autoCrossfadeTo(0, 3500)}
            >
              <ArrowLeftIcon className="size-3" />
              Transición a A
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={() => {
                djEngine.cancelAutoCrossfade();
                setCrossfader(0.5);
              }}
            >
              Centro 50/50
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2.5 text-xs"
              onClick={() => djEngine.autoCrossfadeTo(1, 3500)}
            >
              Transición a B
              <ArrowRightIcon className="size-3" />
            </Button>
          </div>
          {autoFading && (
            <span className="text-[11px] font-medium text-primary">
              Transición automática en curso…
            </span>
          )}
        </div>
      </div>

      {/* Mashup Quick Presets */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Ajustes rápidos de Mashup
        </span>
        <div className="flex flex-wrap gap-1.5">
          {MASHUP_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs hover:border-primary/40"
              title={preset.description}
              onClick={() => applyPreset(preset.id)}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      </div>
    </section>
  );
}
