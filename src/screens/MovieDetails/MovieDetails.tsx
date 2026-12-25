import { useCallback, useMemo, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Share, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { useAnimatedRef, useReducedMotion } from "react-native-reanimated";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { CompositeScreenProps } from "@react-navigation/native";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { ThemedText } from "@/components/ui/ThemedText";
import { FadeInView } from "@/components/ui/FadeInView";
import { TopBar } from "@/components/layout/TopBar";
import { GlassBarBackground, GlassScrollFeed, GlassTarget, useGlassBar } from "@/components/layout/GlassBar";
import { MovieArtworkOpening } from "@/components/detail/MovieArtworkOpening";
import { TitleHero, TitleHeroSkeleton, type HeroTag } from "@/components/detail/TitleHero";
import { DetailCard, FactTiles, OpenRow, type DetailRow, type FactItem } from "@/components/detail/DetailBody";
import { ExpandableText } from "@/components/detail/ExpandableText";
import { CastRail } from "@/components/detail/CastRail";
import { LandscapeRail, type LandscapeItem } from "@/components/movie/LandscapeRail";
import { qualityBadgeLabel } from "@/components/movie/mediaItems";
import { CommentsSection, useCommentTotal } from "@/components/comments/CommentsSection";
import { KeyboardLiftScrollView } from "@/components/common/KeyboardLiftScrollView";
import { useMovie, useMovies } from "@/hooks/useMovies";
import { DownloadSheet } from "@/downloads/DownloadSheet";
import { resume } from "@/downloads/downloads";
import { canDownload, downloadPreview, showDownloadButtons } from "@/downloads/native";
import { useTitleDownload } from "@/downloads/useTitleDownload";
import { useSubscriptionStatus } from "@/hooks/useSubscription";
import { useIsInWatchlist, useToggleWatchlist } from "@/hooks/useWatchlist";
import { useDockClearance } from "@/hooks/useDockClearance";
import { useLanguage } from "@/localization/LanguageProvider";
import { formatDuration } from "@/utils/format";
import { AGE_RATING_LABELS } from "@/utils/ageRating";
import { hasAccess, movieAccessType } from "@/utils/access";
import { localizedDescription } from "@/utils/localizedDescription";
import { mediaTypeLabel } from "@/utils/mediaType";
import { theme } from "@/theme";
import type { MediaDetailParamList, MainTabParamList, RootStackParamList } from "@/navigation/types";
import type { MovieActorRef } from "@/types/movie";
import type { MovieCategoryRef } from "@/types/category";

type Props = CompositeScreenProps<
  NativeStackScreenProps<MediaDetailParamList, "MovieDetails">,
  CompositeScreenProps<
    BottomTabScreenProps<MainTabParamList>,
    NativeStackScreenProps<RootStackParamList>
  >
>;

/** The landscape cards of "You may also like". */
const ALSO_LIKE_WIDTH = 210;

export function MovieDetailsScreen({ route, navigation }: Props) {
  const { movieId, artworkOrigin } = route.params;
  const reduceMotion = useReducedMotion();
  const openingArtwork = reduceMotion ? undefined : artworkOrigin;
  const { t, language } = useLanguage();
  const dockClearance = useDockClearance();
  const movieQuery = useMovie(movieId);
  const subscriptionQuery = useSubscriptionStatus();
  const isFavorite = useIsInWatchlist(movieId);
  const toggleWatchlist = useToggleWatchlist();
  const commentTotal = useCommentTotal({ movieId });
  const [commentsOpen, setCommentsOpen] = useState(false);
  // An animated ref, so the glass bar can follow this page's scroll on the UI thread.
  const scrollRef = useAnimatedRef<ScrollViewInstance>();
  // The glass bar (components/layout/GlassBar): back and share float over the
  // hero, clear at the top, the scroll-edge fade behind them once the page
  // scrolls under them.
  const glass = useGlassBar();

  const movie = movieQuery.data;
  const canWatch = !!movie && hasAccess(movieAccessType(movie), subscriptionQuery.data?.isActive ?? false);

  // Don't ASK until the movie's own category is known. This key would
  // otherwise start category-less (the movie hasn't resolved yet on first
  // render, and ["movie", id] is never pre-filled by a list), spending a whole
  // request on the generic top-10 that the guard below has already decided
  // never to show, and then fire a second one when the category arrived.
  const similarCategoryId = movie?.categories[0]?.id;
  const similarQuery = useMovies(
    { categoryId: similarCategoryId, limit: 10 },
    { enabled: !!similarCategoryId },
  );
  const popularQuery = useMovies(
    { categoryId: similarCategoryId, sort: "mostViewed", limit: 10 },
    { enabled: !!similarCategoryId },
  );

  /**
   * "You may also like": the same category, then its most watched, each title
   * once and never this one. `useMovies` keeps the previous key's data on
   * screen while the next key loads — right for a search field, wrong here: a
   * held-over list from another key is not a slow row, it is a wrong one.
   */
  const alsoLike = useMemo<LandscapeItem[]>(() => {
    const found = [
      ...(similarQuery.isPlaceholderData ? [] : (similarQuery.data?.items ?? [])),
      ...(popularQuery.isPlaceholderData ? [] : (popularQuery.data?.items ?? [])),
    ];
    const shown = new Set([movieId]);
    const items: LandscapeItem[] = [];
    for (const m of found) {
      if (shown.has(m.id)) continue;
      shown.add(m.id);
      items.push({
        key: m.id,
        title: m.title,
        imageUrl: m.coverUrl ?? m.posterUrl,
        accessType: m.accessType,
        rating: m.rating > 0 ? m.rating : null,
        meta: [m.releaseYear || null, m.genre],
        onPress: () => navigation.push("MovieDetails", { movieId: m.id }),
      });
    }
    return items;
  }, [
    similarQuery.isPlaceholderData,
    similarQuery.data,
    popularQuery.isPlaceholderData,
    popularQuery.data,
    movieId,
    navigation,
  ]);

  const handleWatch = () => navigation.getParent()?.navigate("Player", { movieId });
  const handleSubscribe = useCallback(() => navigation.navigate("Subscribe"), [navigation]);
  const handleShare = () => {
    if (movie) Share.share({ message: movie.title }).catch(() => {});
  };
  // Memoized: it is the cast row's onPress, which is a FlatList cell prop — a
  // fresh identity every render would rebuild every cell.
  const goToActorDetails = useCallback(
    (actor: MovieActorRef) => navigation.navigate("ActorDetails", { actorId: actor.id }),
    [navigation],
  );
  const goToCategory = useCallback(
    (category: MovieCategoryRef) => navigation.navigate("CategoryDetail", { categoryId: category.id }),
    [navigation],
  );

  const download = useTitleDownload(movieId);
  const [pickingQuality, setPickingQuality] = useState(false);
  const handleDownload = () => {
    if (!movie) return;
    if (downloadPreview) return Alert.alert(t.downloads.download, t.downloads.expoGoOnly);
    if (download.item?.state === "failed") void resume(download.item);
    else if (download.item) navigation.navigate("OfflineLibrary");
    else if (subscriptionQuery.data && !subscriptionQuery.data.isActive) handleSubscribe();
    else setPickingQuality(true);
  };

  if (movieQuery.isLoading) {
    return (
      <View style={styles.container}>
        <TitleHeroSkeleton artUrl={openingArtwork?.artUrl} />
        {openingArtwork && <MovieArtworkOpening key={movieId} origin={openingArtwork} />}
        <TopBar transparent onBack={() => navigation.goBack()} backAccessibilityLabel={t.common.back} />
      </View>
    );
  }

  if (movieQuery.isError || !movie) {
    return (
      <View style={styles.center}>
        <ThemedText variant="body" color={theme.colors.textBody}>
          {t.common.somethingWentWrong}
        </ThemedText>
        <TopBar transparent onBack={() => navigation.goBack()} backAccessibilityLabel={t.common.back} />
      </View>
    );
  }

  // Categories open their page; a movie without any still says its genre.
  const tags: HeroTag[] = movie.categories.length
    ? movie.categories.map((category) => ({
        key: category.id,
        label: category.name,
        onPress: () => goToCategory(category),
      }))
    : movie.genre
      ? [{ key: "genre", label: movie.genre }]
      : [];

  const facts: FactItem[] = [];
  if (movie.rating > 0) facts.push({ key: "rating", label: t.movie.statRating, value: movie.rating.toFixed(1), gold: true });
  if (movie.releaseYear) facts.push({ key: "year", label: t.movie.statYear, value: String(movie.releaseYear) });
  const length = formatDuration(movie.duration);
  if (length) facts.push({ key: "length", label: t.movie.statLength, value: length });
  if (movie.ageRating) {
    facts.push({ key: "age", label: t.movie.statAge, value: AGE_RATING_LABELS[movie.ageRating] ?? movie.ageRating });
  }

  // The genre gets its own row only when the line under the title shows categories that don't say it.
  const extraGenre =
    movie.categories.length > 0 && !movie.categories.some((c) => c.name.toLowerCase() === movie.genre.toLowerCase())
      ? movie.genre
      : null;
  const rows: DetailRow[] = [
    { key: "director", label: t.movie.director, value: movie.director },
    { key: "genre", label: t.search.filterGenre, value: extraGenre },
    { key: "type", label: t.movie.type, value: mediaTypeLabel(t, movie.country, "movie") },
    { key: "language", label: t.movie.language, value: movie.language },
    { key: "quality", label: t.player.quality, value: qualityBadgeLabel(movie.maxQuality) },
  ].filter((row): row is DetailRow => !!row.value);

  // In the app language, or the other one when that is all the movie has.
  const story = localizedDescription(movie, language)?.trim();
  const commentsLabel = commentTotal === null ? t.comments.heading : `${t.comments.heading} (${commentTotal})`;

  return (
    <View style={styles.container}>
      {/* The comment composer at the foot of this page is the only text input
          on a detail screen — on iOS nothing lifts it clear of the keyboard
          without this. Android resizes the window itself (adjustResize in the
          manifest), so it takes no behavior, same as AuthScreenShell. */}
      <GlassTarget targetRef={glass.blurTarget}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <KeyboardLiftScrollView
            ref={scrollRef}
            // Every frame: the glass bar follows this scroll (GlassScrollFeed).
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scroll}
            // Without this the first tap on "Post" only dismisses the keyboard.
            keyboardShouldPersistTaps="handled"
          >
            <TitleHero
              title={movie.title}
              revealCopy={!!openingArtwork}
              artUrl={movie.posterUrl ?? movie.coverUrl}
              accessType={movieAccessType(movie)}
              tags={tags}
              action={
                canWatch
                  ? {
                      kind: "play",
                      label: t.movie.playAction,
                      onPress: handleWatch,
                      accessibilityLabel: `${movie.title}, ${t.movie.watchButton}`,
                    }
                  : {
                      kind: "locked",
                      label: t.series.subscribeToWatch,
                      onPress: handleSubscribe,
                      accessibilityLabel: t.movie.subscriptionLocked,
                    }
              }
              leading={{
                icon: isFavorite ? "heart" : "heart-outline",
                iconColor: isFavorite ? theme.colors.primary : undefined,
                label: t.movie.favoritesAction,
                accessibilityLabel: isFavorite ? t.movie.removeFromFavorites : t.movie.addToFavorites,
                selected: isFavorite,
                onPress: () => toggleWatchlist.mutate(movieId),
              }}
              trailing={
                showDownloadButtons
                  ? { icon: download.icon, iconColor: download.color, label: download.label, onPress: handleDownload }
                  : null
              }
            />

            <FadeInView style={[styles.panel, { paddingBottom: dockClearance }]}>
              {facts.length > 0 && (
                <View style={styles.block}>
                  <FactTiles items={facts} />
                </View>
              )}

              {story ? (
                <View style={styles.block}>
                  <ThemedText variant="section" accessibilityRole="header">
                    {t.movie.story}
                  </ThemedText>
                  <ExpandableText
                    text={story}
                    moreLabel={t.common.showMore}
                    lessLabel={t.common.showLess}
                    style={styles.story}
                  />
                </View>
              ) : null}

              {/* Nothing at all when the catalogue carries no cast. */}
              {!!movie.actors?.length && (
                <CastRail title={t.movie.cast} actors={movie.actors} onPress={goToActorDetails} />
              )}

              {rows.length > 0 && (
                <View style={styles.block}>
                  <DetailCard rows={rows} />
                </View>
              )}

              {alsoLike.length > 0 && (
                <LandscapeRail title={t.movie.alsoLike} items={alsoLike} cardWidth={ALSO_LIKE_WIDTH} />
              )}

              {commentsOpen ? (
                <CommentsSection movieId={movieId} />
              ) : (
                <View style={styles.block}>
                  <OpenRow label={commentsLabel} onPress={() => setCommentsOpen(true)} />
                </View>
              )}
            </FadeInView>
          </KeyboardLiftScrollView>
          <GlassScrollFeed scrollRef={scrollRef} scrollY={glass.scrollY} />
        </KeyboardAvoidingView>
      </GlassTarget>

      {openingArtwork && <MovieArtworkOpening key={movieId} origin={openingArtwork} />}
      <GlassBarBackground scrollY={glass.scrollY} height={glass.barHeight} blurTarget={glass.blurTarget} />
      <TopBar
        transparent
        touchThrough
        onLayout={glass.onBarLayout}
        onBack={() => navigation.goBack()}
        backAccessibilityLabel={t.common.back}
        rightIcon="share-outline"
        onRightPress={handleShare}
        rightAccessibilityLabel={t.movie.share}
      />
      {canDownload && (
        <DownloadSheet
          visible={pickingQuality}
          heading={movie.title}
          items={[{ movieId, title: movie.title, posterUrl: movie.posterUrl ?? movie.coverUrl }]}
          onClose={() => setPickingQuality(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  flex: { flex: 1 },
  center: {
    flex: 1,
    backgroundColor: theme.colors.background,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.layout.screenPadding,
  },
  scroll: { flexGrow: 1 },
  /** The rounded panel under the poster; it runs to the foot of the page. */
  panel: {
    flexGrow: 1,
    gap: 24,
    marginTop: 16,
    paddingTop: 20,
    borderTopLeftRadius: theme.radius["3xl"],
    borderTopRightRadius: theme.radius["3xl"],
    backgroundColor: theme.colors.surface,
  },
  block: { paddingHorizontal: theme.layout.screenPadding },
  story: { marginTop: 8 },
});
