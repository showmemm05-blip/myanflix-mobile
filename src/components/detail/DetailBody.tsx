import { Pressable, StyleSheet, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
// Deep import, not the "@expo/vector-icons" root: that barrel statically
// require()s all 15 icon sets, bundling 19 TTFs (4 MB). Don't "tidy" it back.
import Ionicons from "@expo/vector-icons/Ionicons";
import { ThemedText } from "@/components/ui/ThemedText";
import { theme } from "@/theme";

/*
 * The building blocks of a title page's panel, shared by MovieDetails and
 * SeriesDetails so the two pages can never drift: the fact tiles, the details
 * box, the row that opens more, and the subscriber's note.
 */

/* ------------------------------------------------------------------ */

export interface FactItem {
  key: string;
  label: string;
  value: string;
  /** Gold value (the rating). */
  gold?: boolean;
}

/**
 * RATING · YEAR · LENGTH · AGE as tiles. A tile only exists for a value the
 * catalogue really has, and a narrow phone wraps them to a second row.
 */
export function FactTiles({ items }: { items: FactItem[] }) {
  if (items.length === 0) return null;
  return (
    <View style={styles.tiles}>
      {items.map((item) => (
        <View key={item.key} style={styles.tile} accessible accessibilityLabel={`${item.label}: ${item.value}`}>
          <ThemedText
            variant="compactTitle"
            weight="black"
            tabular
            numberOfLines={1}
            adjustsFontSizeToFit
            color={item.gold ? theme.colors.premium : theme.colors.text}
          >
            {item.value}
          </ThemedText>
          <ThemedText variant="overline" weight="regular" color={theme.colors.textFaint} style={styles.tileLabel}>
            {item.label}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

/* ------------------------------------------------------------------ */

export interface DetailRow {
  key: string;
  label: string;
  value: string;
}

/** Director, type, language… as label and value rows in one box. */
export function DetailCard({ rows }: { rows: DetailRow[] }) {
  if (rows.length === 0) return null;
  return (
    <View style={styles.card}>
      {rows.map((row, index) => (
        <View
          key={row.key}
          style={[styles.row, index < rows.length - 1 && styles.rowDivided]}
          accessible
          accessibilityLabel={`${row.label}: ${row.value}`}
        >
          <ThemedText variant="muted" color={theme.colors.textFaint}>
            {row.label}
          </ThemedText>
          <ThemedText variant="muted" weight="bold" color={theme.colors.text} style={styles.rowValue}>
            {row.value}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

/* ------------------------------------------------------------------ */

/** A wide row that opens something below it ("Comments (12)"). */
export function OpenRow({ label, onPress }: { label: string; onPress: () => void }) {
  const reduceMotion = useReducedMotion();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ expanded: false }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.open, pressed && (reduceMotion ? styles.pressedStill : styles.pressed)]}
    >
      <ThemedText variant="body" weight="extrabold" style={styles.openLabel}>
        {label}
      </ThemedText>
      <Ionicons name="chevron-forward" size={20} color={theme.colors.text} />
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */

/** The green-shield note a subscriber sees on a premium series. */
export function UnlockedNote({ text }: { text: string }) {
  return (
    <View style={styles.unlocked}>
      <Ionicons name="shield-checkmark-outline" size={18} color={theme.colors.finance} style={styles.unlockedIcon} />
      <ThemedText variant="caption" weight="regular" color={theme.colors.textMuted} style={styles.unlockedText}>
        {text}
      </ThemedText>
    </View>
  );
}

/* ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
  tile: {
    flexGrow: 1,
    flexBasis: "22%",
    minWidth: 64,
    minHeight: 64,
    borderRadius: 14,
    paddingHorizontal: 6,
    paddingVertical: theme.spacing.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surfaceElevated,
  },
  tileLabel: { textAlign: "center", letterSpacing: 0 },

  card: {
    borderRadius: 16,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
    backgroundColor: theme.colors.surfaceElevated,
  },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 12 },
  rowDivided: { borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  rowValue: { flexShrink: 1, textAlign: "right" },

  open: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 56,
    borderRadius: 16,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    backgroundColor: theme.colors.surfaceElevated,
  },
  openLabel: { flex: 1 },

  unlocked: { flexDirection: "row", gap: 10 },
  unlockedIcon: { marginTop: 1 },
  unlockedText: { flex: 1 },

  pressed: { transform: [{ scale: 0.98 }] },
  pressedStill: { opacity: 0.7 },
});
