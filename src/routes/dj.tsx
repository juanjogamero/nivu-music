import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { IconVinyl } from "@tabler/icons-react";
import { DjDeck } from "@/components/dj/dj-deck";
import { DjMixer } from "@/components/dj/dj-mixer";
import { DjTrackPicker } from "@/components/dj/dj-track-picker";
import type { DeckId } from "@/lib/store/dj";

export const Route = createFileRoute("/dj")({
  component: MiniDjPage,
});

function MiniDjPage() {
  const [targetDeck, setTargetDeck] = useState<DeckId>("A");

  return (
    <div className="flex flex-col gap-5 px-6 pb-8 pt-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/15 text-primary">
            <IconVinyl className="size-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              Mini DJ
            </h1>
            <p className="text-xs text-muted-foreground">
              Carga dos canciones, ajusta EQ/velocidad y crea mashups en vivo.
            </p>
          </div>
        </div>
      </header>

      {/* Decks A & B */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <DjDeck
          deckId="A"
          activeTarget={targetDeck === "A"}
          onSelectTarget={() => setTargetDeck("A")}
        />
        <DjDeck
          deckId="B"
          activeTarget={targetDeck === "B"}
          onSelectTarget={() => setTargetDeck("B")}
        />
      </div>

      {/* Central Mixer + Crossfader + Mashup Presets */}
      <DjMixer />

      {/* Song Picker */}
      <DjTrackPicker
        targetDeck={targetDeck}
        onTargetDeckChange={setTargetDeck}
      />
    </div>
  );
}
