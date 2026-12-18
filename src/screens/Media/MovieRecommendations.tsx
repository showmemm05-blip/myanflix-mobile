import { useCallback } from "react";
import type { ListRenderItemInfo } from "react-native";
import {
  useIsFocused,
  type CompositeScreenProps,
} from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { MoviePosterCell } from "@/components/search/PosterCell";
import { RecommendationGrid } from "./RecommendationGrid";
import { useMovieRecommendations } from "@/hooks/useMovieRecommendations";
import { BROWSE_STALE_TIME_MS, useMoviesInfinite } from "@/hooks/useMovies";
import { LIST_PAGE_SIZE } from "@/hooks/pagination";
import { usePosterGrid } from "@/hooks/usePosterGrid";
import { useSubscriptionStatus } from "@/hooks/useSubscription";
import { useLanguage } from "@/localization/LanguageProvider";
import type {
  RootStackParamList,
  SearchStackParamList,
} from "@/navigation/types";
import { useAuthStore } from "@/store/authStore";
import type { Movie } from "@/types/movie";
import { hasAccess, movieAccessType } from "@/utils/access";

type Props = CompositeScreenProps<
  NativeStackScreenProps<SearchStackParamList, "MovieRecommendations">,
  NativeStackScreenProps<RootStackParamList>
>;

export function MovieRecommendationsScreen({ navigation }: Props) {
  const { t } = useLanguage();
  const grid = usePosterGrid();
  const focused = useIsFocused();
  const authenticated = useAuthStore((state) => state.isAuthenticated);
  const { data: subscription } = useSubscriptionStatus({
    enabled: authenticated,
  });
  const newest = useMoviesInfinite(
    { limit: LIST_PAGE_SIZE },
    { staleTime: BROWSE_STALE_TIME_MS },
  );
  const recommendations = useMovieRecommendations(
    focused && authenticated,
    newest.data?.pages[0]?.items,
  );
  const openMovie = useCallback(
    (movie: Movie) =>
      navigation.navigate("MovieDetails", { movieId: movie.id }),
    [navigation],
  );
  const watchMovie = useCallback(
    (movie: Movie) => {
      if (hasAccess(movieAccessType(movie), subscription?.isActive ?? false)) {
        navigation.navigate("Player", { movieId: movie.id });
      } else {
        openMovie(movie);
      }
    },
    [navigation, openMovie, subscription?.isActive],
  );
  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<Movie>) => (
      <MoviePosterCell
        movie={item}
        width={grid.cellWidth}
        onPress={openMovie}
        onWatch={watchMovie}
        drawnFallback
        markNew
      />
    ),
    [grid.cellWidth, openMovie, watchMovie],
  );
  return (
    <RecommendationGrid
      grid={grid}
      title={t.hub.youMayLike}
      emptyMessage={t.hub.emptyMoviesBody}
      onBack={() => navigation.goBack()}
      feed={recommendations}
      items={recommendations.movies}
      renderItem={renderItem}
      loading={recommendations.isLoading || (recommendations.usingFallback && newest.isLoading)}
      retry={recommendations.usingFallback && newest.isError ? () => void newest.refetch() : undefined}
    />
  );
}
