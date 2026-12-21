import { createFileRoute } from "@tanstack/react-router";
import { FeedView } from "@/components/shared/feed-view";
import { fetchMoodsAndGenresFeedPage } from "@/lib/innertube/explore";

export const Route = createFileRoute("/moods")({
  component: MoodsPage,
});

function MoodsPage() {
  return (
    <FeedView
      title="Estados de ánimo y géneros"
      queryKey={["moods", "v1"]}
      fetcher={fetchMoodsAndGenresFeedPage}
      errorLabel="No se pudieron cargar los estados de ánimo y géneros"
    />
  );
}
