import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { downloadsApi, type DownloadOption } from "@/api/downloads.api";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { ThemedText } from "@/components/ui/ThemedText";
import { useLanguage } from "@/localization/LanguageProvider";
import { theme } from "@/theme";
import { deviceId, enqueue, library, type NewDownload } from "./downloads";
import { formatSize, qualityName } from "./format";
import { Offline } from "./native";
import { useDownloadOwner } from "./useDownloadedSource";

export type DownloadRequestItem = Omit<NewDownload, "userId" | "quality" | "bytes">;

const height = (quality: string) => parseInt(quality, 10);

/** The wanted quality, else the best one below it, else the smallest there is. */
function pick(options: DownloadOption[], wanted: string) {
  const sorted = [...options].sort((a, b) => height(b.quality) - height(a.quality));
  return sorted.find((o) => height(o.quality) <= height(wanted)) ?? sorted[sorted.length - 1];
}

/** One tap on a quality starts the download: a movie, or every episode given. */
export function DownloadSheet({
  visible,
  heading,
  items,
  onClose,
}: {
  visible: boolean;
  heading: string;
  items: DownloadRequestItem[];
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const d = t.downloads;
  const owner = useDownloadOwner();
  const insets = useSafeAreaInsets();
  const results = useQueries({
    queries: items.map((item) => ({
      queryKey: ["download-options", item.movieId],
      queryFn: ({ signal }: { signal: AbortSignal }) => downloadsApi.options(item.movieId, { signal }),
      enabled: visible,
      staleTime: 5 * 60_000,
    })),
  });
  const usage = useQuery({
    queryKey: ["download-usage"],
    queryFn: () => Offline!.usage(),
    enabled: visible && !!Offline,
    staleTime: 0,
  });

  // A whole season may be more than the account has slots left for.
  const room = useQuery({
    queryKey: ["download-room", owner],
    enabled: visible && items.length > 1 && !!owner,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const [device, slots] = await Promise.all([deviceId(), downloadsApi.slots({ signal })]);
      const unsent = library
        .getState()
        .items.filter(
          (x) =>
            x.userId === owner &&
            x.state === "queued" &&
            !slots.items.some((s) => s.movieId === x.movieId && s.deviceId === device),
        ).length;
      return Math.max(0, slots.limit - slots.items.length - unsent);
    },
  });
  const allowed = items.length > 1 && room.data !== undefined ? Math.min(items.length, room.data) : items.length;

  const loading = results.some((r) => r.isPending);
  const failed = results.some((r) => r.isError);
  const lists = results.map((r) => r.data?.qualities ?? []);
  const choices =
    loading || failed || !lists.length || lists.some((list) => !list.length)
      ? []
      : lists[0].map((option) => ({
          quality: option.quality,
          bytes: lists.slice(0, allowed).reduce((sum, list) => sum + pick(list, option.quality).bytes, 0),
        }));

  const start = (quality: string) => {
    if (!owner) return;
    void enqueue(
      items.slice(0, allowed).map((item, index) => {
        const chosen = pick(lists[index], quality);
        return { ...item, userId: owner, quality: chosen.quality, bytes: chosen.bytes };
      }),
    );
    onClose();
  };

  return (
    <BottomSheet
      visible={visible}
      title={d.chooseQuality}
      subtitle={heading}
      onClose={onClose}
      showClose
      snapHeight={190 + Math.max(choices.length, 2) * 64 + (allowed < items.length ? 32 : 0) + insets.bottom}
    >
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
        {loading && <ThemedText variant="muted">{t.common.loading}</ThemedText>}
        {failed && (
          <Button
            title={t.common.retry}
            variant="secondary"
            onPress={() => results.forEach((r) => void (r.isError && r.refetch()))}
          />
        )}
        {!loading && !failed && !choices.length && <ThemedText variant="muted">{d.unavailable}</ThemedText>}
        {allowed < items.length && (
          <ThemedText variant="caption" color={theme.colors.premium}>
            {d.roomLeft.replace("{count}", String(allowed))}
          </ThemedText>
        )}
        {choices.map((choice) => {
          const fits = !usage.data || choice.bytes < usage.data.free;
          return (
            <Pressable
              key={choice.quality}
              accessibilityRole="button"
              accessibilityState={{ disabled: !fits }}
              disabled={!fits || !owner || !allowed}
              onPress={() => start(choice.quality)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed, !fits && styles.disabled]}
            >
              <View style={styles.name}>
                <ThemedText variant="body" weight="bold">
                  {qualityName(d, choice.quality)}
                </ThemedText>
                <ThemedText variant="caption" color={theme.colors.textMuted}>
                  {choice.quality}
                </ThemedText>
              </View>
              <ThemedText variant="body" tabular color={theme.colors.textMuted}>
                {formatSize(choice.bytes)}
              </ThemedText>
              <Ionicons name="arrow-down-circle" size={26} color={theme.colors.primary} />
            </Pressable>
          );
        })}
        <View style={styles.note}>
          <Ionicons name="lock-closed" size={13} color={theme.colors.textFaint} />
          <ThemedText variant="caption" color={theme.colors.textFaint} style={styles.noteText}>
            {d.onlyInApp}
            {usage.data ? ` · ${d.freeSpace.replace("{size}", formatSize(usage.data.free))}` : ""}
          </ThemedText>
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: theme.spacing.sm, paddingVertical: theme.spacing.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.md,
    minHeight: 56,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surfaceElevated,
  },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
  name: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: theme.spacing.sm },
  note: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: theme.spacing.xs },
  noteText: { flexShrink: 1 },
});
