import { useMemo } from "react";
import {
  useInfiniteQuery,
  useQueries,
  useQuery,
  type UseQueryResult,
} from "@tanstack/react-query";
import { LIST_PAGE_SIZE } from "@/hooks/pagination";
import {
  BROWSE_STALE_TIME_MS,
  useMovieFacets,
  useMovies,
} from "@/hooks/useMovies";
import { useLanguage } from "@/localization/LanguageProvider";
import { moviesService } from "@/services/movies.service";
import { videoService } from "@/services/video.service";
import { useAuthStore } from "@/store/authStore";
import {
  useMovieRecommendationActivityStore,
  type MovieWatchActivity,
} from "@/store/movieRecommendationActivityStore";
import { useRecentSearchesStore } from "@/store/recentSearchesStore";
import type { PaginatedResponse } from "@/types/api";
import type { Movie } from "@/types/movie";
import type { WatchHistoryEntry } from "@/types/video";
import {
  WATCH_SIGNAL_LIMIT,
  buildMovieInterests,
  hasWatchActivity,
  mergeWatchActivity,
  rankMovieRecommendations,
  recommendationFilters,
} from "@/utils/movieRecommendations";

const NO_MOVIES: Movie[] = [];
const NO_IDS: string[] = [];
const NO_HISTORY: MovieWatchActivity[] = [];
const HISTORY_PAGE_SIZE = 100;
export const movieRecommendationsKey = ["watch-history", "movie-recommendations-feed"] as const;

/** Take the latest entries as signals and use every watched ID for the final ordering. */
async function loadWatchActivity(signal: AbortSignal) {
  const history = new Map<string, WatchHistoryEntry>();
  let page = 1;
  while (true) {
    const response = await videoService.getMyWatchHistory(
      { page, limit: HISTORY_PAGE_SIZE },
      { signal },
    );
    for (const entry of response.items) {
      if (hasWatchActivity(entry) && !history.has(entry.movieId))
        history.set(entry.movieId, entry);
    }
    if (response.items.length === 0 || page * response.limit >= response.total)
      break;
    page += 1;
  }
  return [...history.values()];
}

function combineCandidates(
  results: UseQueryResult<PaginatedResponse<Movie>>[],
) {
  return {
    items: results.flatMap((result) => result.data?.items ?? []),
    loading: results.some((result) => result.isLoading),
  };
}

function useLocalMovieRecommendations(enabled: boolean, newest: Movie[]) {
  const owner = useAuthStore((state) => state.user?.id);
  const selectedIds = useMovieRecommendationActivityStore((state) =>
    owner ? (state.searchedByOwner[owner] ?? NO_IDS) : NO_IDS,
  );
  const localHistory = useMovieRecommendationActivityStore((state) =>
    owner ? (state.watchedByOwner[owner] ?? NO_HISTORY) : NO_HISTORY,
  );
  const recentTerms = useRecentSearchesStore((state) => state.terms);
  const { t } = useLanguage();
  const countryNames = t.mediaType.names;
  const active = enabled && !!owner;
  const activity = useQuery({
    queryKey: ["watch-history", "movie-recommendations", owner],
    queryFn: ({ signal }) => loadWatchActivity(signal),
    enabled: active,
    staleTime: BROWSE_STALE_TIME_MS,
  });
  const history = useMemo(
    () => mergeWatchActivity(activity.data ?? NO_HISTORY, localHistory),
    [activity.data, localHistory],
  );
  const facets = useMovieFacets(active).data;
  const seedIds = useMemo(
    () =>
      [
        ...new Set([
          ...history.slice(0, WATCH_SIGNAL_LIMIT).map((entry) => entry.movieId),
          ...selectedIds,
        ]),
      ].sort(),
    [history, selectedIds],
  );
  const historyMovies = useMovies(
    { ids: seedIds, limit: seedIds.length },
    { enabled: active && seedIds.length > 0, staleTime: BROWSE_STALE_TIME_MS },
  );
  const seeds = historyMovies.isPlaceholderData
    ? NO_MOVIES
    : (historyMovies.data?.items ?? NO_MOVIES);
  const interests = useMemo(
    () =>
      buildMovieInterests(
        history,
        selectedIds,
        owner ? recentTerms : NO_IDS,
        seeds,
        facets,
        countryNames,
      ),
    [history, selectedIds, owner, recentTerms, seeds, facets, countryNames],
  );
  const filters = useMemo(() => recommendationFilters(interests), [interests]);
  const candidates = useQueries({
    queries: filters.map((filter) => ({
      queryKey: ["movies", filter],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        moviesService.getMovies(filter, { signal }),
      enabled: active,
      staleTime: BROWSE_STALE_TIME_MS,
    })),
    combine: combineCandidates,
  });
  const movies = useMemo(
    () =>
      rankMovieRecommendations(
        [...newest, ...candidates.items, ...seeds],
        interests,
        new Set(history.map((entry) => entry.movieId)),
      ),
    [newest, candidates.items, seeds, interests, history],
  );
  return {
    movies,
    isLoading:
      active &&
      (activity.isLoading ||
        (seedIds.length > 0 &&
          (historyMovies.isLoading || historyMovies.isPlaceholderData)) ||
        candidates.loading),
  };
}

export function useMovieRecommendations(enabled: boolean, newest = NO_MOVIES) {
  const owner = useAuthStore((state) => state.user?.id);
  const active = enabled && !!owner;
  const feed = useInfiniteQuery({
    queryKey: [...movieRecommendationsKey, owner],
    queryFn: ({ pageParam, signal }) =>
      moviesService.getRecommendations(pageParam, LIST_PAGE_SIZE, { signal }),
    initialPageParam: 1,
    getNextPageParam: ({ items, page, limit, total }) =>
      items.length > 0 && page * limit < total ? page + 1 : undefined,
    enabled: active,
    staleTime: BROWSE_STALE_TIME_MS,
    retry: false,
  });
  const usingFallback = !feed.data && feed.isError;
  const fallback = useLocalMovieRecommendations(active && usingFallback, newest);
  const movies = useMemo(() => {
    const byId = new Map<string, Movie>();
    for (const page of feed.data?.pages ?? []) {
      for (const movie of page.items) {
        if (!byId.has(movie.id)) byId.set(movie.id, movie);
      }
    }
    return [...byId.values()];
  }, [feed.data]);

  return {
    movies: usingFallback ? fallback.movies : movies,
    isLoading: active && (feed.isLoading || (usingFallback && fallback.isLoading)),
    // A hub can mount before it gains focus and enables the first fetch.
    waitingForFirstPage: (feed.isPending && !feed.isPaused) || (usingFallback && fallback.isLoading),
    usingFallback,
    hasNextPage: feed.hasNextPage,
    fetchNextPage: feed.fetchNextPage,
    isFetching: feed.isFetching,
    isFetchingNextPage: feed.isFetchingNextPage,
    isFetchNextPageError: feed.isFetchNextPageError,
  };
}
