import { IS_WEB } from "@/lib/platform";
import { useEffect, useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ShelfCard } from "@/components/shared/shelf-card";
import { SpCard } from "@/components/spotify/sp-card";
import { SpIcon } from "@/components/spotify/sp-bits";
import type { Shelf } from "@/lib/innertube/types";

type Props = {
  shelf: Shelf;
  /** Optional control rendered at the right of the shelf header (e.g. "Show all"). */
  action?: ReactNode;
};

export function ShelfCarousel({ shelf, action }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // Make the carousel scroll horizontally with:
  //  - horizontal wheel / trackpad / scrollbar (native, via overflow-x)
  //  - click-and-drag panning, like YouTube Music's own carousels.
  // Vertical wheel deliberately falls through to page scroll so users
  // with a side-wheel mouse (or trackpad) don't get the carousel
  // hijacking their attempts to scroll the page down.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    // Ramp the edge-fade mask in/out per side based on how far the
    // user is from each end. Fully off at the edge, fully on once
    // scrolled past FADE_RAMP px — gives a smooth fade-in instead of
    // a snap when scrolling starts.
    const FADE_RAMP = 56;
    const updateFade = () => {
      const distLeft = el.scrollLeft;
      const distRight = el.scrollWidth - el.clientWidth - el.scrollLeft;
      const alphaL = Math.max(0, 1 - distLeft / FADE_RAMP);
      const alphaR = Math.max(0, 1 - distRight / FADE_RAMP);
      el.style.setProperty("--fade-l", alphaL.toFixed(3));
      el.style.setProperty("--fade-r", alphaR.toFixed(3));
    };
    // En la web (diseño Spotify) no hay máscara: se evita leer medidas en cada scroll.
    const ro = new ResizeObserver(updateFade);
    if (!IS_WEB) {
      updateFade();
      el.addEventListener("scroll", updateFade, { passive: true });
      ro.observe(el);
    }

    // Drag-to-scroll. Only kick in after a small threshold so plain clicks
    // still navigate into cards.
    let isDown = false;
    let dragging = false;
    let startX = 0;
    let startScrollLeft = 0;
    let pointerId = 0;

    const onPointerDown = (e: PointerEvent) => {
      // Solo ratón: en táctil manda el desplazamiento nativo (más fluido y con inercia).
      if (e.button !== 0 || e.pointerType !== "mouse") return;
      isDown = true;
      dragging = false;
      startX = e.clientX;
      startScrollLeft = el.scrollLeft;
      pointerId = e.pointerId;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!isDown) return;
      const dx = e.clientX - startX;
      if (!dragging && Math.abs(dx) > 5) {
        dragging = true;
        try {
          el.setPointerCapture(pointerId);
        } catch {
          /* noop */
        }
        el.style.cursor = "grabbing";
        el.style.userSelect = "none";
      }
      if (dragging) {
        e.preventDefault();
        el.scrollLeft = startScrollLeft - dx;
      }
    };
    const onPointerUp = () => {
      if (!isDown) return;
      isDown = false;
      if (dragging) {
        dragging = false;
        try {
          el.releasePointerCapture(pointerId);
        } catch {
          /* noop */
        }
        el.style.cursor = "";
        el.style.userSelect = "";
        // Swallow the click that would otherwise fire on the card we
        // happened to finish the drag over.
        const suppress = (ev: Event) => {
          ev.preventDefault();
          ev.stopPropagation();
        };
        el.addEventListener("click", suppress, { capture: true, once: true });
        setTimeout(() => {
          el.removeEventListener("click", suppress, { capture: true });
        }, 0);
      }
    };

    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerUp);

    return () => {
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
      el.removeEventListener("scroll", updateFade);
      ro.disconnect();
    };
  }, []);

  const scrollBy = (dir: -1 | 1) => {
    const el = scrollRef.current;
    el?.scrollBy({ left: dir * el.clientWidth * 0.86, behavior: "smooth" });
  };

  return (
    <section className="sp-rail-wrap" aria-label={shelf.title}>
      <div className="sp-rail-head">
        <h2>{shelf.title}</h2>
        {action ? (
          <div className="shrink-0">{action}</div>
        ) : shelf.items.length > 4 ? (
          <div className="sp-rail-arrows">
            {([-1, 1] as const).map((n) => (
              <SpIcon
                key={n}
                className="is-sm is-filled"
                title={n === 1 ? `Ver más de ${shelf.title}` : `Volver en ${shelf.title}`}
                onClick={() => scrollBy(n)}
              >
                {n === 1 ? <ChevronRight /> : <ChevronLeft />}
              </SpIcon>
            ))}
          </div>
        ) : null}
      </div>
      <div className="sp-rail" ref={scrollRef}>
        {shelf.items.map((item) =>
          item.kind === "category" ? (
            <ShelfCard key={`${item.kind}:${item.id}`} item={item} />
          ) : (
            <SpCard key={`${item.kind}:${item.id}`} item={item} />
          ),
        )}
      </div>
    </section>
  );
}
