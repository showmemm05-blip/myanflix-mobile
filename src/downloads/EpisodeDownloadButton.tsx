import { Pressable, StyleSheet } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
// Deep import, not the "@expo/vector-icons" root: that barrel statically
// require()s all 15 icon sets, bundling 19 TTFs (4 MB). Don't "tidy" it back.
import Ionicons from "@expo/vector-icons/Ionicons";
import { ThemedText } from "@/components/ui/ThemedText";
import { theme } from "@/theme";
import { resume } from "./downloads";
import { useTitleDownload } from "./useTitleDownload";

/** The round button beside each episode: says where its download stands. */
export function EpisodeDownloadButton({
  episodeId,
  title,
  onStart,
  onOpenDownloads,
}: {
  episodeId: string;
  title: string;
  onStart: () => void;
  onOpenDownloads: () => void;
}) {
  const download = useTitleDownload(episodeId);
  const reduceMotion = useReducedMotion();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${download.label} ${title}`}
      onPress={() => {
        if (download.item?.state === "failed") void resume(download.item);
        else if (download.item) onOpenDownloads();
        else onStart();
      }}
      style={({ pressed }) => [styles.button, pressed && (reduceMotion ? styles.pressedStill : styles.pressed)]}
    >
      {/* While it is coming down, how far it has got says more than an icon. */}
      {download.item?.state === "downloading" ? (
        <ThemedText variant="overline" tabular color={theme.colors.text} style={styles.percent}>
          {download.label}
        </ThemedText>
      ) : (
        <Ionicons name={download.icon} size={20} color={download.color ?? theme.colors.text} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: theme.layout.minTouch,
    height: theme.layout.minTouch,
    borderRadius: theme.layout.minTouch / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surfaceElevated,
  },
  percent: { letterSpacing: 0 },
  pressed: { transform: [{ scale: 0.96 }] },
  pressedStill: { opacity: 0.7 },
});
