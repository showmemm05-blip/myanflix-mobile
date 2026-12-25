import { useEffect } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
// Deep import, not the "@expo/vector-icons" root: that barrel statically
// require()s all 15 icon sets, bundling 19 TTFs (4 MB). Don't "tidy" it back.
import Ionicons from "@expo/vector-icons/Ionicons";
import { ThemedText } from "@/components/ui/ThemedText";
import { AccessBadge } from "@/components/common/AccessBadge";
import { Skeleton } from "@/components/common/Skeleton";
import { PulseDots } from "@/components/detail/PulseDots";
import { theme, withAlpha } from "@/theme";
import type { AccessType } from "@/types/movie";

/** The poster's height on a 390pt-wide screen. */
const HERO_RATIO = 540 / 390;
/** Never more than this share of the window, so the panel peeks on short phones. */
const MAX_WINDOW_SHARE = 0.72;
const MIN_HERO = 360;
/** How far the Play row hangs below the poster, on the page ground. */
const CONTENT_DROP = 60;
/** The Play pill and the two round buttons beside it. */
const PILL_HEIGHT = 56;
const PILL_MAX_WIDTH = 220;
const SIDE_DISC = 56;
/** No wider than the disc: every point saved here goes to the pill's words on a narrow phone. */
const SIDE_WIDTH = SIDE_DISC;

export type HeroActionKind = "play" | "locked" | "busy" | "disabled";

/** The wide pill: Play, or what stands in for it. */
export interface HeroAction {
  kind: HeroActionKind;
  label: string;
  onPress?: () => void;
  /** Spoken name — defaults to the label. */
  accessibilityLabel?: string;
}

/** A round button beside the pill: an icon with a word under it. */
export interface HeroSideAction {
  icon: keyof typeof Ionicons.glyphMap;
  iconColor?: string;
  label: string;
  accessibilityLabel?: string;
  /** A toggle's state (the Favorites heart). */
  selected?: boolean;
  onPress: () => void;
}

/** One word of the line under the title. A category opens its page. */
export interface HeroTag {
  key: string;
  label: string;
  onPress?: () => void;
}

interface Props {
  title: string;
  /** Portrait key art first (posterUrl ?? coverUrl) — the hero is taller than it is wide. */
  artUrl?: string | null;
  accessType?: AccessType | null;
  tags: HeroTag[];
  /** Null hides the pill (a series known to have no episodes). */
  action: HeroAction | null;
  /** Left of the pill. */
  leading: HeroSideAction;
  /** Right of the pill. Null keeps the space, so the pill stays centred. */
  trailing: HeroSideAction | null;
  /** Shown instead of the art when there is none. */
  fallbackIcon?: keyof typeof Ionicons.glyphMap;
  revealCopy?: boolean;
}

export function useTitleHeroHeight(): number {
  const { width, height } = useWindowDimensions();
  return Math.round(Math.max(MIN_HERO, Math.min(width * HERO_RATIO, height * MAX_WINDOW_SHARE)));
}

/**
 * The top of a title page, shared by MovieDetails and SeriesDetails: the poster
 * full-bleed under the status bar, fading into the page, with the access badge,
 * the title, one line of genres and the Play pill between its two round buttons
 * centred over the foot of it.
 *
 * The block is a MIN height, not a fixed one: a long Burmese title at a large
 * text size grows the hero downwards instead of climbing under the top bar.
 */
