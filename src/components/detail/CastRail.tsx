import { memo, useCallback } from "react";
import { FlatList, StyleSheet, View, useWindowDimensions, type ListRenderItem } from "react-native";
import { Image } from "expo-image";
import { ThemedText } from "@/components/ui/ThemedText";
import { PressableScale } from "@/components/ui/PressableScale";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { personInitials } from "@/components/common/ActorAvatar";
import { theme } from "@/theme";
import type { MovieActorRef } from "@/types/movie";

/** Four tiles across a phone; a wide screen does not stretch them past this. */
const PER_SCREEN = 4;
const MAX_TILE = 104;
const TILE_HEIGHT = 100;
const GAP = 8;

/** The initials tiles take turns through these. */
const TINTS = [
  { fill: theme.colors.avatar, ink: theme.colors.onAvatar },
  { fill: theme.colors.tintBlue, ink: theme.colors.onTintBlue },
  { fill: theme.colors.tintGreen, ink: theme.colors.onTintGreen },
  { fill: theme.colors.tintGold, ink: theme.colors.premium },
];

interface Props {
  title: string;
  actors: MovieActorRef[];
  /** Stable (memoized by the screen) — it is every cell's prop. */
  onPress: (actor: MovieActorRef) => void;
}

const keyExtractor = (actor: MovieActorRef) => actor.id;
const Separator = () => <View style={styles.separator} />;

const CastCell = memo(function CastCell({
  actor,
  index,
  width,
  onPress,
}: {
  actor: MovieActorRef;
  index: number;
  width: number;
  onPress: (actor: MovieActorRef) => void;
}) {
  const tint = TINTS[index % TINTS.length];
  return (
    <PressableScale onPress={() => onPress(actor)} accessibilityLabel={actor.name} style={{ width }}>
      <View style={[styles.tile, { backgroundColor: tint.fill }]}>
        {actor.imageUrl ? (
          <Image
            source={{ uri: actor.imageUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={180}
            cachePolicy="memory-disk"
            accessible={false}
          />
        ) : (
          <ThemedText variant="title" weight="black" color={tint.ink}>
            {personInitials(actor.name)}
          </ThemedText>
        )}
      </View>
      {/* Two lines, centred: a person's name is never cut to an ellipsis on one. */}
      <ThemedText variant="cardMeta" weight="bold" color={theme.colors.text} numberOfLines={2} style={styles.name}>
        {actor.name}
      </ThemedText>
    </PressableScale>
  );
});

/**
 * The cast on a title page — upright tiles (a photo when the catalogue has one,
 * initials otherwise) with the name under each; a tap opens that person's page.
 * Nothing at all when the title carries no cast.
 */
export function CastRail({ title, actors, onPress }: Props) {
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.min(
    MAX_TILE,
    Math.floor((windowWidth - theme.layout.screenPadding * 2 - GAP * (PER_SCREEN - 1)) / PER_SCREEN),
  );
  const renderItem = useCallback<ListRenderItem<MovieActorRef>>(
    ({ item, index }) => <CastCell actor={item} index={index} width={width} onPress={onPress} />,
    [onPress, width],
  );

  if (actors.length === 0) return null;

  return (
    <View>
      <SectionHeader title={title} />
      <FlatList
        horizontal
        data={actors}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ItemSeparatorComponent={Separator}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.list}
        snapToInterval={width + GAP}
        decelerationRate="fast"
        snapToAlignment="start"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: theme.layout.screenPadding },
  separator: { width: GAP },
  tile: { height: TILE_HEIGHT, borderRadius: 16, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  name: { marginTop: 6, textAlign: "center" },
});
