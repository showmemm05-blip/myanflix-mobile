import { useCallback, useMemo } from "react";
import type { ListRenderItemInfo } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { SeriesPosterCell } from "@/components/search/PosterCell";
import { usePosterGrid } from "@/hooks/usePosterGrid";
import { useSeriesRecommendations } from "@/hooks/useSeriesRecommendations";
import { useLanguage } from "@/localization/LanguageProvider";
import type { SearchStackParamList } from "@/navigation/types";
import type { SeriesListItem } from "@/types/series";
import { RecommendationGrid } from "./RecommendationGrid";

type Props = NativeStackScreenProps<SearchStackParamList, "SeriesRecommendations">;

export function SeriesRecommendationsScreen({ navigation }: Props) {
  const { t } = useLanguage();
  const grid = usePosterGrid();
  const focused = useIsFocused();
  const feed = useSeriesRecommendations(focused);
  const items = useMemo(() => {
    const unique = new Map<string, SeriesListItem>();
    for (const page of feed.data?.pages ?? []) {
      for (const series of page.items) unique.set(series.id, series);
    }
    return [...unique.values()];
  }, [feed.data]);
  const openSeries = useCallback(
    (series: SeriesListItem) => navigation.navigate("SeriesDetails", { seriesId: series.id }),
    [navigation],
  );
  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<SeriesListItem>) => (
      <SeriesPosterCell series={item} width={grid.cellWidth} onPress={openSeries} drawnFallback markNew />
    ),
    [grid.cellWidth, openSeries],
  );
  return (
    <RecommendationGrid
      grid={grid}
      title={t.hub.youMayLikeSeries}
      emptyMessage={t.hub.emptySeriesBody}
      onBack={() => navigation.goBack()}
      feed={feed}
      items={items}
      renderItem={renderItem}
      loading={feed.isPending}
      retry={feed.isError && !feed.data ? () => void feed.refetch() : undefined}
    />
  );
}