export function TitleHero({
  title,
  artUrl,
  accessType,
  tags,
  action,
  leading,
  trailing,
  fallbackIcon = "film-outline",
  revealCopy = false,
}: Props) {
  const artHeight = useTitleHeroHeight();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();

  // "open": the art settles in from a slight zoom; then the buttons rise in.
  const artScale = useSharedValue(reduceMotion ? 1 : 1.08);
  const artOpacity = useSharedValue(reduceMotion ? 1 : 0.3);
  const actionIn = useSharedValue(reduceMotion ? 1 : 0);
  const copyIn = useSharedValue(revealCopy && !reduceMotion ? 0 : 1);

  useEffect(() => {
    if (reduceMotion) {
      artScale.value = 1;
      artOpacity.value = 1;
      actionIn.value = 1;
      copyIn.value = 1;
      return;
    }
    const easing = Easing.bezier(0.2, 0.8, 0.2, 1);
    artScale.value = withTiming(1, { duration: 320, easing });
    artOpacity.value = withTiming(1, { duration: 320, easing });
    actionIn.value = withDelay(revealCopy ? 185 : 120, withTiming(1, { duration: revealCopy ? 235 : 400, easing }));
    copyIn.value = revealCopy ? withDelay(120, withTiming(1, { duration: 275, easing })) : 1;
  }, [reduceMotion, artScale, artOpacity, actionIn, copyIn, revealCopy]);

  const copyStyle = useAnimatedStyle(() => ({
    opacity: copyIn.value,
    transform: [{ translateY: (1 - copyIn.value) * 8 }],
  }));
  const artStyle = useAnimatedStyle(() => ({ opacity: artOpacity.value, transform: [{ scale: artScale.value }] }));
  const actionStyle = useAnimatedStyle(() => ({
    opacity: actionIn.value,
    transform: [{ translateY: (1 - actionIn.value) * 12 }],
  }));

  return (
    <View style={[styles.hero, { minHeight: artHeight + CONTENT_DROP }]}>
      <View style={styles.artClip} pointerEvents="none">
        <Animated.View style={[StyleSheet.absoluteFill, artStyle]}>
          {artUrl ? (
            <Image
              source={{ uri: artUrl }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={220}
              priority="high"
              accessible={false}
            />
          ) : (
            <View style={styles.fallback}>
              <Ionicons name={fallbackIcon} size={44} color={theme.colors.textFaint} />
            </View>
          )}
        </Animated.View>
        {/* One wash: a little shade for the top bar, clear art, then the page colour. */}
        <LinearGradient
          colors={[
            withAlpha(theme.colors.background, 0.6),
            withAlpha(theme.colors.background, 0),
            withAlpha(theme.colors.background, 0),
            withAlpha(theme.colors.background, 0.86),
            theme.colors.background,
          ]}
          locations={[0, 0.22, 0.42, 0.78, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>

      <Animated.View style={[styles.copy, revealCopy && copyStyle, { paddingTop: insets.top + 64 }]}>
        {accessType ? (
          <View style={styles.badgeRow}>
            <AccessBadge accessType={accessType} />
          </View>
        ) : null}
        <ThemedText variant="display" accessibilityRole="header" style={styles.title}>
          {title}
        </ThemedText>
        {tags.length > 0 && (
          <View style={styles.tags}>
            {tags.map((tag, index) => (
              <View key={tag.key} style={styles.tag}>
                <Pressable
                  onPress={tag.onPress}
                  disabled={!tag.onPress}
                  accessibilityRole={tag.onPress ? "button" : "text"}
                  hitSlop={{ top: 12, bottom: 12, left: 4, right: 4 }}
                  style={({ pressed }) => [styles.tagPress, pressed && styles.tagPressed]}
                >
                  <ThemedText variant="caption" weight="bold" color={theme.colors.textBody} style={styles.tagText}>
                    {tag.label}
                  </ThemedText>
                </Pressable>
                {index < tags.length - 1 && (
                  <ThemedText variant="caption" color={theme.colors.textFaint}>
                    ·
                  </ThemedText>
                )}
              </View>
            ))}
          </View>
        )}
      </Animated.View>

      <Animated.View style={[styles.controls, actionStyle]}>
        <SideButton action={leading} />
        {action ? <PillButton action={action} /> : null}
        {trailing ? <SideButton action={trailing} /> : <View style={styles.side} />}
      </Animated.View>
    </View>
  );
}

function PillButton({ action }: { action: HeroAction }) {
  const reduceMotion = useReducedMotion();
  const { kind } = action;
  const fill =
    kind === "locked" ? theme.colors.premium : kind === "disabled" ? theme.colors.surfaceElevated : theme.colors.play;
  const ink = kind === "locked" ? theme.colors.onPremium : kind === "disabled" ? theme.colors.textMuted : theme.colors.onPlay;
  const inert = kind === "busy" || kind === "disabled" || !action.onPress;

  return (
    <Pressable
      onPress={action.onPress}
      disabled={inert}
      accessibilityRole="button"
      accessibilityLabel={action.accessibilityLabel ?? action.label}
      accessibilityState={{ disabled: inert, busy: kind === "busy" }}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: fill },
        pressed && !inert && (reduceMotion ? styles.pressedStill : styles.pressed),
      ]}
    >
      {kind === "busy" ? (
        <PulseDots color={ink} />
      ) : (
        <>
          <Ionicons name={kind === "locked" ? "lock-closed" : "play"} size={20} color={ink} />
          <ThemedText variant="button" numberOfLines={2} style={[styles.pillLabel, { color: ink }]}>
            {action.label}
          </ThemedText>
        </>
      )}
    </Pressable>
  );
}

