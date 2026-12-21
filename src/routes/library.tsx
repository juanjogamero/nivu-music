import { createFileRoute } from "@tanstack/react-router";
import { ArmoryLibrary } from "@/components/ArmoryLibrary";
import { ComingSoon } from "@/components/library/ComingSoon";

export const Route = createFileRoute("/library")({
  component: () => (
    <>
      <ArmoryLibrary />
      <ComingSoon />
    </>
  ),
});
