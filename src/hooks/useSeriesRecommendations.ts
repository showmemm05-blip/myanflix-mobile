import { useInfiniteQuery, useIsMutating } from "@tanstack/react-query";
import { LIST_PAGE_SIZE } from "@/hooks/pagination";
import { BROWSE_STALE_TIME_MS } from "@/hooks/useMovies";
import { watchProgressKey } from "@/hooks/useVideo";
import { seriesService } from "@/services/series.service";
import { useAuthStore } from "@/store/authStore";

// The player's history invalidation covers both the hero and See all.
export const seriesRecommendationsKey = ["watch-history", "series-recommendations-feed"] as const;

export function useSeriesRecommendations(enabled: boolean) {
  const owner = useAuthStore((state) => state.isAuthenticated ? state.user?.id : undefined);
  // The player flushes its last position on close. Wait for that write before
  // refreshing the ranking, including short plays with no prior heartbeat.
  const saving = useIsMutating({ mutationKey: watchProgressKey });
  return useInfiniteQuery({
    queryKey: [...seriesRecommendationsKey, owner],
    queryFn: ({ pageParam, signal }) => seriesService.getRecommendations(pageParam, LIST_PAGE_SIZE, { signal }),
    initialPageParam: 1,
    getNextPageParam: ({ items, page, limit, total }) =>
      items.length > 0 && page * limit < total ? page + 1 : undefined,
    enabled: enabled && !!owner && !saving,
    staleTime: BROWSE_STALE_TIME_MS,
    retry: false,
  });
}
