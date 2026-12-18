import { ScrollView, StyleSheet, View } from "react-native";
// Deep import, not the "@expo/vector-icons" root: that barrel statically
// require()s all 15 icon sets, bundling 19 TTFs (4 MB). Don't "tidy" it back.
import type Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "@/components/ui/Button";
import { BusyDots } from "@/components/ui/BusyDots";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/common/Skeleton";
import {
  HUB_TOP_GAP,
  useHubChromeHeight,
  useHubHeroMinHeight,
  type HubHeroVariant,
} from "@/components/hub/hubLayout";
import { useDockClearance } from "@/hooks/useDockClearance";
import { useLanguage } from "@/localization/LanguageProvider";
import { theme } from "@/theme";

/** Boards: the loading row is three 112 × 168 posters (or 116pt 5:7 covers) under a 150pt title bar. */
const ROW_POSTER = { width: 112, height: 168 };
const ROW_COVER = { width: 116, height: Math.round((116 * 7) / 5) };

/**
 * Keep the hero's space and the first shelf while the catalogue loads.
 * The Media bar stays usable throughout.
 */
export function HubSkeleton({ variant = "poster" }: { variant?: HubHeroVariant }) {
  const { t } = useLanguage();
  const card = variant === "cover" ? ROW_COVER : ROW_POSTER;

  return (
    <View style={styles.page}>
      <View accessible accessibilityRole="progressbar" accessibilityLabel={t.common.loading}>
        <HeroBlock variant={variant} />
        <View style={styles.row}>
          <Skeleton width={150} height={20} radius="sm" />
          <View style={styles.cards}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} width={card.width} height={card.height} radius="card" />
            ))}
          </View>
        </View>
      </View>
    </View>
  );
}

/**
 * A pending hero can load independently of the shelves or results grid.
 */
export function HubHeroSkeleton({ variant = "poster" }: { variant?: HubHeroVariant }) {
  const { t } = useLanguage();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t.common.loading}>
      <HeroBlock variant={variant} />
    </View>
  );
}

/** Keep the same placeholder as the catalogue and recommendations arrive. */
function HeroBlock({ variant }: { variant: HubHeroVariant }) {
  const heroHeight = useHubHeroMinHeight(variant);
  const top = useHubChromeHeight() + HUB_TOP_GAP;
  if (variant === "poster") {
    return (
      <View style={[styles.posterBlock, { minHeight: heroHeight, paddingTop: top }]}>
        <View style={styles.posterCopy}>
          <Skeleton width="54%" height={theme.layout.minTouch} radius="pill" style={styles.posterLine} />
          <Skeleton width="76%" height={36} style={styles.posterLine} />
          <Skeleton width="44%" height={14} radius="sm" style={styles.posterLine} />
          <Skeleton width="94%" height={14} radius="sm" style={styles.posterLine} />
          <Skeleton width="66%" height={14} radius="sm" style={styles.posterLine} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.heroBlock, { height: heroHeight, paddingTop: top }]}>
      <BusyDots color={theme.colors.textMuted} />
    </View>
  );
}

interface ErrorProps {
  /** Default "Something went wrong". */
  title?: string;
  /** Default the app's connection message. */
  message?: string;
  /** Default the struck-out cloud. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** The disc's role colour. Default `danger` (an error); `null` for the neutral disc. */
  tone?: string | null;
  /** Default "Retry". */
  actionLabel?: string;
  /** Retry — refetch every query of the hub. */
  onAction?: () => void;
  /**
   * The action's request is on its way (a Retry in flight): the button shows
   * its busy dots and cannot be pressed again. A refetch of a failed query
   * keeps the error status until it settles, so without this the page would
   * sit unchanged after the tap.
   */
  busy?: boolean;
}

/**
 * A hub whose first query failed (the boards' "error" state): the toned
 * disc, "Something went wrong", the connection line and a WHITE Retry, as the
 * board draws it. Scrolls, so a 2× text size never pushes the button off a
 * short phone — and starts below the pinned Media bar and chips, so nothing
 * scrolls up under them.
 */
export function HubError({ title, message, icon, tone, actionLabel, onAction, busy = false }: ErrorProps) {
  const { t } = useLanguage();
  const dockClearance = useDockClearance();
  const chromeHeight = useHubChromeHeight();
  const resolvedTone = tone === null ? undefined : (tone ?? theme.colors.danger);

  return (
    <View style={styles.page}>
      <ScrollView
        style={styles.page}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.errorBody, { paddingTop: chromeHeight, paddingBottom: dockClearance }]}
        showsVerticalScrollIndicator={false}
      >
        <EmptyState
          icon={icon ?? "cloud-offline-outline"}
          tone={resolvedTone}
          title={title ?? t.common.somethingWentWrong}
          message={message ?? t.common.networkError}
          fill={false}
        />
        {onAction ? (
          <Button
            title={actionLabel ?? t.common.retry}
            variant="play"
            onPress={onAction}
            loading={busy}
            labelLines={2}
            style={styles.errorAction}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  heroBlock: { alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.background },
  posterBlock: {
    alignItems: "center",
    justifyContent: "flex-end",
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.layout.screenPadding,
    // Keep the copy above the carousel's pager.
    paddingBottom: theme.layout.minTouch + theme.spacing.lg,
  },
  posterCopy: { width: "100%", maxWidth: 560, alignItems: "center", gap: 12 },
  posterLine: { backgroundColor: theme.colors.tonal },
  row: { paddingTop: 10, paddingHorizontal: theme.layout.screenPadding },
  cards: { flexDirection: "row", gap: 10, marginTop: 16, overflow: "hidden" },
  errorBody: { flexGrow: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: theme.spacing.xl },
  errorAction: { marginTop: theme.spacing.md, minWidth: 140 },
});
