import { useCallback, useMemo, useRef, useState } from "react";
import { Linking, StyleSheet, View, useWindowDimensions, type FlatListProps, type LayoutChangeEvent, type ViewInstance } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useIsFocused, type CompositeScreenProps } from "@react-navigation/native";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import { AppTopBar } from "@/components/layout/AppTopBar";
import { GLASS_BAR_ROW, GlassBarBackground, GlassTarget, useMeasuredHeight } from "@/components/layout/GlassBar";
import { HubHero, type HubHeroBadge, type HubHeroPrimary, type HubHeroSlide } from "@/components/hub/HubHero";
import { HubBrowseList } from "@/components/hub/HubBrowseList";
import { HOME_CARD_GAP, HubChromeContext, homeHeroCardSize } from "@/components/hub/hubLayout";
import { useHubScroll } from "@/components/hub/useHubScroll";
import { createMovieFilters } from "@/components/search/filters";
import { HomeBooksCard } from "@/components/home/HomeBooksCard";
import { HomeCardFrame } from "@/components/home/HomeCardFrame";
import { HomeSkeleton } from "@/components/home/HomeSkeleton";
import { HomeArtwork } from "@/components/home/HomeArtwork";
import { LotteryHomeBanner } from "@/components/lottery/LotteryHomeBanner";
import { PromoArt } from "@/components/home/PromoArt";
import { PressableScale } from "@/components/ui/PressableScale";
import { ThemedText } from "@/components/ui/ThemedText";
import { ComingSoonStrip, PayChips } from "@/components/home/HomeShowcase";
import {
  BROWSE_OPTIONS,
  HOME_HERO_COUNT,
  HOME_HERO_MAX_PROMOS,
  NEWEST_MOVIES_QUERY,
  isWebUrl,
  promoText,
  visiblePlans,
} from "@/components/home/homeData";
import { homeShowcaseKey, useHomeShowcase } from "@/hooks/useHomeShowcase";
import { useBooksInfinite } from "@/hooks/useBooks";
import { LIST_PAGE_SIZE } from "@/hooks/pagination";
import { useMoviesInfinite } from "@/hooks/useMovies";
import { useSubscriptionPlans } from "@/hooks/useSubscription";
import { useAuthStore } from "@/store/authStore";
import { useSearchFiltersStore } from "@/store/searchFiltersStore";
import { useLanguage } from "@/localization/LanguageProvider";
import { formatKyat } from "@/utils/currency";
import { theme, withAlpha } from "@/theme";
import type { HomePromoArtPreset, ShowcasePromo, ShowcaseTitle } from "@/types/home";
import type { HomeStackParamList, MainTabParamList, MovieArtworkOrigin, RootStackParamList } from "@/navigation/types";

type Props = CompositeScreenProps<
  NativeStackScreenProps<HomeStackParamList, "Home">,
  CompositeScreenProps<BottomTabScreenProps<MainTabParamList>, NativeStackScreenProps<RootStackParamList>>
>;

const HOME_ROWS = ["lottery", "coming"] as const;
const HOME_VIEWABILITY = { itemVisiblePercentThreshold: 40 };
type HomeRowKind = (typeof HOME_ROWS)[number];
const NEWEST_BOOKS_QUERY = { limit: LIST_PAGE_SIZE } as const;

const PLACEHOLDER_ADS: HubHeroSlide[] = [
  {
    key: "ads-1",
    title: "Ads 1",
    imageUrl: null,
    art: <HomeArtwork scene="adCurtain" />,
  },
  {
    key: "ads-2",
    title: "Ads 2",
    imageUrl: null,
    art: <HomeArtwork scene="adGlass" />,
  },
];
const TOP_LIGHT = ["#161019", theme.colors.background] as const;

