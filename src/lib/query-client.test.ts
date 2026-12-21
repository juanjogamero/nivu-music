import { afterEach, describe, expect, it } from "vitest";
import {
  queryClient,
  removeLegacyYouTubeLibraryQueries,
} from "@/lib/query-client";

describe("legacy YouTube library query cleanup", () => {
  afterEach(() => {
    queryClient.clear();
  });

  it("removes old likes and library queries without clearing public data", () => {
    queryClient.setQueryData(["liked-songs"], ["old-like"]);
    queryClient.setQueryData(["library-tracks"], ["old-track"]);
    queryClient.setQueryData(["home"], ["public-shelf"]);

    removeLegacyYouTubeLibraryQueries();

    expect(queryClient.getQueryData(["liked-songs"])).toBeUndefined();
    expect(queryClient.getQueryData(["library-tracks"])).toBeUndefined();
    expect(queryClient.getQueryData(["home"])).toEqual(["public-shelf"]);
  });
});
