import { canDownload } from "@/downloads/native";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { PressableScale } from "@/components/ui/PressableScale";
import { ThemedText } from "@/components/ui/ThemedText";
import { useLanguage } from "@/localization/LanguageProvider";
import { theme } from "@/theme";

interface Props {
  onOpenFavorites: () => void;
  onOpenHistory: () => void;
  onOpenDownloads: () => void;
}

export function ProfileLibrary({ onOpenFavorites, onOpenHistory, onOpenDownloads }: Props) {
  const { t } = useLanguage();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width < 340 || fontScale > 1.35;
  const shortcuts: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void }[] = [
    { label: t.profile.myList, icon: "bookmark-outline", onPress: onOpenFavorites },
    { label: t.profile.watchHistory, icon: "time-outline", onPress: onOpenHistory },
    ...(canDownload
      ? [{ label: t.downloads.library, icon: "download-outline" as const, onPress: onOpenDownloads }]
      : []),
  ];

  return (
    <View style={styles.group}>
      <ThemedText variant="section" accessibilityRole="header">{t.profile.yourLibrary}</ThemedText>
      <View style={[styles.shortcuts, stacked && styles.shortcutsStacked]}>
        {shortcuts.map(({ label, icon, onPress }) => (
          <PressableScale
            key={icon}
            onPress={onPress}
            accessibilityLabel={label}
            style={[styles.shortcut, stacked && styles.shortcutStacked]}
          >
            <Ionicons name={icon} size={24} color={theme.colors.text} />
            <ThemedText variant="caption" weight="bold" style={[styles.shortcutLabel, !stacked && styles.centered]}>{label}</ThemedText>
          </PressableScale>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { paddingHorizontal: theme.layout.screenPadding, gap: theme.spacing.md },
  shortcuts: { flexDirection: "row", gap: theme.spacing.sm },
  shortcutsStacked: { flexDirection: "column" },
  shortcut: {
    flex: 1,
    minWidth: 0,
    minHeight: 76,
    justifyContent: "center",
    alignItems: "center",
    padding: theme.spacing.sm,
    gap: theme.spacing.sm,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.surface,
  },
  shortcutStacked: {
    flex: 0,
    flexDirection: "row",
    justifyContent: "flex-start",
    minHeight: 48,
    paddingHorizontal: theme.spacing.md,
  },
  shortcutLabel: { flexShrink: 1, minWidth: 0 },
  centered: { textAlign: "center" },
});
