import { StyleSheet, View } from "react-native";
import { Skeleton } from "@/components/common/Skeleton";
import { ThemedText } from "@/components/ui/ThemedText";
import { PosterCellSkeleton } from "@/components/search/PosterCell";
import type { SearchGridLayout } from "@/components/search/useSearchGrid";
import { useLanguage } from "@/localization/LanguageProvider";
import { theme } from "@/theme";

/** Three rows of the grid — the first screenful on a phone. */
const GRID_SKELETON_ROWS = 3;

/**
 * The count row's silhouette — the count bar on the left and the real number
 * of pills on the right (People always; Filter only where the screen would
 * draw it in this row), so nothing reflows when the header lands.
 */
function HeaderSkeleton({ pills }: { pills: number }) {
  return (
    <View style={styles.header}>
      <Skeleton width={170} height={16} radius="xs" style={styles.count} />
      <View style={styles.headerActions}>
        {Array.from({ length: pills }, (_, index) => index).map((index) => (
          <Skeleton key={index} width={index === 0 ? 92 : 84} height={34} radius="pill" />
        ))}
      </View>
    </View>
  );
}

/** Every search grid has the same poster shape, including books. */
function PosterPlaceholders({ grid, count }: { grid: SearchGridLayout; count: number }) {
  return (
    <View style={[styles.grid, { columnGap: grid.gap, rowGap: grid.rowGap }]}>
      {Array.from({ length: count }, (_, index) => (
        <PosterCellSkeleton key={index} width={grid.cellWidth} />
      ))}
    </View>
  );
}

/** Discovery already has its heading. A submitted search also needs a count row. */
export function ResultsSkeleton({
  grid,
  pills = 0,
  topPadding = 0,
}: {
  grid: SearchGridLayout;
  pills?: number;
  topPadding?: number;
}) {
  const { t } = useLanguage();
  return (
    <View style={{ paddingTop: topPadding }} accessible accessibilityRole="progressbar" accessibilityLabel={t.common.loading}>
      {pills > 0 ? <HeaderSkeleton pills={pills} /> : null}
      <PosterPlaceholders grid={grid} count={grid.columns * (pills > 0 ? GRID_SKELETON_ROWS : 1)} />
    </View>
  );
}

/** The All tab still previews three popular titles. */
export function IdleSkeleton({ grid, title }: { grid: SearchGridLayout; title: string }) {
  const { t } = useLanguage();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t.common.loading}>
      <ThemedText variant="section" style={styles.sectionTitle}>
        {title}
      </ThemedText>
      <PosterPlaceholders grid={grid} count={3} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: theme.layout.minTouch,
    marginBottom: 14,
    gap: theme.spacing.sm,
    paddingHorizontal: theme.layout.screenPadding,
  },
  count: { flexShrink: 1 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: theme.layout.screenPadding,
  },
  sectionTitle: { paddingHorizontal: theme.layout.screenPadding, marginBottom: 14 },
});
