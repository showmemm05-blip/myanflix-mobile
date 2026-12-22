import { useCallback, useMemo, type ComponentProps } from "react";
import { FlatList, StyleSheet, View, type ListRenderItemInfo } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { ThemedText } from "@/components/ui/ThemedText";
import { ActorAvatar } from "@/components/common/ActorAvatar";
import { Skeleton } from "@/components/common/Skeleton";
import { useLanguage } from "@/localization/LanguageProvider";
import { theme } from "@/theme";

const AVATAR_SIZE = 64;

/**
 * All a face needs. Deliberately the MINIMUM: the search result row
 * (`ActorListItem`) and a movie's inline cast entry (`MovieActorRef`) both
 * satisfy it, so one rail serves both without either side widening.
 */
export interface RailPerson {
  id: string;
  name: string;
  imageUrl: string | null;
}

const keyExtractor = (actor: RailPerson) => actor.id;

interface Props<T extends RailPerson> {
  actors: T[];
  /**
   * Generic in the item, not fixed to `RailPerson`: a caller's handler may ask
   * for its OWN richer row (Search hands one typed `ActorListItem`), which a
   * `(actor: RailPerson) => void` parameter would reject under
   * strictFunctionTypes.
   */
  onPress: (actor: T) => void;
  onSeeAll?: () => void;
  /** Heading above the row. Defaults to the Search screen's "People". */
  title?: string;
  /** Leading icon for the heading. `null` omits it. */
  icon?: ComponentProps<typeof SectionHeader>["icon"] | null;
  /** Set false inside an already-padded container. */
  inset?: boolean;
  /** The headshot diameter. */
  avatarSize?: number;
}

/** Keep the same heading and portrait sizes while the first page loads. */
export function PeopleRailSkeleton({ title, onSeeAll, avatarSize }: {
  title: string;
  onSeeAll: () => void;
  avatarSize: number;
}) {
  const { t } = useLanguage();
  return (
    <View style={styles.section}>
      <SectionHeader title={title} onSeeAll={onSeeAll} seeAllLabel={t.common.seeAll} seeAllTone="text" />
      <View style={[styles.row, styles.rowInset, styles.placeholder]} accessibilityRole="progressbar">
        {[0, 1, 2, 3, 4].map((index) => (
          <View key={index} style={[styles.cell, { width: avatarSize + 16 }]}>
            <Skeleton width={avatarSize} height={avatarSize} radius="pill" />
            <Skeleton width="70%" height={14} radius="xs" />
          </View>
        ))}
      </View>
    </View>
  );
}

/** Tapping a portrait opens the actor or author page. */
export function PeopleRail<T extends RailPerson>({
  actors,
  onPress,
  onSeeAll,
  title,
  icon = "people-outline",
  inset = true,
  avatarSize = AVATAR_SIZE,
}: Props<T>) {
  const { t } = useLanguage();
  const cellStyle = useMemo(() => [styles.cell, { width: avatarSize + 16 }], [avatarSize]);

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<T>) => (
      <PressableScale onPress={() => onPress(item)} accessibilityLabel={item.name} style={cellStyle}>
        <ActorAvatar name={item.name} imageUrl={item.imageUrl} size={avatarSize} />
        <ThemedText variant="cardTitle" numberOfLines={2} style={styles.name}>
          {item.name}
        </ThemedText>
      </PressableScale>
    ),
    [onPress, cellStyle, avatarSize],
  );

  return (
    <View style={styles.section}>
      <SectionHeader
        title={title ?? t.search.people}
        icon={icon ?? undefined}
        inset={inset}
        onSeeAll={onSeeAll}
        seeAllLabel={t.common.seeAll}
        seeAllTone="text"
      />
      <FlatList
        horizontal
        data={actors}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.row, inset && styles.rowInset]}
        // The search field sits above this rail, so a tap on a face must land
        // even while the keyboard is up, and a drag must put it away.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: theme.spacing.xs },
  row: { gap: theme.spacing.sm },
  placeholder: { flexDirection: "row", overflow: "hidden" },
  rowInset: { paddingHorizontal: theme.layout.screenPadding },
  cell: { alignItems: "center", gap: theme.spacing.xs },
  name: { textAlign: "center" },
});
