import { describe, expect, it } from "vitest";
import { mapShelfWrapper, type YtNode } from "./shared";

// Shelf "More" endpoint extraction — shapes observed live on artist
// pages 2026-07-12: carousels carry it in the header's moreContentButton,
// the Top-songs musicShelfRenderer in bottomEndpoint / the title run.
describe("mapShelfWrapper more endpoint", () => {
  const browse = (browseId: string, params?: string, pageType?: string) => ({
    browseEndpoint: {
      browseId,
      params,
      browseEndpointContextSupportedConfigs: {
        browseEndpointContextMusicConfig: { pageType },
      },
    },
  });

  const twoRowItem: YtNode = {
    musicTwoRowItemRenderer: {
      title: { runs: [{ text: "Album X" }] },
      navigationEndpoint: {
        browseEndpoint: {
          browseId: "MPREb_x",
          browseEndpointContextSupportedConfigs: {
            browseEndpointContextMusicConfig: {
              pageType: "MUSIC_PAGE_TYPE_ALBUM",
            },
          },
        },
      },
    },
  };

  it("reads moreContentButton off a carousel header", () => {
    const wrapper: YtNode = {
      musicCarouselShelfRenderer: {
        header: {
          musicCarouselShelfBasicHeaderRenderer: {
            title: { runs: [{ text: "Albums" }] },
            moreContentButton: {
              buttonRenderer: {
                navigationEndpoint: browse(
                  "MPADUC_a",
                  "ggMI",
                  "MUSIC_PAGE_TYPE_ARTIST_DISCOGRAPHY",
                ),
              },
            },
          },
        },
        contents: [twoRowItem],
      },
    };
    const { more } = mapShelfWrapper(wrapper, 0);
    expect(more).toEqual({
      browseId: "MPADUC_a",
      params: "ggMI",
      pageType: "MUSIC_PAGE_TYPE_ARTIST_DISCOGRAPHY",
    });
  });

  it("falls back to the title run's navigationEndpoint on a musicShelfRenderer", () => {
    const wrapper: YtNode = {
      musicShelfRenderer: {
        title: {
          runs: [
            {
              text: "Top songs",
              navigationEndpoint: browse(
                "VLOLAK_top",
                "ggMCCAI%3D",
                "MUSIC_PAGE_TYPE_PLAYLIST",
              ),
            },
          ],
        },
        contents: [twoRowItem],
      },
    };
    const { more } = mapShelfWrapper(wrapper, 0);
    expect(more?.browseId).toBe("VLOLAK_top");
    expect(more?.pageType).toBe("MUSIC_PAGE_TYPE_PLAYLIST");
  });

  it("returns undefined when the shelf has no more endpoint", () => {
    const wrapper: YtNode = {
      musicCarouselShelfRenderer: {
        header: {
          musicCarouselShelfBasicHeaderRenderer: {
            title: { runs: [{ text: "Fans might also like" }] },
          },
        },
        contents: [twoRowItem],
      },
    };
    expect(mapShelfWrapper(wrapper, 0).more).toBeUndefined();
  });
});
