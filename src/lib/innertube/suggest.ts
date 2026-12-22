import { innertubePost, type YtNode } from "./shared";

/** Sugerencias de autocompletado de YouTube Music para lo que se está escribiendo. */
export async function fetchSuggestions(query: string): Promise<string[]> {
  const q = query.trim();
  if (!q) return [];
  const json = await innertubePost("music/get_search_suggestions", {
    input: q,
  });
  return parseSuggestions(json);
}

export function parseSuggestions(json: YtNode): string[] {
  const out: string[] = [];
  for (const section of (json?.contents as YtNode[] | undefined) ?? []) {
    for (const row of (section?.searchSuggestionsSectionRenderer?.contents as
      YtNode[] | undefined) ?? []) {
      const r = row?.searchSuggestionRenderer;
      if (!r) continue;
      const text: string =
        r.navigationEndpoint?.searchEndpoint?.query ??
        ((r.suggestion?.runs as { text?: string }[] | undefined) ?? [])
          .map((x) => x.text ?? "")
          .join("");
      const t = text.trim();
      if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase()))
        out.push(t);
    }
  }
  return out;
}
