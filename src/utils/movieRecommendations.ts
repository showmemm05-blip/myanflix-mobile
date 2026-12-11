import type { TranslationShape } from "@/localization/translations";
import type { Movie, MovieFacets, MovieQuery } from "@/types/movie";
import type { MovieWatchActivity } from "@/store/movieRecommendationActivityStore";

const FACET_WEIGHTS = { countries: 4, languages: 3, genres: 2, categoryId: 1 };
const FACETS = ["countries", "languages", "genres", "categoryId"] as const;
const SEARCH_FACETS = ["countries", "languages", "genres"] as const;
const CANDIDATES_PER_FILTER = 30;
export const WATCH_SIGNAL_LIMIT = 16;

type Facet = (typeof FACETS)[number];
type Interests = Record<Facet, Map<string, { value: string; weight: number }>>;
type CountryNames = TranslationShape["mediaType"]["names"];

const countryAliases: Record<string, string[]> = {
  korean: ["korea", "south korea", "ကိုရီးယား"],
  japanese: ["japan", "ဂျပန်"],
  chinese: ["china", "တရုတ်"],
  thai: ["thailand", "ထိုင်း"],
  indian: ["india", "အိန္ဒိယ"],
  myanmar: ["burmese", "burma", "မြန်မာ"],
};
const languageNames: Record<string, string> = {
  ko: "korean",
  ja: "japanese",
  zh: "chinese",
  th: "thai",
  hi: "hindi",
  my: "myanmar",
  en: "english",
};

function normalize(value: string) {
  return value.trim().toLowerCase();
}

function normalizeSearch(value: string) {
  return normalize(value).replace(/[^\p{L}\p{M}\p{N}]+/gu, " ");
}

function movieFacets(movie: Movie): Record<Facet, string[]> {
  return {
    countries:
      movie.country && normalize(movie.country) !== "other"
        ? [movie.country]
        : [],
    languages: movie.language ? [movie.language] : [],
    genres: movie.genre ? [movie.genre] : [],
    categoryId: movie.categories.map((category) => category.id),
  };
}

export function hasWatchActivity(entry: MovieWatchActivity): boolean {
  return entry.progress > 0 || entry.lastPosition > 0;
}

export function mergeWatchActivity(
  server: readonly MovieWatchActivity[],
  local: readonly MovieWatchActivity[],
) {
  const merged = new Map(server.map((entry) => [entry.movieId, entry]));
  for (const entry of local) {
    const saved = merged.get(entry.movieId);
    if (!saved || saved.updatedAt < entry.updatedAt)
      merged.set(entry.movieId, entry);
  }
  return [...merged.values()].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
}

function addInterest(
  interests: Interests,
  facet: Facet,
  value: string,
  weight: number,
) {
  const key = normalize(value);
  if (!key || key === "other") return;
  const current = interests[facet].get(key);
  interests[facet].set(key, { value, weight: (current?.weight ?? 0) + weight });
}

export function buildMovieInterests(
  history: readonly MovieWatchActivity[],
  searchMovieIds: readonly string[],
  searchTerms: readonly string[],
  signalMovies: readonly Movie[],
  facets: MovieFacets | undefined,
  localizedCountries: CountryNames,
): Interests {
  const interests: Interests = {
    countries: new Map(),
    languages: new Map(),
    genres: new Map(),
    categoryId: new Map(),
  };
  const byId = new Map(signalMovies.map((movie) => [movie.id, movie]));
  const addMovie = (id: string, weight: number) => {
    const movie = byId.get(id);
    if (!movie) return;
    const values = movieFacets(movie);
    for (const facet of FACETS) {
      for (const value of values[facet])
        addInterest(interests, facet, value, weight);
    }
  };

  const recentWatches = history
    .filter(hasWatchActivity)
    .slice(0, WATCH_SIGNAL_LIMIT);
  recentWatches.forEach((entry, index) => {
    const engagement = Math.max(0, Math.min(100, entry.progress)) / 100;
    addMovie(entry.movieId, (1.5 + engagement) / (1 + index * 0.18));
  });
  searchMovieIds.forEach((id, index) => addMovie(id, 0.7 / (1 + index * 0.2)));

  // Use the catalogue's own filter values so searches like "Korea movies"
  // work before any title is opened, including older movies outside the newest page.
  const normalizedTerms = searchTerms.map(normalizeSearch);
  for (const facet of SEARCH_FACETS) {
    for (const { value } of facets?.[facet] ?? []) {
      const key = normalize(value);
      const language =
        facet === "languages" ? languageNames[key.split(/[-_]/)[0]] : undefined;
      const country = language ?? key;
      const localized = localizedCountries[value as keyof CountryNames];
      const words = [
        key,
        language,
        localized,
        ...(countryAliases[country] ?? []),
      ]
        .filter((word): word is string => !!word && word.length > 2)
        .map(normalizeSearch);
      const match = normalizedTerms.findIndex((term) =>
        words.some((word) =>
          /[\u1000-\u109f]/.test(word)
            ? term.includes(word)
            : ` ${term} `.includes(` ${word} `),
        ),
      );
      if (match >= 0)
        addInterest(interests, facet, value, 1.8 / (1 + match * 0.25));
    }
  }
  return interests;
}

export function recommendationFilters(interests: Interests): MovieQuery[] {
  const filters: MovieQuery[] = [];
  for (const facet of FACETS) {
    const values = [...interests[facet].values()]
      .sort((a, b) => b.weight - a.weight)
      .slice(0, facet === "countries" ? 2 : 1)
      .map(({ value }) => value);
    if (values.length === 0) continue;
    for (const value of values) {
      filters.push(
        facet === "categoryId"
          ? { categoryId: value, limit: CANDIDATES_PER_FILTER }
          : { [facet]: [value], limit: CANDIDATES_PER_FILTER },
      );
    }
  }
  return filters;
}

export function rankMovieRecommendations(
  candidates: readonly Movie[],
  interests: Interests,
  watchedIds: ReadonlySet<string>,
): Movie[] {
  const unique = new Map<string, Movie>();
  for (const movie of candidates) {
    if (!unique.has(movie.id)) unique.set(movie.id, movie);
  }
  return [...unique.values()]
    .map((movie) => {
      const values = movieFacets(movie);
      const score = FACETS.reduce((total, facet) => {
        const strongest = Math.max(
          0,
          ...values[facet].map(
            (value) => interests[facet].get(normalize(value))?.weight ?? 0,
          ),
        );
        return total + strongest * FACET_WEIGHTS[facet];
      }, 0);
      return { movie, score, watched: watchedIds.has(movie.id) };
    })
    .sort((a, b) => Number(a.watched) - Number(b.watched) || b.score - a.score)
    .map(({ movie }) => movie);
}
