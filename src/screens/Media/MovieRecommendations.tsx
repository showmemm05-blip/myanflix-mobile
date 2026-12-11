import { useCallback, useEffect, useRef } from "react";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  View,
  type ListRenderItemInfo,
} from "react-native";
import {
  useIsFocused,
  type CompositeScreenProps,
} from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TopBar } from "@/components/layout/TopBar";
import { NextPageFooter } from "@/components/search/NextPageFooter";
import { MoviePosterCell } from "@/components/search/PosterCell";
import { EmptyState } from "@/components/ui/EmptyState";
import { useDockClearance } from "@/hooks/useDockClearance";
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
import { theme } from "@/theme";
import type { Movie } from "@/types/movie";
import { hasAccess, movieAccessType } from "@/utils/access";

type Props = CompositeScreenProps<
  NativeStackScreenProps<SearchStackParamList, "MovieRecommendations">,
  NativeStackScreenProps<RootStackParamList>
>;

export function MovieRecommendationsScreen({ navigation }: Props) {
  const { t } = useLanguage();
  const grid = usePosterGrid();
  const insets = useSafeAreaInsets();
  const bottom = useDockClearance();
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
  const {
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = recommendations;
  const endPending = useRef(false);
  const loadNextPage = useCallback(() => {
    if (!focused || !hasNextPage || isFetchingNextPage) return;
    if (isFetching) endPending.current = true;
    else void fetchNextPage({ cancelRefetch: false });
  }, [focused, hasNextPage, isFetching, isFetchingNextPage, fetchNextPage]);
  useEffect(() => {
    if (!hasNextPage || !focused || isFetchNextPageError) endPending.current = false;
    if (!isFetching && endPending.current) {
      endPending.current = false;
      loadNextPage();
    }
  }, [focused, hasNextPage, isFetching, isFetchNextPageError, loadNextPage]);

  const loading = recommendations.isLoading || (recommendations.usingFallback && newest.isLoading);
  const movies = recommendations.movies;

  return (
    <View style={styles.page}>
      <TopBar title={t.hub.youMayLike} onBack={() => navigation.goBack()} />
      {loading ? (
        <View
          style={styles.loading}
          accessibilityRole="progressbar"
          accessibilityLabel={t.common.loading}
        >
          <ActivityIndicator color={theme.colors.textMuted} />
        </View>
      ) : movies.length > 0 ? (
        <FlatList
          key={grid.columns}
          data={movies}
          numColumns={grid.columns}
          keyExtractor={(movie) => movie.id}
          renderItem={renderItem}
          onEndReached={isFetchNextPageError ? undefined : loadNextPage}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            <NextPageFooter
              grid={grid}
              kind="poster"
              loading={isFetchingNextPage}
              failed={isFetchNextPageError}
              onRetry={loadNextPage}
            />
          }
          columnWrapperStyle={{ gap: grid.gap }}
          contentContainerStyle={{
            rowGap: grid.gap,
            paddingTop: theme.spacing.md,
            paddingBottom: bottom,
            paddingLeft: insets.left + grid.contentPadding,
            paddingRight: insets.right + grid.contentPadding,
          }}
        />
      ) : recommendations.usingFallback && newest.isError ? (
        <EmptyState
          message={t.common.somethingWentWrong}
          icon="alert-circle-outline"
          actionLabel={t.common.retry}
          onAction={() => void newest.refetch()}
          tone={theme.colors.danger}
        />
      ) : (
        <EmptyState message={t.hub.emptyMoviesBody} icon="film-outline" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  loading: { flex: 1, justifyContent: "center", alignItems: "center" },
});
