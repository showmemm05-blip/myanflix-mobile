import { BROWSE_STALE_TIME_MS } from "@/hooks/useMovies";
import { LIST_PAGE_SIZE } from "@/hooks/pagination";
import { isWatched, percentOf } from "@/components/library/historyFormat";
import type { Movie, MovieQuery } from "@/types/movie";
import type { SeriesQuery } from "@/types/series";
import type { WatchHistoryEntry } from "@/types/video";

/**
 * HOME'S DATA RULES (owner, 2026-10-08: Home is movies, series and books —
 * HomeMovies.dc.html). Pure helpers and the query spellings; the hooks that
 * ask the server live in HomeRows.tsx and the Home screen.
 *
 * Only endpoints the app already calls — GET /movies, GET /series, GET
 * /books and the watch history — one request per row, each kept for five
 * minutes (BROWSE_OPTIONS), and never asked for while a row is hidden (a
 * guest never calls /books or the history). The hero costs nothing extra:
 * it is cut from the "Recently added" and "New series" pages.
 *
 * The showcase (2026-10-08) adds exactly ONE request: GET /api/home/showcase
 * (hooks/useHomeShowcase — the hero promos, the spotlight, coming soon and
 * the Home settings, kept five minutes). The books band shares the
 * "New on the shelf" row's GET /books.
 */

/** The rows' freshness window — the Media hubs' (CatalogListOptions explains). */
export const BROWSE_OPTIONS = { staleTime: BROWSE_STALE_TIME_MS } as const;
/** Every row shows ten (the Top 10 exactly ten). */
export const HOME_ROW_LIMIT = 10;
/** The hero rotates through five. */
export const HOME_HERO_COUNT = 5;

/**
 * ONE request feeds the hero's movies and "Recently added": the first page
 * of the newest movies, spelled exactly as the Movies hub's newest query
 * (MoviesHubContent NEWEST_QUERY — the server's default sort, so no `sort`
 * is sent) — so the Media tab later opens on the very same cache entry.
 */
export const NEWEST_MOVIES_QUERY: MovieQuery = { limit: LIST_PAGE_SIZE };
/** The same for series — the Series hub's BASE_QUERY. */
export const NEWEST_SERIES_QUERY: SeriesQuery = { limit: LIST_PAGE_SIZE };
/** The recommendations shelf shares the first watch history page with Profile. */
export const HISTORY_QUERY = { limit: LIST_PAGE_SIZE } as const;

/** Keep entries the viewer has started and can still resume. */
export function continueWatching(entries: readonly WatchHistoryEntry[]): WatchHistoryEntry[] {
  return entries.filter((entry) => percentOf(entry) > 0 && !isWatched(entry));
}

/** Where "Because you watched" looks: the title's first category, or its genre. */
export type BecausePick = { kind: "category"; id: string; name: string } | { kind: "genre"; name: string };

export function becausePickOf(movie: Movie | null | undefined): BecausePick | null {
  if (!movie) return null;
  const category = movie.categories?.[0];
  if (category) return { kind: "category", id: category.id, name: category.name };
  if (movie.genre) return { kind: "genre", name: movie.genre };
  return null;
}

/** The row's query for a pick: one more than the row shows, so the watched title can be left out. */
export function becauseQueryOf(pick: BecausePick): MovieQuery {
  return pick.kind === "category"
    ? { categoryId: pick.id, limit: HOME_ROW_LIMIT + 1 }
    : { genres: [pick.name], limit: HOME_ROW_LIMIT + 1 };
}

/** A release year, or nothing for the backend's 0. */
export function yearOf(item: { releaseYear: number }): number | null {
  return item.releaseYear > 0 ? item.releaseYear : null;
}

/* ------------------------------------------------------------------ */
/* The showcase (owner, 2026-10-08: HomeMobile.dc.html)                 */
/* ------------------------------------------------------------------ */

/** Cap the Ads carousel at seven admin promos in their configured order. */
export const HOME_HERO_MAX_PROMOS = 7;

/**
 * A promo field in the reader's language: the Burmese half for "mm", the
 * English half otherwise — and the other half when the one asked for is
 * empty (the admin requires both, but a blank must never show as nothing).
 */
export function promoText(language: string, en: string | null | undefined, mm: string | null | undefined): string | null {
  const first = language === "mm" ? mm : en;
  const second = language === "mm" ? en : mm;
  const pick = first?.trim() ? first : second;
  return pick?.trim() ? pick.trim() : null;
}

/** Only an http(s) address is ever opened from Home (the admin requires it too). */
export function isWebUrl(url: string | null | undefined): url is string {
  return !!url && /^https?:\/\//i.test(url.trim());
}

/** "myanflix.com" from "https://www.myanflix.com/" — what the web card prints. */
export function displayAddress(url: string): string {
  return url
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "");
}

/** The plan fields used by Subscribe promos. */
export interface PlanLike {
  id: string;
  name: string;
  price: number;
  durationDays: number;
  isActive: boolean;
}

/** The plans to show: the active ones, shortest first (the server answers oldest first). */
export function visiblePlans<P extends PlanLike>(plans: readonly P[] | undefined): P[] {
  return (plans ?? [])
    .filter((plan) => plan.isActive && plan.durationDays > 0)
    .sort((a, b) => a.durationDays - b.durationDays || a.price - b.price);
}

/** The payment methods displayed on a payment promo. */
export const PAY_METHODS = [
  { name: "KBZPay", dot: "#4DB3FF" },
  { name: "WavePay", dot: "#F5C451" },
] as const;
