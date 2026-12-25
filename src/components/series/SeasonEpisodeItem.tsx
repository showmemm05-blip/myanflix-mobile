import { memo } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
// Deep import, not the "@expo/vector-icons" root: that barrel statically
// require()s all 15 icon sets, bundling 19 TTFs (4 MB). Don't "tidy" it back.
import Ionicons from "@expo/vector-icons/Ionicons";
import { ThemedText } from "@/components/ui/ThemedText";
import { PressableScale } from "@/components/ui/PressableScale";
import { Skeleton } from "@/components/common/Skeleton";
import { useLanguage } from "@/localization/LanguageProvider";
import { formatDuration, UNKNOWN_DURATION } from "@/utils/format";
import { theme, withAlpha } from "@/theme";

/** The card's shape: 358 × 190 on a 390pt phone. */
const CARD_RATIO = 358 / 190;
/** Same rule as the player's list: 95% and over counts as watched. */
export const EPISODE_COMPLETED_THRESHOLD = 95;

/**
 * Whole minutes still to watch, or null when it cannot be said honestly
 * (unknown runtime, nothing watched, or already finished).
 */
export function minutesLeftOf(
  durationMinutes: number,
  progressPercent: number,
  lastPositionSeconds: number | null | undefined,
): number | null {
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) return null;
  if (progressPercent <= 0 || progressPercent >= EPISODE_COMPLETED_THRESHOLD) return null;
  const watchedMinutes =
    lastPositionSeconds != null && lastPositionSeconds > 0
      ? lastPositionSeconds / 60
      : (durationMinutes * progressPercent) / 100;
  return Math.max(1, Math.ceil(durationMinutes - watchedMinutes));
}

interface Props {
  episodeId: string;
  title: string;
  episodeNumber: number | null;
  /** Runtime in minutes — 0/unknown renders an em-dash, never "0m". */
  durationMinutes: number;
  thumbnailUrl?: string | null;
  /** The gating decision stays with the screen. */
  locked: boolean;
  /** A locked card routes here (Subscribe) instead of the player. */
  onLockedPress: () => void;
  onPress: (episodeId: string) => void;
  /** 0–100 from GET /series/:id/player-episodes; null/undefined when unknown. */
  progressPercent?: number | null;
  lastPositionSeconds?: number | null;
}

/**
 * One episode on the series page: a wide picture with a play disc (or the gold
 * lock), its number and name on the lower left, the runtime, "Completed" or
 * "Nm left" on the lower right, and a crimson line along the foot for what has
 * been watched.
 *
 * The player draws its own episode cards (components/player/EpisodeCard).
 * Memoized: a whole season renders in flow, and every prop is a primitive bar
 * the two handlers, which the screen keeps stable.
 */
export const SeasonEpisodeItem = memo(function SeasonEpisodeItem({
  episodeId,
  title,
  episodeNumber,
  durationMinutes,
  thumbnailUrl,
  locked,
  onLockedPress,
  onPress,
  progressPercent,
  lastPositionSeconds,
}: Props) {
  const { t } = useLanguage();
  const percent = locked ? 0 : Math.min(100, Math.max(0, progressPercent ?? 0));
  const isCompleted = percent >= EPISODE_COMPLETED_THRESHOLD;
  const isInProgress = percent > 0 && !isCompleted;
  const minutesLeft = isInProgress ? minutesLeftOf(durationMinutes, percent, lastPositionSeconds) : null;
  const named = title.trim().length > 0;
  const displayTitle = named
    ? title
    : t.series.episodeFallbackTitle.replace("{n}", episodeNumber != null ? String(episodeNumber) : "—");
  // "E1 · The First Rain"; an unnamed episode already carries its number.
  const cardTitle =
    named && episodeNumber != null
      ? `${t.series.episodeShort.replace("{n}", String(episodeNumber))} · ${displayTitle}`
      : displayTitle;
  const minutesLeftLabel = minutesLeft != null ? t.series.minutesLeft.replace("{n}", String(minutesLeft)) : null;
  const meta = isCompleted
    ? t.series.completed
    : (minutesLeftLabel ?? formatDuration(durationMinutes) ?? UNKNOWN_DURATION);

  const spokenTitle =
    episodeNumber != null
      ? t.series.episodeA11y.replace("{n}", String(episodeNumber)).replace("{title}", displayTitle)
      : displayTitle;
  const accessibilityLabel = locked
    ? `${spokenTitle} · ${t.series.lockedEpisode}`
    : [spokenTitle, formatDuration(durationMinutes), isCompleted ? t.series.completed : minutesLeftLabel]
        .filter(Boolean)
        .join(", ");

  return (
    <PressableScale
      onPress={() => (locked ? onLockedPress() : onPress(episodeId))}
      activeScale={0.98}
      dimOnPress
      accessibilityLabel={accessibilityLabel}
      style={styles.card}
    >
      {thumbnailUrl ? (
        <Image
          source={{ uri: thumbnailUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={160}
          cachePolicy="memory-disk"
          accessible={false}
        />
      ) : (
        <View style={styles.fill}>
          <Ionicons name="film-outline" size={26} color={theme.colors.textFaint} />
        </View>
      )}
      <LinearGradient
        colors={[
          withAlpha(theme.colors.background, 0),
          withAlpha(theme.colors.background, 0),
          withAlpha(theme.colors.background, 0.92),
        ]}
        locations={[0, 0.4, 1]}
        style={StyleSheet.absoluteFill}
      />

      <View style={styles.fill} pointerEvents="none">
        <View style={[styles.disc, locked && styles.lockDisc]}>
          <Ionicons
            name={locked ? "lock-closed" : "play"}
            size={20}
            color={locked ? theme.colors.premium : theme.colors.text}
            style={locked ? undefined : styles.playGlyph}
          />
        </View>
      </View>

      <View style={styles.caption}>
        <ThemedText variant="body" weight="black" numberOfLines={2} style={styles.title}>
          {cardTitle}
        </ThemedText>
        <ThemedText variant="label" weight="bold" tabular color={theme.colors.textBody}>
          {meta}
        </ThemedText>
      </View>

      {percent > 0 && <View style={[styles.watched, { width: `${isCompleted ? 100 : percent}%` }]} />}
    </PressableScale>
  );
});

/** Three of these stand in for a season while its episodes load. */
export function SeasonEpisodeSkeleton() {
  const { width } = useWindowDimensions();
  return <Skeleton width="100%" height={Math.round((width - theme.layout.screenPadding * 2) / CARD_RATIO)} radius="lg" />;
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    aspectRatio: CARD_RATIO,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: theme.colors.skeleton,
  },
  fill: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  disc: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: withAlpha(theme.colors.background, 0.55),
    borderWidth: 1.5,
    borderColor: withAlpha(theme.colors.text, 0.85),
  },
  lockDisc: { borderWidth: 0, backgroundColor: withAlpha(theme.colors.background, 0.78) },
  playGlyph: { marginLeft: 2 },
  caption: {
    position: "absolute",
    left: 14,
    right: 14,
    bottom: 14,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12,
  },
  title: { flex: 1 },
  watched: { position: "absolute", left: 0, bottom: 0, height: 4, backgroundColor: theme.colors.primary },
});
