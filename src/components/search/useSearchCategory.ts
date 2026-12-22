import { useCallback, useMemo, useState } from "react";
import {
  bookCategorySelectionKey,
  categorySelectionKey,
  type CategoryKind,
  type CategoryPick,
} from "@/components/hub/CategoriesOverlay";
import { useBookCategories } from "@/hooks/useBookCategories";
import { useCategories } from "@/hooks/useCategories";
import { useLanguage } from "@/localization/LanguageProvider";
import { mediaTypeLabel } from "@/utils/mediaType";

/** Per-tab browsing choices stay local. Submitted searches use the shared search filters. */
export function useSearchCategory(kind: CategoryKind, browsing: boolean, signedIn: boolean) {
  const { t } = useLanguage();
  const [choices, setChoices] = useState<Partial<Record<CategoryKind, CategoryPick>>>({});
  const pick = browsing ? choices[kind] : undefined;
  const onPick = useCallback((section: CategoryKind, next: CategoryPick) => {
    setChoices((current) => ({ ...current, [section]: next }));
  }, []);
  const reset = useCallback(() => onPick(kind, { kind: "all" }), [kind, onPick]);
  const categoryId = pick?.kind === "category" ? pick.id : undefined;
  const media = useCategories({ enabled: !!categoryId && kind !== "books" });
  const books = useBookCategories({ enabled: !!categoryId && kind === "books" && signedIn });
  const categories = kind === "books" ? books.data : media.data;

  return useMemo(() => {
    const genres = pick?.kind === "genre" ? [pick.genre] : undefined;
    const countries = pick?.kind === "type" ? [pick.value] : undefined;
    const languages = pick?.kind === "language" ? [pick.value] : undefined;
    const key = kind === "books"
      ? bookCategorySelectionKey(categoryId)
      : categorySelectionKey({ categoryId, genres: genres ?? [], countries, languagePick: languages?.[0] });
    const label = categoryId
      ? categories?.find((item) => item.id === categoryId)?.name
      : genres?.[0] ?? languages?.[0] ?? mediaTypeLabel(t, countries?.[0], "movie");
    return {
      query: { categoryId, genres, countries, languages },
      selected: { movies: null, series: null, books: null, [kind]: key },
      key,
      label,
      filtered: !!pick && pick.kind !== "all",
      onPick,
      reset,
    };
  }, [pick, categoryId, categories, kind, t, onPick, reset]);
}
