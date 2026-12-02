import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { SharedValue } from "react-native-reanimated";
import { BookCover, bookCorners } from "@/components/books/BookCover";
import { HomeCardFrame } from "@/components/home/HomeCardFrame";
import { HomeSkeleton } from "@/components/home/HomeSkeleton";
import { HOME_HERO_COUNT } from "@/components/home/homeData";
import { HubHero, type HubHeroSlide } from "@/components/hub/HubHero";
import { PressableScale } from "@/components/ui/PressableScale";
import { ThemedText } from "@/components/ui/ThemedText";
import { useLanguage } from "@/localization/LanguageProvider";
import { theme } from "@/theme";
import type { Book } from "@/types/book";

const BOOK_FADE = ["#111B1A", "#111C1BEF", "#192A2A75"] as const;

interface Props {
  books: readonly Book[] | undefined;
  loading: boolean;
  unavailable: boolean;
  frame: { width: number; height: number };
  scrollY: SharedValue<number>;
  scrollTop: number;
  paused: boolean;
  onOpen: (book: Book) => void;
  onBrowse: () => void;
}

export function HomeBooksCard({ books, loading, unavailable, frame, scrollY, scrollTop, paused, onOpen, onBrowse }: Props) {
  const { t } = useLanguage();
  const slides = useMemo<HubHeroSlide[]>(
    () => (books ?? []).slice(0, HOME_HERO_COUNT).map((book) => ({
      key: book.id,
      title: book.title,
      imageUrl: null,
      meta: [book.categories[0]?.name],
      onOpen: () => onOpen(book),
      art: <BookArtwork book={book} />,
    })),
    [books, onOpen],
  );
  const loadFailed = unavailable && !books;

  return (
    <HomeCardFrame finish="books" style={{ width: frame.width }}>
      {loading ? <HomeSkeleton /> : (
        <HubHero
          presentation="bookCard"
          cardMinHeight={frame.height}
          accessibilityLabel={t.books.title}
          slides={slides}
          empty={{
            title: loadFailed ? t.books.loadError : t.hub.emptyBooksTitle,
            message: loadFailed ? t.common.networkError : t.hub.emptyBooksBody,
            seed: "home-books",
            art: <BookArtwork />,
          }}
          scrollY={scrollY}
          scrollTop={scrollTop}
          paused={paused}
          pager="dots"
        />
      )}
      <View style={styles.heading} pointerEvents="box-none">
        <View style={styles.labels}>
          <View style={styles.titleRow}>
            <ThemedText
              accessibilityRole="header"
              variant="display"
              weight="extrabold"
              maxFontSizeMultiplier={1.5}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              style={styles.title}
            >
              {t.books.title}
            </ThemedText>
            <View style={styles.badge}>
              <ThemedText variant="caption" weight="extrabold" color="#F3DCAE" maxFontSizeMultiplier={1.2}>
                {t.movie.premium}
              </ThemedText>
            </View>
          </View>
          <ThemedText variant="caption" color="#D3E2D7" maxFontSizeMultiplier={1.5} numberOfLines={1}>
            {t.browse.recentlyAdded}
          </ThemedText>
        </View>
        <PressableScale onPress={onBrowse} accessibilityLabel={t.books.allBooks} dimOnPress style={styles.browse}>
          <ThemedText variant="caption" weight="extrabold" maxFontSizeMultiplier={1.5} style={styles.browseLabel}>
            {t.common.seeAll}
          </ThemedText>
          <Ionicons name="arrow-up-outline" size={14} color={theme.colors.text} style={styles.arrow} accessible={false} />
        </PressableScale>
      </View>
    </HomeCardFrame>
  );
}

function BookArtwork({ book }: { book?: Book }) {
  return (
    <View style={styles.artwork} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {book?.coverUrl && (
        <Image
          source={{ uri: book.coverUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          contentPosition={{ left: "82%", top: "36%" }}
          cachePolicy="memory-disk"
          accessible={false}
        />
      )}
      <LinearGradient
        colors={BOOK_FADE}
        locations={[0.08, 0.48, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
      {book && (
        <>
          <View style={styles.footer} />
          <View style={[styles.cover, bookCorners()]}>
            <BookCover title={book.title} coverUrl={book.coverUrl} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  artwork: { ...StyleSheet.absoluteFill, backgroundColor: "#142322" },
  footer: {
    position: "absolute", left: 0, right: 0, bottom: 0, height: "45%",
    backgroundColor: "#122422ED", borderTopColor: "#B2DFC440", borderTopWidth: StyleSheet.hairlineWidth,
  },
  cover: {
    position: "absolute",
    bottom: 17,
    end: 20,
    width: "25%",
    maxWidth: 86,
    backgroundColor: "#DFD6BD",
    paddingEnd: 3,
    transform: [{ rotate: "3deg" }],
    ...theme.shadow.lg,
  },
  heading: {
    position: "absolute",
    top: theme.spacing.sm,
    start: theme.spacing.md,
    end: theme.spacing.md,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.spacing.sm,
  },
  labels: { flexShrink: 1, gap: 3 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flexShrink: 1, fontSize: 30 },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: theme.radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#F3D8A680",
    backgroundColor: "#332B20",
  },
  browse: {
    flexShrink: 1,
    minHeight: theme.layout.minTouch,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: theme.radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#D1F1D84A",
    backgroundColor: "#142120E6",
  },
  browseLabel: { flexShrink: 1 },
  arrow: { transform: [{ rotate: "45deg" }] },
});
