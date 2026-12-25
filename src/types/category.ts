export interface Category {
  id: string;
  name: string;
  description: string | null;
  movieCount: number;
  /** Series in the category. Optional so an older backend reads as none. */
  seriesCount?: number;
}

/** Just {id, name} — the shape a Movie carries inline under `categories`. */
export interface MovieCategoryRef {
  id: string;
  name: string;
}
