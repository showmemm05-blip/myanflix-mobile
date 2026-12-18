import { useCallback, useEffect, useRef } from "react";
import { ActivityIndicator, FlatList, StyleSheet, View, type ListRenderItem } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import type { UseInfiniteQueryResult } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TopBar } from "@/components/layout/TopBar";
import { NextPageFooter } from "@/components/search/NextPageFooter";
import { EmptyState } from "@/components/ui/EmptyState";
import { useDockClearance } from "@/hooks/useDockClearance";
import type { PosterGridLayout } from "@/hooks/usePosterGrid";
import { useLanguage } from "@/localization/LanguageProvider";
import { theme } from "@/theme";

interface Props<T> {
  grid: PosterGridLayout;
  items: T[];
  renderItem: ListRenderItem<T>;
  title: string;
  emptyMessage: string;
  onBack: () => void;
  loading: boolean;
  retry?: () => void;
  feed: Pick<UseInfiniteQueryResult, "hasNextPage" | "isFetching" | "isFetchingNextPage" | "isFetchNextPageError" | "fetchNextPage">;
}

export function RecommendationGrid<T extends { id: string }>({
  grid, items, renderItem, title, emptyMessage, onBack, loading, retry, feed,
}: Props<T>) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const bottom = useDockClearance();
  const focused = useIsFocused();
  const {
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = feed;
  const endPending = useRef(false);
  const loadNextPage = useCallback(() => {
    if (!focused || !hasNextPage || isFetchingNextPage) return;
    if (isFetching) endPending.current = true;
    else void fetchNextPage({ cancelRefetch: false });
  }, [focused, hasNextPage, isFetching, isFetchingNextPage, fetchNextPage]);
  useEffect(() => {
    if (!hasNextPage || !focused || isFetchNextPageError) endPending.current = false;
    if (!isFetching && endPending.current) {
      endPending.current = false;
      loadNextPage();
    }
  }, [focused, hasNextPage, isFetching, isFetchNextPageError, loadNextPage]);

  return (
    <View style={styles.page}>
      <TopBar title={title} onBack={onBack} />
      {loading ? (
        <View
          style={styles.loading}
          accessibilityRole="progressbar"
          accessibilityLabel={t.common.loading}
        >
          <ActivityIndicator color={theme.colors.textMuted} />
        </View>
      ) : items.length > 0 ? (
        <FlatList
          key={grid.columns}
          data={items}
          numColumns={grid.columns}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          onEndReached={isFetchNextPageError ? undefined : loadNextPage}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            <NextPageFooter
              grid={grid}
              kind="poster"
              loading={isFetchingNextPage}
              failed={isFetchNextPageError}
              onRetry={loadNextPage}
            />
          }
          columnWrapperStyle={{ gap: grid.gap }}
          contentContainerStyle={{
            rowGap: grid.gap,
            paddingTop: theme.spacing.md,
            paddingBottom: bottom,
            paddingLeft: insets.left + grid.contentPadding,
            paddingRight: insets.right + grid.contentPadding,
          }}
        />
      ) : retry ? (
        <EmptyState
          message={t.common.somethingWentWrong}
          icon="alert-circle-outline"
          actionLabel={t.common.retry}
          onAction={retry}
          tone={theme.colors.danger}
        />
      ) : (
        <EmptyState message={emptyMessage} icon="film-outline" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  loading: { flex: 1, justifyContent: "center", alignItems: "center" },
});
