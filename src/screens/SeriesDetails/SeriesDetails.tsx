import { useCallback, useMemo, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from "react-native";
import { useAnimatedRef } from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
// Deep import, not the "@expo/vector-icons" root: that barrel statically
// require()s all 15 icon sets, bundling 19 TTFs (4 MB). Don't "tidy" it back.
import Ionicons from "@expo/vector-icons/Ionicons";
import { useFocusEffect } from "@react-navigation/native";
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { CompositeScreenProps } from "@react-navigation/native";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { ThemedText } from "@/components/ui/ThemedText";
import { Button } from "@/components/ui/Button";
import { FadeInView } from "@/components/ui/FadeInView";
import { TopBar } from "@/components/layout/TopBar";
import { GlassBarBackground, GlassScrollFeed, GlassTarget, useGlassBar } from "@/components/layout/GlassBar";
import { TitleHero, TitleHeroSkeleton, type HeroAction, type HeroTag } from "@/components/detail/TitleHero";
import {
  DetailCard,
  FactTiles,
  OpenRow,
  UnlockedNote,
  type DetailRow,
  type FactItem,
} from "@/components/detail/DetailBody";
import { ExpandableText } from "@/components/detail/ExpandableText";
import { CastRail } from "@/components/detail/CastRail";
import {
  EPISODE_COMPLETED_THRESHOLD,
  SeasonEpisodeItem,
  SeasonEpisodeSkeleton,
} from "@/components/series/SeasonEpisodeItem";
import { LandscapeRail, type LandscapeItem } from "@/components/movie/LandscapeRail";
import { CommentsSection } from "@/components/comments/CommentsSection";
import { KeyboardLiftScrollView } from "@/components/common/KeyboardLiftScrollView";
import { Chip } from "@/components/common/Chip";
import { useSeries, useEpisodes, usePlayerEpisodes } from "@/hooks/useSeries";
import { DownloadSheet, type DownloadRequestItem } from "@/downloads/DownloadSheet";
import { EpisodeDownloadButton } from "@/downloads/EpisodeDownloadButton";
import { canDownload, downloadPreview, showDownloadButtons } from "@/downloads/native";
import { useSeasonDownload } from "@/downloads/useTitleDownload";
import { seriesService } from "@/services/series.service";
import { useSubscriptionStatus } from "@/hooks/useSubscription";
import { useIsInWatchlist, useToggleWatchlist } from "@/hooks/useWatchlist";
import { useDockClearance } from "@/hooks/useDockClearance";
import { useLanguage } from "@/localization/LanguageProvider";
import { AGE_RATING_LABELS } from "@/utils/ageRating";
import { hasAccess } from "@/utils/access";
import { localizedDescription } from "@/utils/localizedDescription";
import { mediaTypeLabel } from "@/utils/mediaType";
import { theme, withAlpha } from "@/theme";
import type { MediaDetailParamList, MainTabParamList, RootStackParamList } from "@/navigation/types";
import type { Movie, MovieActorRef } from "@/types/movie";
import type { MovieCategoryRef } from "@/types/category";
import type { PaginatedResponse } from "@/types/api";
import type { PlayerEpisodeProgress, SeriesListItem, SeriesQuery } from "@/types/series";

type Props = CompositeScreenProps<
  NativeStackScreenProps<MediaDetailParamList, "SeriesDetails">,
  CompositeScreenProps<BottomTabScreenProps<MainTabParamList>, NativeStackScreenProps<RootStackParamList>>
>;

/** The landscape cards of "You may also like". */
const ALSO_LIKE_WIDTH = 210;
/** Episodes shown before "Show all". */
const EPISODE_PREVIEW = 3;
const EPISODE_SKELETONS = [0, 1, 2];

/** How many of the show's categories "Similar" asks about, and how many series per category. */
const SIMILAR_CATEGORY_MAX = 3;
const SIMILAR_PER_CATEGORY = 12;
/** The row as long as it used to be at most (the newest 20, minus this show). */
const SIMILAR_MAX = 20;
const SIMILAR_STALE_TIME_MS = 60_000;

/** Module-level so React Query re-runs it only when a category's answer changes. */
function combineSimilarPages(results: UseQueryResult<PaginatedResponse<SeriesListItem>>[]): SeriesListItem[][] {
  return results.map((result) => result.data?.items ?? []);
}

/** The categories' answers as one row: de-duplicated, without this show, newest first. */
function mergeSimilar(pages: SeriesListItem[][], currentId: string): SeriesListItem[] {
  const byId = new Map<string, SeriesListItem>();
  for (const page of pages) {
    for (const item of page) {
      if (item.id !== currentId && !byId.has(item.id)) byId.set(item.id, item);
    }
  }
  return [...byId.values()]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, SIMILAR_MAX);
}

