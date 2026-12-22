import { describe, expect, it } from "vitest";
import { parseSuggestions } from "@/lib/innertube/suggest";

describe("parseSuggestions", () => {
  it("lee el texto de las sugerencias y quita repetidas", () => {
    const row = (q: string) => ({
      searchSuggestionRenderer: {
        suggestion: { runs: [{ text: q }] },
        navigationEndpoint: { searchEndpoint: { query: q } },
      },
    });
    const json = {
      contents: [
        {
          searchSuggestionsSectionRenderer: {
            contents: [
              row("bad bunny"),
              row("Bad Bunny"),
              {
                searchSuggestionRenderer: {
                  suggestion: { runs: [{ text: "bad " }, { text: "gyal" }] },
                },
              },
            ],
          },
        },
      ],
    };
    expect(parseSuggestions(json)).toEqual(["bad bunny", "bad gyal"]);
  });
  it("devuelve vacío con respuestas inesperadas", () => {
    expect(parseSuggestions({})).toEqual([]);
  });
});
