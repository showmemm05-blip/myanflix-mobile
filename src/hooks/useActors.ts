import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { ActorCreditScope } from "@/api/actors.api";
import { actorsService } from "@/services/actors.service";
import { LIST_PAGE_SIZE, nextPageParam } from "@/hooks/pagination";

/** Credited actors for a Media search rail, optionally narrowed to the committed name. */
export function useActorRail(credits: ActorCreditScope | undefined, term: string) {
  const search = term.trim() || undefined;
  return useQuery({
    queryKey: ["actors", "rail", credits, search],
    queryFn: ({ signal }) => actorsService.searchActors({ credits, search, limit: 12 }, { signal }),
    enabled: !!credits,
    staleTime: 60_000,
  });
}

/** One actor by id (GET /actors/:id, public) — the ActorDetails page's header. */
export function useActor(id: string | undefined) {
  return useQuery({
    queryKey: ["actor", id],
    queryFn: ({ signal }) => actorsService.getActor(id as string, { signal }),
    enabled: !!id,
    staleTime: 60_000,
  });
}

/**
 * THE infinite actors key — spelled here and nowhere else (see moviesInfiniteKey).
 * The term is part of it, so a slow "chan" response can only ever resolve into
 * the "chan" cache entry, never over the list the user is now looking at.
 */
export const actorsInfiniteKey = (search: string, credits?: ActorCreditScope) => ["actors", "infinite", search, credits] as const;

/**
 * The ActorsList screen's endless list — every actor in the catalogue,
 * alphabetical (GET /actors is ALWAYS ordered by name, there is no sort to
 * pass), filtered by that screen's debounced term when there is one. Cloned
 * from useMoviesInfinite, with the shared pagination helpers: `nextPageParam`
 * counts what is actually loaded against the backend total, so a short last
 * page stops the list instead of asking for an empty page forever.
 *
 * An empty term is the screen's resting state. It lists everyone in the
 * selected credit scope, or the full catalogue when no scope was supplied.
 */
export function useActorsInfinite(term: string, credits?: ActorCreditScope) {
  const search = term.trim();
  return useInfiniteQuery({
    queryKey: actorsInfiniteKey(search, credits),
    queryFn: ({ pageParam, signal }) =>
      actorsService.searchActors({ search: search || undefined, credits, page: pageParam, limit: LIST_PAGE_SIZE }, { signal }),
    initialPageParam: 1,
    getNextPageParam: nextPageParam,
    // Holds the previous term's faces on screen while the next term loads, so
    // the grid keeps its rows instead of flashing empty between terms.
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
}
