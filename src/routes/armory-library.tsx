import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/armory-library")({
  beforeLoad: () => {
    throw redirect({ to: "/library" });
  },
});
