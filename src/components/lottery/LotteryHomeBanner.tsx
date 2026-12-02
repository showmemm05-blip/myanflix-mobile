import { memo } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@expo/vector-icons/Ionicons";
import { HomeArtwork } from "@/components/home/HomeArtwork";
import { HomeCardFrame } from "@/components/home/HomeCardFrame";
import { PressableScale } from "@/components/ui/PressableScale";
import { ThemedText } from "@/components/ui/ThemedText";
import { useLanguage } from "@/localization/LanguageProvider";
import { LT } from "@/lottery/theme/tokens";
import { theme, withAlpha } from "@/theme";

const PAPER_LIGHT = [withAlpha(LT.cream, 0.18), withAlpha(LT.cream, 0)] as const;

/** The Lottery ticket uses the Movies carousel's frame size. */
export const LotteryHomeBanner = memo(function LotteryHomeBanner({
  frameWidth,
  frameHeight,
  onOpen,
}: {
  frameWidth: number;
  frameHeight: number;
  onOpen: () => void;
}) {
  const { t } = useLanguage();
  return (
    <HomeCardFrame finish="lottery" style={{ width: frameWidth }}>
      <PressableScale
        onPress={onOpen}
        accessibilityLabel={t.lottery.bannerA11y}
        dimOnPress
        style={[styles.card, { minHeight: frameHeight }]}
      >
        <View style={styles.artwork} pointerEvents="none">
          <HomeArtwork scene="lottery" />
          <LinearGradient colors={PAPER_LIGHT} style={StyleSheet.absoluteFill} />
        </View>
        <View style={styles.footer}>
          <View style={styles.copy}>
            <ThemedText variant="title" weight="extrabold" color={LT.ink} maxFontSizeMultiplier={1.5} style={styles.heading}>
              {t.lottery.bannerKicker}
            </ThemedText>
            <ThemedText variant="caption" color={LT.ink} maxFontSizeMultiplier={1.5} numberOfLines={2}>
              {t.lottery.bannerDescription}
            </ThemedText>
          </View>
          <View style={styles.action}>
            <ThemedText variant="caption" weight="extrabold" color={LT.ink} maxFontSizeMultiplier={1.5} style={styles.actionLabel}>
              {t.lottery.bannerCta}
            </ThemedText>
            <Ionicons name="arrow-up-outline" size={14} color={LT.ink} style={styles.arrow} accessible={false} importantForAccessibility="no" />
          </View>
        </View>
      </PressableScale>
    </HomeCardFrame>
  );
});

const styles = StyleSheet.create({
  card: {
    overflow: "hidden",
    backgroundColor: LT.cream,
    borderRadius: theme.radius["2xl"],
  },
  artwork: { flex: 1, minHeight: 92 },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    backgroundColor: "#FFE9C8",
    borderTopColor: "#9A563959",
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  copy: { flex: 1, minWidth: 0 },
  heading: { fontSize: 23 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: theme.layout.minTouch,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: "#FFF1D8",
    borderColor: LT.lineStrong,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionLabel: { flexShrink: 1 },
  arrow: { transform: [{ rotate: "45deg" }] },
});
