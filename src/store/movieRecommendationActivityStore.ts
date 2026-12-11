import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useAuthStore } from "@/store/authStore";
import type { WatchHistoryEntry } from "@/types/video";

const SEARCH_SELECTION_LIMIT = 12;
const LOCAL_WATCH_LIMIT = 40;

export type MovieWatchActivity = Pick<
  WatchHistoryEntry,
  "movieId" | "progress" | "lastPosition" | "updatedAt"
>;

interface MovieRecommendationActivity {
  searchedByOwner: Record<string, string[]>;
  watchedByOwner: Record<string, MovieWatchActivity[]>;
  recordSearch: (movieId: string) => void;
  recordWatch: (
    owner: string,
    movieId: string,
    progress: number,
    lastPosition: number,
  ) => void;
}

/** Keep selected movie IDs and recent playback on this device. Raw search terms stay in recents. */
export const useMovieRecommendationActivityStore =
  create<MovieRecommendationActivity>()(
    persist(
      (set) => ({
        searchedByOwner: {},
        watchedByOwner: {},
        recordSearch: (movieId) => {
          const owner = useAuthStore.getState().user?.id;
          if (!owner) return;
          set((state) => {
            const current = state.searchedByOwner[owner] ?? [];
            if (current[0] === movieId) return state;
            return {
              searchedByOwner: {
                ...state.searchedByOwner,
                [owner]: [
                  movieId,
                  ...current.filter((id) => id !== movieId),
                ].slice(0, SEARCH_SELECTION_LIMIT),
              },
            };
          });
        },
        recordWatch: (owner, movieId, progress, lastPosition) => {
          if (lastPosition <= 0 || !Number.isFinite(progress)) return;
          set((state) => {
            const current = state.watchedByOwner[owner] ?? [];
            const first = current[0];
            if (
              first?.movieId === movieId &&
              Math.floor(first.progress / 10) === Math.floor(progress / 10)
            )
              return state;
            return {
              watchedByOwner: {
                ...state.watchedByOwner,
                [owner]: [
                  {
                    movieId,
                    progress,
                    lastPosition,
                    updatedAt: new Date().toISOString(),
                  },
                  ...current.filter((entry) => entry.movieId !== movieId),
                ].slice(0, LOCAL_WATCH_LIMIT),
              },
            };
          });
        },
      }),
      {
        name: "myanflix-movie-recommendation-activity-v1",
        storage: createJSONStorage(() => AsyncStorage),
        partialize: ({ searchedByOwner, watchedByOwner }) => ({
          searchedByOwner,
          watchedByOwner,
        }),
      },
    ),
  );

export function recordMovieSearchSelection(movieId: string) {
  useMovieRecommendationActivityStore.getState().recordSearch(movieId);
}
