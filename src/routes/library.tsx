import { createFileRoute } from "@tanstack/react-router";
import { ArmoryLibrary } from "@/components/ArmoryLibrary";
import { ComingSoon } from "@/components/library/ComingSoon";
import { IS_WEB } from "@/lib/platform";

type LibrarySearch = { view?: "liked"; pl?: string; create?: "1" };

export const Route = createFileRoute("/library")({
  validateSearch: (s: Record<string, unknown>): LibrarySearch => ({
    view: s.view === "liked" ? "liked" : undefined,
    pl: typeof s.pl === "string" && s.pl ? s.pl : undefined,
    create: s.create === "1" || s.create === 1 ? "1" : undefined,
  }),
  component: () => (
    <>
      <ArmoryLibrary />
      {!IS_WEB && <ComingSoon />}
    </>
  ),
});