/**
 * The series page: the poster with the Play pill, Favorites and the season's
 * download; then, on the panel below, the facts, the storyline, the season
 * buttons and the episodes as wide cards, similar series, and one row that opens
 * the cast, details and comments. ONE access gate covers the whole show — episodes are never
 * purchased individually.
 *
 * Progress comes from GET /series/:id/player-episodes (the player's own list,
 * same cache key), asked only when the viewer can watch. With it, Play resumes
 * the first unfinished episode; without it (still loading, failed, or locked)
 * Play keeps the old behaviour and opens S1 E1.
 */
export function SeriesDetailsScreen({ route, navigation }: Props) {
  const { seriesId } = route.params;
  const { t, language } = useLanguage();
  const dockClearance = useDockClearance();
  const seriesQuery = useSeries(seriesId);
  const episodesQuery = useEpisodes(seriesId);
  const subscriptionQuery = useSubscriptionStatus();
  const isFavorite = useIsInWatchlist(seriesId);
  const toggleWatchlist = useToggleWatchlist();
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [toDownload, setToDownload] = useState<{ heading: string; items: DownloadRequestItem[] } | null>(null);
  // An animated ref, so the glass bar can follow this page's scroll on the UI thread.
  const scrollRef = useAnimatedRef<ScrollViewInstance>();
  // The glass bar (components/layout/GlassBar): back and share float over the
  // hero, clear at the top, the scroll-edge fade behind them once the page
  // scrolls under them.
  const glass = useGlassBar();

  const series = seriesQuery.data;
  const isSubscribed = subscriptionQuery.data?.isActive ?? false;
  const canWatch = !!series && hasAccess(series.accessType, isSubscribed);

  const progressQuery = usePlayerEpisodes(canWatch ? seriesId : undefined);
  /**
   * Coming back from the player (a full-screen modal over this page) is a
   * focus event: the progress it just saved is pulled again so the bars and
   * the Play target are current. The first focus is the mount, which the
   * query already fetches for, and a locked viewer never asks at all.
   */
  const focusedOnce = useRef(false);
  const progressLive = useRef(false);
  progressLive.current = canWatch;
  const refetchProgress = progressQuery.refetch;
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      if (progressLive.current) refetchProgress();
    }, [refetchProgress]),
  );

  const progressById = useMemo(() => {
    const map = new Map<string, PlayerEpisodeProgress>();
    for (const season of progressQuery.data?.seasons ?? []) {
      for (const episode of season.episodes) {
        if (episode.watchProgress) map.set(episode.id, episode.watchProgress);
      }
    }
    return map;
  }, [progressQuery.data]);

  /**
   * "Similar": series sharing ANY of this show's categories, asked of the
   * server per category (GET /series?categoryId=, at most 3 categories in
   * parallel), merged, de-duplicated, this show dropped, newest first. The
   * old way filtered the 20 newest series on the phone, so once the catalogue
   * grew past a few dozen titles the row was almost always empty.
   */
  const similarCategoryIds = useMemo(
    () => (series?.categories ?? []).slice(0, SIMILAR_CATEGORY_MAX).map((c) => c.id),
    [series?.categories],
  );
  const similarPages = useQueries({
    queries: similarCategoryIds.map((categoryId) => {
      const query: SeriesQuery = { categoryId, limit: SIMILAR_PER_CATEGORY };
      return {
        // useSeriesList's own key shape, so the two share a cache entry.
        queryKey: ["series", query] as const,
        queryFn: ({ signal }: { signal: AbortSignal }) => seriesService.getSeries(query, { signal }),
        staleTime: SIMILAR_STALE_TIME_MS,
      };
    }),
    combine: combineSimilarPages,
  });
  const alsoLike = useMemo<LandscapeItem[]>(
    () =>
      mergeSimilar(similarPages, seriesId).map((item) => ({
        key: item.id,
        title: item.title,
        imageUrl: item.coverUrl ?? item.posterUrl,
        accessType: item.accessType,
        rating: item.rating > 0 ? item.rating : null,
        meta: [item.releaseYear || null, t.series.episodeCount.replace("{n}", String(item.episodeCount))],
        onPress: () => navigation.push("SeriesDetails", { seriesId: item.id }),
      })),
    [similarPages, seriesId, t, navigation],
  );

  const seasons = useMemo(() => {
    const episodes = episodesQuery.data ?? [];
    const grouped = new Map<number, Movie[]>();
    for (const ep of episodes) {
      const season = ep.seasonNumber ?? 1;
      const list = grouped.get(season) ?? [];
      list.push(ep);
      grouped.set(season, list);
    }
    return Array.from(grouped.entries())
      .sort(([a], [b]) => a - b)
      .map(([seasonNumber, eps]) => ({
        seasonNumber,
        episodes: eps.sort((a, b) => (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0)),
      }));
  }, [episodesQuery.data]);

  const firstEpisode = seasons[0]?.episodes[0];
  const activeSeason = seasons.find((s) => s.seasonNumber === selectedSeason) ?? seasons[0];
  const episodeCount = seasons.reduce((total, season) => total + season.episodes.length, 0);
  // A pending or failed episode fetch is NOT an empty series — the CTA and the
  // list below have to say so, instead of claiming "no episodes yet".
  const episodesPending = episodesQuery.isLoading;
  const episodesFailed = episodesQuery.isError;
  const episodesUnknown = episodesPending || episodesFailed;

  const activeIds = useMemo(() => activeSeason?.episodes.map((episode) => episode.id) ?? [], [activeSeason]);
  const seasonDownload = useSeasonDownload(activeIds);

  /**
   * What Play opens. Progress known → the first episode (season order) that
   * is not yet watched to 95%, and "Continue" once anything has been started;
   * every episode finished → back to S1 E1. Progress unknown → S1 E1, exactly
   * as before.
   */
  const playTarget = useMemo(() => {
    if (!firstEpisode) return null;
    if (!progressQuery.isSuccess) return { episode: firstEpisode, resuming: false };
    const ordered = seasons.flatMap((season) => season.episodes);
    const percentOf = (episode: Movie) => progressById.get(episode.id)?.progressPercent ?? 0;
    const started = ordered.some((episode) => percentOf(episode) > 0);
    const firstUnfinished = ordered.find((episode) => percentOf(episode) < EPISODE_COMPLETED_THRESHOLD);
    return { episode: firstUnfinished ?? firstEpisode, resuming: started && !!firstUnfinished };
  }, [firstEpisode, progressQuery.isSuccess, seasons, progressById]);

  const handleWatch = () => {
    if (playTarget) navigation.getParent()?.navigate("Player", { movieId: playTarget.episode.id });
  };
  // Stable, because a whole season of `SeasonEpisodeItem`s is rendered in flow
  // below and those cards are memoized: a fresh handler here would defeat the
  // memo on every card for a screen render that changed one thing.
  const handleSubscribe = useCallback(() => navigation.navigate("Subscribe"), [navigation]);
  const startDownload = (heading: string, episodes: Movie[]) => {
    if (!series) return;
    if (downloadPreview) return Alert.alert(t.downloads.download, t.downloads.expoGoOnly);
    if (subscriptionQuery.data && !isSubscribed) return handleSubscribe();
    setToDownload({
      heading,
      items: episodes.map((episode) => ({
        movieId: episode.id,
        title: episode.title,
        posterUrl: series.posterUrl ?? episode.posterUrl,
        seriesId,
        seriesTitle: series.title,
        episodeLabel: `S${episode.seasonNumber ?? 1} · E${episode.episodeNumber}`,
      })),
    });
  };
  const handleEpisodePress = useCallback(
    (episodeId: string) => navigation.getParent()?.navigate("Player", { movieId: episodeId }),
    [navigation],
  );
  const handleShare = () => {
    if (series) Share.share({ message: series.title }).catch(() => {});
  };
  // Memoized: it is the cast row's onPress, which is a FlatList cell prop — a
  // fresh identity every render would rebuild every cell (same as MovieDetails).
  const goToActorDetails = useCallback(
    (actor: MovieActorRef) => navigation.navigate("ActorDetails", { actorId: actor.id }),
    [navigation],
  );
  const goToCategory = useCallback(
    (category: MovieCategoryRef) => navigation.navigate("CategoryDetail", { categoryId: category.id }),
    [navigation],
  );
  const chooseSeason = (seasonNumber: number) => {
    setSelectedSeason(seasonNumber);
    setShowAll(false);
  };

  if (seriesQuery.isLoading) {
    return (
      <View style={styles.container}>
        <TitleHeroSkeleton />
        <TopBar transparent onBack={() => navigation.goBack()} backAccessibilityLabel={t.common.back} />
      </View>
    );
  }

  if (seriesQuery.isError || !series) {
    return (
      <View style={styles.center}>
        <Ionicons name="cloud-offline-outline" size={34} color={theme.colors.textFaint} />
        <ThemedText variant="body" color={theme.colors.textBody} style={styles.centerText}>
          {t.common.somethingWentWrong}
        </ThemedText>
        <TopBar transparent onBack={() => navigation.goBack()} backAccessibilityLabel={t.common.back} />
      </View>
    );
  }

  const episodeCode = (episode: Movie) =>
    episode.episodeNumber != null
      ? t.series.episodeCode
          .replace("{s}", String(episode.seasonNumber ?? 1))
          .replace("{e}", String(episode.episodeNumber))
      : null;

  // The Play pill hides only when the episode list is KNOWN to be empty.
  let heroAction: HeroAction | null = null;
  if (!canWatch) {
    heroAction = { kind: "locked", label: t.series.subscribeToWatch, onPress: handleSubscribe };
  } else if (episodesPending) {
    heroAction = { kind: "busy", label: t.series.startWatching };
  } else if (episodesFailed) {
    heroAction = { kind: "disabled", label: t.movie.playAction };
  } else if (playTarget) {
    const { episode, resuming } = playTarget;
    const action = resuming ? t.series.continueWatching : t.series.startWatching;
    const code = episodeCode(episode);
    heroAction = {
      kind: "play",
      label: code
        ? (resuming ? t.series.continueCode : t.series.playCode).replace("{code}", code)
        : resuming
          ? t.series.continueWatching
          : t.movie.playAction,
      onPress: handleWatch,
      accessibilityLabel:
        episode.episodeNumber != null
          ? t.series.playEpisodeA11y
              .replace("{action}", action)
              .replace("{title}", series.title)
              .replace("{s}", String(episode.seasonNumber ?? 1))
              .replace("{e}", String(episode.episodeNumber))
          : `${action}, ${series.title}`,
    };
  }

  // Categories open their page; a show without any still says its genre.
  const tags: HeroTag[] = series.categories.length
    ? series.categories.map((category) => ({
        key: category.id,
        label: category.name,
        onPress: () => goToCategory(category),
      }))
    : series.genre
      ? [{ key: "genre", label: series.genre }]
      : [];
  if (!episodesUnknown && seasons.length > 0) {
    tags.push({
      key: "seasons",
      label:
        seasons.length === 1 ? t.series.seasonCountOne : t.series.seasonCount.replace("{n}", String(seasons.length)),
    });
  }

  // The round download button takes the whole of the season being looked at.
  const seasonName = activeSeason ? t.series.season.replace("{n}", String(activeSeason.seasonNumber)) : "";
  const allSaved = seasonDownload.missing.length === 0;
  const seasonAction =
    showDownloadButtons && activeSeason
      ? {
          icon: !allSaved
            ? ("download-outline" as const)
            : seasonDownload.ready
              ? ("checkmark-circle" as const)
              : ("arrow-down-circle" as const),
          iconColor: !allSaved ? undefined : seasonDownload.ready ? theme.colors.success : theme.colors.primary,
          label: seasonName,
          accessibilityLabel: !allSaved
            ? `${t.downloads.downloadSeason}, ${seasonName}`
            : `${seasonDownload.ready ? t.downloads.downloaded : t.downloads.downloading}, ${seasonName}`,
          onPress: () => {
            if (allSaved) navigation.navigate("OfflineLibrary");
            else
              startDownload(
                `${series.title} · ${seasonName}`,
                activeSeason.episodes.filter((episode) => seasonDownload.missing.includes(episode.id)),
              );
          },
        }
      : null;

  const facts: FactItem[] = [];
  if (series.rating > 0) facts.push({ key: "rating", label: t.movie.statRating, value: series.rating.toFixed(1), gold: true });
  if (series.releaseYear) facts.push({ key: "year", label: t.movie.statYear, value: String(series.releaseYear) });
  // Only once it is actually known — never a half-truth. (The season count is under the title.)
  if (!episodesUnknown && episodeCount > 0) {
    facts.push({ key: "episodes", label: t.series.episodesStat, value: String(episodeCount) });
  }
  if (series.ageRating) {
    facts.push({ key: "age", label: t.movie.statAge, value: AGE_RATING_LABELS[series.ageRating] ?? series.ageRating });
  }

  // The genre gets its own row only when the line under the title shows categories that don't say it.
  const extraGenre =
    series.categories.length > 0 && !series.categories.some((c) => c.name.toLowerCase() === series.genre.toLowerCase())
      ? series.genre
      : null;
  const rows: DetailRow[] = [
    { key: "genre", label: t.search.filterGenre, value: extraGenre },
    { key: "type", label: t.series.type, value: mediaTypeLabel(t, series.country, "series") },
    { key: "language", label: t.movie.language, value: series.language },
  ].filter((row): row is DetailRow => !!row.value);

  // In the app language, or the other one when that is all the show has.
  const story = localizedDescription(series, language)?.trim();
  const unlocked = isSubscribed && series.accessType === "SUBSCRIPTION";
  const seasonEpisodes = activeSeason?.episodes ?? [];
  const shownEpisodes = showAll ? seasonEpisodes : seasonEpisodes.slice(0, EPISODE_PREVIEW);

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
              title={series.title}
              artUrl={series.posterUrl ?? series.coverUrl}
              accessType={series.accessType}
              tags={tags}
              action={heroAction}
              leading={{
                icon: isFavorite ? "heart" : "heart-outline",
                iconColor: isFavorite ? theme.colors.primary : undefined,
                label: t.movie.favoritesAction,
                accessibilityLabel: isFavorite ? t.movie.removeFromFavorites : t.movie.addToFavorites,
                selected: isFavorite,
                onPress: () => toggleWatchlist.mutate(seriesId),
              }}
              trailing={seasonAction}
              fallbackIcon="tv-outline"
            />

            <FadeInView style={[styles.panel, { paddingBottom: dockClearance }]}>
              {/* First, as on the movie page: what kind of thing this is, before the storyline. */}
              {facts.length > 0 && (
                <View style={styles.block}>
                  <FactTiles items={facts} />
                </View>
              )}

              {(!!story || unlocked) && (
                <View style={[styles.block, styles.about]}>
                  <ExpandableText
                    text={story}
                    moreLabel={t.common.showMore}
                    lessLabel={t.common.showLess}
                    style={styles.story}
                  />
                  {unlocked && <UnlockedNote text={t.series.unlockedNote} />}
                </View>
              )}

              <View style={styles.episodes}>
                <View style={styles.seasonRow}>
                  {seasons.length > 1 && !episodesUnknown ? (
                    <View style={styles.seasonScroll}>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.seasonChips}
                      >
                        {seasons.map((season) => (
                          <Chip
                            key={season.seasonNumber}
                            label={t.series.season.replace("{n}", String(season.seasonNumber))}
                            selected={season.seasonNumber === activeSeason?.seasonNumber}
                            onPress={() => chooseSeason(season.seasonNumber)}
                            style={styles.seasonChip}
                          />
                        ))}
                      </ScrollView>
                      {/* A season button past the edge fades out instead of being cut off beside the count. */}
                      <LinearGradient
                        pointerEvents="none"
                        colors={[withAlpha(theme.colors.surface, 0), theme.colors.surface]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 0 }}
                        style={styles.seasonFade}
                      />
                    </View>
                  ) : (
                    <ThemedText variant="section" accessibilityRole="header" style={styles.episodesTitle}>
                      {t.series.episodesTitle}
                    </ThemedText>
                  )}
                  {!episodesUnknown && activeSeason ? (
                    <ThemedText variant="caption" tabular color={theme.colors.textFaint}>
                      {t.series.episodeCount.replace("{n}", String(activeSeason.episodes.length))}
                    </ThemedText>
                  ) : null}
                </View>

                {episodesPending ? (
                  <View style={styles.episodeList} accessibilityLabel={t.common.loading} accessible>
                    {EPISODE_SKELETONS.map((key) => (
                      <SeasonEpisodeSkeleton key={key} />
                    ))}
                  </View>
                ) : episodesFailed ? (
                  <View style={styles.episodesState} accessibilityRole="alert">
                    <Ionicons name="cloud-offline-outline" size={30} color={theme.colors.textFaint} />
                    <ThemedText variant="body" color={theme.colors.textBody} style={styles.centerText}>
                      {t.series.episodesLoadError}
                    </ThemedText>
                    <Button
                      title={t.common.retry}
                      variant="secondary"
                      icon="refresh"
                      onPress={() => {
                        episodesQuery.refetch();
                      }}
                    />
                  </View>
                ) : activeSeason ? (
                  <View style={styles.episodeList}>
                    {shownEpisodes.map((episode) => {
                      const progress = progressById.get(episode.id);
                      // Episodes are movie rows, so they carry both texts too.
                      const description = localizedDescription(episode, language)?.trim();
                      return (
                        <View key={episode.id}>
                          <SeasonEpisodeItem
                            episodeId={episode.id}
                            title={episode.title}
                            episodeNumber={episode.episodeNumber}
                            durationMinutes={episode.duration}
                            thumbnailUrl={episode.coverUrl ?? episode.posterUrl}
                            locked={!canWatch}
                            onLockedPress={handleSubscribe}
                            onPress={handleEpisodePress}
                            progressPercent={progress?.progressPercent ?? null}
                            lastPositionSeconds={progress?.lastPositionSeconds ?? null}
                          />
                          {(!!description || showDownloadButtons) && (
                            <View style={styles.episodeFooter}>
                              <ThemedText
                                variant="caption"
                                weight="regular"
                                numberOfLines={2}
                                color={theme.colors.textMuted}
                                style={styles.episodeText}
                              >
                                {description}
                              </ThemedText>
                              {showDownloadButtons && (
                                <EpisodeDownloadButton
                                  episodeId={episode.id}
                                  title={episode.title}
                                  onOpenDownloads={() => navigation.navigate("OfflineLibrary")}
                                  onStart={() => startDownload(episode.title, [episode])}
                                />
                              )}
                            </View>
                          )}
                        </View>
                      );
                    })}
                    {shownEpisodes.length < seasonEpisodes.length && (
                      <Button
                        title={t.series.showAll.replace("{n}", String(seasonEpisodes.length))}
                        variant="outline"
                        size="lg"
                        labelLines={2}
                        onPress={() => setShowAll(true)}
                        style={styles.showAll}
                      />
                    )}
                  </View>
                ) : (
                  <View style={styles.episodesState}>
                    <Ionicons name="albums-outline" size={30} color={theme.colors.textFaint} />
                    <ThemedText variant="body" color={theme.colors.textBody} style={styles.centerText}>
                      {t.series.episodesEmpty}
                    </ThemedText>
                  </View>
                )}
              </View>

              {alsoLike.length > 0 && (
                <LandscapeRail title={t.movie.alsoLike} items={alsoLike} cardWidth={ALSO_LIKE_WIDTH} />
              )}

              {moreOpen ? (
                <>
                  {/* Nothing at all when the show carries no cast. */}
                  {!!series.actors?.length && (
                    <CastRail title={t.movie.cast} actors={series.actors} onPress={goToActorDetails} />
                  )}
                  {rows.length > 0 && (
                    <View style={styles.block}>
                      <DetailCard rows={rows} />
                    </View>
                  )}
                  <CommentsSection seriesId={seriesId} />
                </>
              ) : (
                <View style={styles.block}>
                  <OpenRow label={t.series.moreRow} onPress={() => setMoreOpen(true)} />
                </View>
              )}
            </FadeInView>
          </KeyboardLiftScrollView>
          <GlassScrollFeed scrollRef={scrollRef} scrollY={glass.scrollY} />
        </KeyboardAvoidingView>
      </GlassTarget>
      {canDownload && (
        <DownloadSheet
          visible={toDownload !== null}
          heading={toDownload?.heading ?? ""}
          items={toDownload?.items ?? []}
          onClose={() => setToDownload(null)}
        />
      )}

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
    gap: 12,
    padding: theme.layout.screenPadding,
  },
  centerText: { textAlign: "center" },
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
  about: { gap: 12 },
  story: { marginTop: 0 },
  episodes: { gap: 16 },
  seasonRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingRight: theme.layout.screenPadding },
  seasonScroll: { flex: 1 },
  seasonChips: { gap: theme.spacing.sm, paddingLeft: theme.layout.screenPadding, paddingRight: theme.spacing.lg },
  seasonFade: { position: "absolute", top: 0, bottom: 0, right: 0, width: theme.spacing.lg },
  seasonChip: { minHeight: theme.layout.minTouch, paddingHorizontal: 18, borderRadius: theme.radius["2xl"] },
  episodesTitle: { flex: 1, paddingLeft: theme.layout.screenPadding },
  episodeList: { gap: 18, paddingHorizontal: theme.layout.screenPadding },
  episodeFooter: { flexDirection: "row", alignItems: "flex-start", gap: theme.spacing.sm, marginTop: theme.spacing.sm },
  episodeText: { flex: 1 },
  showAll: { borderRadius: 26 },
  episodesState: {
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingVertical: theme.spacing.xl,
    paddingHorizontal: theme.layout.screenPadding,
  },
});