function SideButton({ action }: { action: HeroSideAction }) {
  const reduceMotion = useReducedMotion();
  return (
    <Pressable
      onPress={action.onPress}
      accessibilityRole="button"
      accessibilityLabel={action.accessibilityLabel ?? action.label}
      accessibilityState={action.selected !== undefined ? { selected: action.selected } : undefined}
      style={({ pressed }) => [styles.side, pressed && (reduceMotion ? styles.pressedStill : styles.pressed)]}
    >
      <View style={styles.sideDisc}>
        <Ionicons name={action.icon} size={24} color={action.iconColor ?? theme.colors.text} />
      </View>
      <ThemedText variant="label" numberOfLines={2} color={theme.colors.textMuted} style={styles.sideLabel}>
        {action.label}
      </ThemedText>
    </Pressable>
  );
}

/** The hero's silhouette while the title loads: the art, then the title, pill and buttons. */
export function TitleHeroSkeleton({ artUrl }: { artUrl?: string } = {}) {
  const artHeight = useTitleHeroHeight();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {artUrl ? (
        <View style={{ height: artHeight }}>
          <Image source={{ uri: artUrl }} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />
          <LinearGradient
            colors={[withAlpha(theme.colors.background, 0), theme.colors.background]}
            style={styles.skeletonScrim}
          />
        </View>
      ) : (
        <Skeleton width="100%" height={artHeight} radius="xs" style={styles.skeletonArt} />
      )}
      <View style={styles.skeletonCopy}>
        <Skeleton width={80} height={24} radius="pill" />
        <Skeleton width="62%" height={30} radius="sm" style={styles.skeletonTitle} />
        <Skeleton width="42%" height={14} radius="xs" style={styles.skeletonTags} />
        <View style={styles.controls}>
          <Skeleton width={SIDE_DISC} height={SIDE_DISC} radius="3xl" />
          <Skeleton width={PILL_MAX_WIDTH - 44} height={PILL_HEIGHT} radius="3xl" />
          <Skeleton width={SIDE_DISC} height={SIDE_DISC} radius="3xl" />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { justifyContent: "flex-end" },
  artClip: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: CONTENT_DROP,
    overflow: "hidden",
    backgroundColor: theme.colors.surface,
  },
  fallback: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  copy: { alignItems: "center", paddingHorizontal: theme.layout.screenPadding },
  badgeRow: { flexDirection: "row", justifyContent: "center" },
  title: { marginTop: 10, textAlign: "center" },
  tags: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 6, marginTop: 6 },
  tag: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" },
  tagPress: { flexShrink: 1 },
  tagPressed: { opacity: 0.6 },
  tagText: { textAlign: "center" },
  controls: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "flex-start",
    gap: 10,
    marginTop: 20,
    paddingHorizontal: theme.layout.screenPadding,
  },
  pill: {
    flex: 1,
    maxWidth: PILL_MAX_WIDTH,
    minHeight: PILL_HEIGHT,
    borderRadius: theme.radius["3xl"],
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  pillLabel: { flexShrink: 1, textAlign: "center" },
  side: { width: SIDE_WIDTH, alignItems: "center", gap: 6 },
  sideDisc: {
    width: SIDE_DISC,
    height: SIDE_DISC,
    borderRadius: SIDE_DISC / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.tonal,
  },
  /** Wider than its button, so a long Burmese word stays on one line; it sits below the pill. */
  sideLabel: { textAlign: "center", letterSpacing: 0, marginHorizontal: -14 },
  pressed: { transform: [{ scale: 0.96 }] },
  pressedStill: { opacity: 0.75 },
  skeletonArt: { borderRadius: 0 },
  skeletonScrim: { position: "absolute", bottom: 0, left: 0, right: 0, height: "55%" },
  /** Pulls the lines up over the foot of the art, where the loaded page has them. */
  skeletonCopy: { marginTop: -134, alignItems: "center" },
  skeletonTitle: { marginTop: 10 },
  skeletonTags: { marginTop: 8 },
});
