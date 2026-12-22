import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchSuggestions } from "@/lib/innertube/suggest";
import { useSearchHistory } from "@/lib/store/search-history";

export type Suggestion = { text: string; kind: "history" | "suggest" };

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/**
 * Lo que se ofrece mientras escribes: primero tu historial que coincide y
 * después las sugerencias de YouTube Music (con 150 ms de espera para no
 * pedir una por cada tecla). Sin texto, solo se muestra el historial.
 */
export function useSearchSuggestions(value: string, limit = 8): Suggestion[] {
  const history = useSearchHistory((s) => s.items);
  const q = value.trim();
  const debounced = useDebounced(q, 150);
  const { data } = useQuery({
    queryKey: ["search-suggest", debounced.toLowerCase()],
    queryFn: () => fetchSuggestions(debounced),
    enabled: debounced.length >= 1,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return useMemo(() => {
    const lower = q.toLowerCase();
    const hist = (
      lower
        ? history.filter(
            (h) => h.toLowerCase().includes(lower) && h.toLowerCase() !== lower,
          )
        : history
    ).slice(0, lower ? 3 : 5);
    const seen = new Set(hist.map((h) => h.toLowerCase()));
    const remote = (q ? (data ?? []) : []).filter(
      (s) => !seen.has(s.toLowerCase()) && s.toLowerCase() !== lower,
    );
    return [
      ...hist.map((text) => ({ text, kind: "history" as const })),
      ...remote.map((text) => ({ text, kind: "suggest" as const })),
    ].slice(0, limit);
  }, [q, history, data, limit]);
}