/** A promo's kicker chip on the hero, by its art preset (the board's chip colours). */
const PRESET_BADGE: Record<HomePromoArtPreset, Omit<HubHeroBadge, "label">> = {
  PREMIUM: { ink: theme.colors.premium, fill: theme.colors.premiumSoft, glyph: "crown" },
  PAYMENT: { ink: theme.colors.finance, fill: theme.colors.financeSoft, glyph: "wallet" },
  GAMES: { ink: theme.colors.link, fill: withAlpha(theme.colors.primary, 0.2), glyph: "pulse" },
  GENERIC: { ink: theme.colors.textBody, fill: theme.colors.artBadge, glyph: null },
};
/** The colour of a promo's date / price line, by preset. */
const PRESET_NOTE: Record<HomePromoArtPreset, string> = {
  PREMIUM: theme.colors.premium,
  PAYMENT: theme.colors.finance,
  GAMES: theme.colors.link,
  GENERIC: theme.colors.text,
};

const rowKey = (kind: HomeRowKind) => kind;

/** Home's ads, featured movies, Premium books, Lottery and upcoming releases. */
export function HomeScreen({ navigation }: Props) {
  const { t, language } = useLanguage();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isFocused = useIsFocused();
  const queryClient = useQueryClient();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const setMovieFilters = useSearchFiltersStore((state) => state.setMovieFilters);
  const showBooks = isAuthenticated;
  const booksQuery = useBooksInfinite(NEWEST_BOOKS_QUERY, { ...BROWSE_OPTIONS, enabled: showBooks });
  const { refetch: refetchBooks } = booksQuery;

  /* ---- the pinned chrome: the transparent bar, measured ---- */
  const [chromeHeight, onChromeLayout] = useMeasuredHeight(insets.top + GLASS_BAR_ROW);
  const scroll = useHubScroll(chromeHeight);
  const blurTargetRef = useRef<ViewInstance>(null);

  /* ---- the showcase: one request ---- */
  const showcaseQuery = useHomeShowcase(isAuthenticated);
  const showcase = showcaseQuery.data;
  // Subscribe promos use the same plan prices as the Subscribe screen.
  const hasSubscribePromo = showcase?.hero.some((promo) => promo.ctaTarget === "SUBSCRIBE") ?? false;
  const plansQuery = useSubscriptionPlans({ enabled: isAuthenticated && hasSubscribePromo });

  /* ---- navigation ---- */
  const openMovie = useCallback(
    (movie: { id: string }, artworkOrigin?: MovieArtworkOrigin) => {
      if (!navigation.isFocused()) return;
      navigation.navigate("MovieDetails", artworkOrigin ? { movieId: movie.id, artworkOrigin } : { movieId: movie.id });
    },
    [navigation],
  );
  const openSeries = useCallback(
    (series: { id: string }) => navigation.navigate("SeriesDetails", { seriesId: series.id }),
    [navigation],
  );
  const openLottery = useCallback(() => navigation.navigate("LotteryTab"), [navigation]);
  /**
   * Every Media-tab destination carries `initial: false` and `pop: true`
   * (the Arcade home's lesson, screens/Home/arcade): a cold Media tab must
   * still get its root underneath, and a warm one is popped back to rather
   * than duplicated. BookDetails lives on the Media tab's stack only.
   */
  const openBook = useCallback(
    (book: { id: string }) =>
      navigation.navigate("SearchTab", { screen: "BookDetails", params: { bookId: book.id }, initial: false }),
    [navigation],
  );
  const browseMovies = useCallback(() => {
    setMovieFilters(createMovieFilters());
    navigation.navigate("SearchTab", { screen: "Search", params: { initialTab: "movies" }, initial: false, pop: true });
  }, [navigation, setMovieFilters]);
  const browseBooks = useCallback(() => {
    navigation.navigate("SearchTab", { screen: "Search", params: { initialTab: "books" }, initial: false, pop: true });
  }, [navigation]);
  /**
   * A guest's "Sign in". Today a signed-out user never sees the tabs (the
   * root stack swaps the app for the sign-in screens), so this only matters
   * if guest browsing comes to the app — it navigates only when the root
   * stack really holds the sign-in screens (Media's rule).
   */
  const signIn = useCallback(() => {
    const root = navigation.getParent()?.getParent();
    if (root?.getState()?.routeNames.includes("Auth")) navigation.navigate("Auth", { screen: "Login" });
  }, [navigation]);
  const openSubscribe = useCallback(
    () => (isAuthenticated ? navigation.navigate("Subscribe") : signIn()),
    [isAuthenticated, navigation, signIn],
  );
  /** The Wallet tab with its Deposit sheet open (Subscribe's own "Add money" route). */
  const addMoney = useCallback(
    () =>
      isAuthenticated
        ? navigation.navigate("WalletTab", { screen: "Wallet", params: { openDeposit: true }, pop: true })
        : signIn(),
    [isAuthenticated, navigation, signIn],
  );
  const openWeb = useCallback((url: string | null) => {
    if (isWebUrl(url)) void Linking.openURL(url.trim()).catch(() => {});
  }, []);
  const openTitle = useCallback(
    (title: Pick<ShowcaseTitle, "type" | "id">) => {
      if (title.type === "MOVIE") openMovie(title);
      else if (title.type === "SERIES") openSeries(title);
      else openBook(title);
    },
    [openMovie, openSeries, openBook],
  );
  /** What a promo's button (or a coming-soon card) does. */
  const runPromo = useCallback(
    (promo: ShowcasePromo) => {
      switch (promo.ctaTarget) {
        case "SUBSCRIBE":
          return openSubscribe();
        case "ADD_MONEY":
          return addMoney();
        case "MOVIE":
        case "SERIES":
        case "BOOK":
          if (promo.target) openTitle(promo.target);
          return undefined;
        case "URL":
          return openWeb(promo.url);
        default:
          return undefined;
      }
    },
    [openSubscribe, addMoney, openTitle, openWeb],
  );

  const moviesQuery = useMoviesInfinite(NEWEST_MOVIES_QUERY, BROWSE_OPTIONS);
  const newestMovies = moviesQuery.data?.pages[0]?.items;
  const movieLoadFailed = moviesQuery.isError && !moviesQuery.data;
  const retryMovies = useCallback(() => void moviesQuery.refetch(), [moviesQuery.refetch]);

  /* ---- the hero ---- */
  // Under a Subscribe promo: the real longest plan's price, then "or" the
  // shortest one — never a typed-in price (signed in only: plans are members-only).
  const planNote = useMemo(() => {
    const plans = visiblePlans(plansQuery.data);
    if (plans.length === 0) return null;
    const daysOf = (n: number) =>
      n === 1 ? t.subscription.planDurationOne : t.subscription.planDuration.replace("{n}", String(n));
    const longest = plans[plans.length - 1];
    const shortest = plans[0];
    const sub = [t.home.planFor.replace("{days}", daysOf(longest.durationDays))];
    if (shortest.id !== longest.id) {
      sub.push(
        t.home.planOr.replace("{price}", formatKyat(shortest.price)).replace("{days}", daysOf(shortest.durationDays)),
      );
    }
    return { text: formatKyat(longest.price), sub: sub.join(" · ") };
  }, [plansQuery.data, t]);

  /** One HERO promo as a slide: its picture or drawn scene, kicker chip, body, date/price and its one button. */
  const buildPromo = useCallback(
    (promo: ShowcasePromo): HubHeroSlide => {
      const title = promoText(language, promo.titleEn, promo.titleMm) ?? "";
      const kicker = promoText(language, promo.kickerEn, promo.kickerMm);
      const custom = promoText(language, promo.ctaLabelEn, promo.ctaLabelMm);
      const guestGate = !isAuthenticated && (promo.ctaTarget === "SUBSCRIBE" || promo.ctaTarget === "ADD_MONEY");
      let primary: HubHeroPrimary | null = null;
      const linksTitle = promo.ctaTarget === "MOVIE" || promo.ctaTarget === "SERIES" || promo.ctaTarget === "BOOK";
      // A button only when it has somewhere to go (the server already drops a
      // slide whose title the viewer cannot open; this is the belt to that).
      const actionable =
        promo.ctaTarget !== "NONE" &&
        !(promo.ctaTarget === "URL" && !isWebUrl(promo.url)) &&
        !(linksTitle && !promo.target);
      if (actionable) {
        let label: string;
        if (guestGate) label = promo.ctaTarget === "SUBSCRIBE" ? t.home.signInToSubscribe : t.home.signInToAddMoney;
        else if (custom) label = custom;
        else if (promo.ctaTarget === "SUBSCRIBE") label = t.home.ctaSubscribe;
        else if (promo.ctaTarget === "ADD_MONEY") label = t.home.ctaAddMoney;
        else if (promo.ctaTarget === "URL") label = t.home.ctaLearnMore;
        else label = t.home.ctaOpen;
        primary = {
          kind: promo.ctaTarget === "SUBSCRIBE" ? "subscribe" : "commit",
          icon: promo.ctaTarget === "ADD_MONEY" ? "add" : promo.ctaTarget === "URL" ? "open-outline" : "arrow-forward",
          label,
          onPress: () => runPromo(promo),
          accessibilityLabel: t.hub.actionTitleA11y.replace("{action}", label).replace("{title}", title),
        };
      }
      const dateText = promo.dateText?.trim() || null;
      const note = dateText
        ? { text: dateText, color: PRESET_NOTE[promo.artPreset] }
        : promo.ctaTarget === "SUBSCRIBE" && planNote
          ? { ...planNote, color: PRESET_NOTE[promo.artPreset] }
          : null;
      return {
        key: `promo:${promo.id}`,
        title,
        imageUrl: promo.imageUrl,
        art: <PromoArt preset={promo.artPreset} frame="card" />,
        animateArt: true,
        badge: kicker ? { label: kicker, ...PRESET_BADGE[promo.artPreset] } : null,
        blurb: promoText(language, promo.bodyEn, promo.bodyMm),
        blurbLines: 3,
        note,
        extra: promo.artPreset === "PAYMENT" ? <PayChips /> : null,
        primary,
      };
    },
    [language, isAuthenticated, t, runPromo, planNote],
  );

  const adSlides = useMemo(() => {
    const promos = showcase?.hero.slice(0, HOME_HERO_MAX_PROMOS).map(buildPromo);
    return promos?.length
      ? promos.map((slide) => ({ ...slide, artLabel: t.home.advertisement }))
      : PLACEHOLDER_ADS;
  }, [showcase?.hero, buildPromo, t.home.advertisement]);

  const movieSlides = useMemo<HubHeroSlide[]>(
    () => (newestMovies ?? []).slice(0, HOME_HERO_COUNT).map((movie) => ({
      key: movie.id,
      title: movie.title,
      imageUrl: movie.coverUrl ?? movie.posterUrl,
      art: <HomeArtwork scene="cinema" />,
      onOpenMovie: (origin) => openMovie(movie, origin),
    })),
    [newestMovies, openMovie],
  );
  const featuredMovies: HubHeroSlide[] = movieLoadFailed
    ? [{
        key: "movies-error",
        title: t.common.somethingWentWrong,
        imageUrl: null,
        art: <HomeArtwork scene="cinema" />,
        blurb: t.common.networkError,
        primary: {
          kind: "commit",
          icon: "refresh",
          label: t.common.retry,
          onPress: retryMovies,
          disabled: moviesQuery.isFetching,
        },
      }]
    : movieSlides;

  const defaultFrame = homeHeroCardSize(windowWidth, windowHeight, theme.layout.screenPadding);
  const [movieFrame, setMovieFrame] = useState<{ width: number; height: number } | null>(null);
  const measureMovieFrame = useCallback(({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    setMovieFrame((previous) =>
      previous?.width === layout.width && previous.height === layout.height
        ? previous
        : { width: layout.width, height: layout.height },
    );
  }, []);
  // With larger text the movie frame can grow. Match its measured size and
  // discard the old measurement when the viewport width changes.
  const matchesWidth = movieFrame && Math.abs(movieFrame.width - defaultFrame.width) < 1;
  const featureFrame = !moviesQuery.isLoading && matchesWidth
    ? movieFrame
    : defaultFrame;

  const [adTop, setAdTop] = useState(0);
  const [moviesTop, setMoviesTop] = useState(0);
  const [booksTop, setBooksTop] = useState(0);
  const measureAdsTop = useCallback(({ nativeEvent: { layout } }: LayoutChangeEvent) => setAdTop(layout.y), []);
  const measureMoviesTop = useCallback(({ nativeEvent: { layout } }: LayoutChangeEvent) => setMoviesTop(layout.y), []);
  const measureBooksTop = useCallback(({ nativeEvent: { layout } }: LayoutChangeEvent) => setBooksTop(layout.y), []);

  const [lotteryVisible, setLotteryVisible] = useState(false);
  const onViewableItemsChanged = useCallback<NonNullable<FlatListProps<HomeRowKind>["onViewableItemsChanged"]>>(({ viewableItems }) => {
    setLotteryVisible(viewableItems.some(({ item }) => item === "lottery"));
  }, []);

  const renderRow = useCallback((kind: HomeRowKind) => {
    if (kind === "lottery") {
      return (
        <View style={styles.lotterySection}>
          <LotteryHomeBanner visible={isFocused && lotteryVisible} onOpen={openLottery} frameWidth={featureFrame.width} frameHeight={featureFrame.height} />
        </View>
      );
    }
    return <ComingSoonStrip promos={showcase?.comingSoon ?? []} settings={showcase?.settings ?? null} onPromo={runPromo} />;
  }, [openLottery, isFocused, lotteryVisible, featureFrame.width, featureFrame.height, showcase?.comingSoon, showcase?.settings, runPromo]);

  const [pulling, setPulling] = useState(false);
  const refresh = useCallback(() => {
    setPulling(true);
    void Promise.allSettled([
      queryClient.invalidateQueries({ queryKey: ["movies"] }),
      queryClient.invalidateQueries({ queryKey: homeShowcaseKey(isAuthenticated) }),
      ...(showBooks ? [refetchBooks()] : []),
    ]).finally(() => setPulling(false));
  }, [queryClient, isAuthenticated, showBooks, refetchBooks]);

  const heroEmpty = {
    title: t.hub.emptyMoviesTitle,
    message: t.hub.emptyMoviesBody,
    seed: "home",
    art: <HomeArtwork scene="cinema" />,
  };

  return (
    <View style={styles.container}>
      <HubChromeContext.Provider value={chromeHeight}>
        {/* The page the glass blurs; it starts one pixel down so TalkBack reads
            the bar first (see GlassTarget). */}
        <GlassTarget targetRef={blurTargetRef}>
          <HubBrowseList
            scroll={scroll}
            header={
              <View style={[styles.featuredHeader, { paddingTop: chromeHeight + theme.spacing.sm }]}>
                <LinearGradient colors={TOP_LIGHT} style={styles.topLight} pointerEvents="none" />
                <View onLayout={measureAdsTop}>
                  <HomeCardFrame finish="ads" style={{ width: defaultFrame.width }}>
                    <HubHero
                      presentation="adCard"
                      slides={adSlides}
                      accessibilityLabel={t.home.advertisements}
                      empty={heroEmpty}
                      scrollY={scroll.scrollY}
                      scrollTop={adTop}
                      paused={!isFocused}
                      pager="dots"
                    />
                  </HomeCardFrame>
                </View>
                <View onLayout={measureMoviesTop}>
                  <HomeCardFrame finish="movies" style={{ width: defaultFrame.width }}>
                    {moviesQuery.isLoading ? (
                      <HomeSkeleton />
                    ) : (
                      <HubHero
                        presentation="card"
                        slides={featuredMovies}
                        accessibilityLabel={t.home.featuredTitles}
                        empty={heroEmpty}
                        scrollY={scroll.scrollY}
                        scrollTop={moviesTop}
                        onFrameLayout={measureMovieFrame}
                        paused={!isFocused}
                        pager="dots"
                      />
                    )}
                    <View style={styles.moviesOverlay} pointerEvents="box-none">
                      <View style={styles.moviesLabels} pointerEvents="none">
                        <ThemedText
                          accessibilityRole="header"
                          variant="display"
                          weight="extrabold"
                          maxFontSizeMultiplier={1.5}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.8}
                          style={styles.moviesTitle}
                        >
                          {t.search.movies}
                        </ThemedText>
                        <ThemedText variant="caption" color={theme.colors.textBody} maxFontSizeMultiplier={1.5} numberOfLines={1}>
                          {t.browse.recentlyAdded}
                        </ThemedText>
                      </View>
                      <PressableScale onPress={browseMovies} accessibilityLabel={t.hub.allMovies} dimOnPress style={styles.moviesChip}>
                        <ThemedText variant="caption" weight="extrabold" color={theme.colors.text} maxFontSizeMultiplier={1.5} style={styles.moviesChipText}>
                          {t.common.seeAll}
                        </ThemedText>
                        <Ionicons name="arrow-up-outline" size={14} color={theme.colors.text} style={styles.moviesArrow} accessible={false} />
                      </PressableScale>
                    </View>
                  </HomeCardFrame>
                </View>
                {showBooks && (
                  <View onLayout={measureBooksTop}>
                    <HomeBooksCard
                      books={booksQuery.data?.pages[0]?.items}
                      loading={booksQuery.isLoading}
                      unavailable={booksQuery.isError || booksQuery.fetchStatus === "paused"}
                      frame={featureFrame}
                      scrollY={scroll.scrollY}
                      scrollTop={booksTop}
                      paused={!isFocused}
                      onOpen={openBook}
                      onBrowse={browseBooks}
                    />
                  </View>
                )}
              </View>
            }
            rows={HOME_ROWS}
            rowKey={rowKey}
            renderRow={renderRow}
            viewabilityConfig={HOME_VIEWABILITY}
            onViewableItemsChanged={onViewableItemsChanged}
            onRefresh={refresh}
            refreshing={pulling}
          />
        </GlassTarget>
      </HubChromeContext.Provider>

      {/* The scroll-edge fade, brought in by scroll — under the bar, over the page. */}
      <GlassBarBackground scrollY={scroll.scrollY} height={chromeHeight} blurTarget={blurTargetRef} />
      {/* touchThrough: the bar's empty space passes touches to the page, as on the Media root. */}
      <AppTopBar transparent touchThrough onLayout={onChromeLayout} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  featuredHeader: { gap: HOME_CARD_GAP },
  topLight: { position: "absolute", top: 0, left: 0, right: 0, height: 156 },
  moviesOverlay: {
    position: "absolute",
    top: theme.spacing.sm,
    start: theme.spacing.md,
    end: theme.spacing.md,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.spacing.sm,
  },
  moviesLabels: { flex: 1, minWidth: 0, gap: 3 },
  moviesTitle: {
    fontSize: 30,
    textShadowColor: withAlpha(theme.colors.background, 0.85),
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  moviesChip: {
    flexShrink: 1,
    minHeight: theme.layout.minTouch,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: theme.radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.borderStrong,
    backgroundColor: "#190F18BD",
  },
  moviesChipText: { flexShrink: 1 },
  moviesArrow: { transform: [{ rotate: "45deg" }] },
  lotterySection: { marginTop: HOME_CARD_GAP },
});
