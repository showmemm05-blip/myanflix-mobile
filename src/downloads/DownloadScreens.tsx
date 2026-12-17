import { useMemo, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Switch,
  View,
  useWindowDimensions,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useAnimatedRef, useScrollOffset } from "react-native-reanimated";
import { NetworkStateType, useNetworkState } from "expo-network";
import { useQuery } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TopBar } from "@/components/layout/TopBar";
import { GlassBarBackground, GlassTarget, useGlassBar } from "@/components/layout/GlassBar";
import { PageHeading } from "@/components/library/PageHeading";
import { HaloIcon, StateBlock } from "@/components/library/LibraryState";
import { PosterThumb } from "@/components/library/PosterThumb";
import { ProgressTrack } from "@/components/common/ProgressTrack";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { IconButton } from "@/components/ui/IconButton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { ThemedText } from "@/components/ui/ThemedText";
import { useLanguage } from "@/localization/LanguageProvider";
import { useAuthStore } from "@/store/authStore";
import { videosApi } from "@/api/videos.api";
import { apiClient } from "@/api/client";
import { useMovie } from "@/hooks/useMovies";
import { useSubscriptionStatus } from "@/hooks/useSubscription";
import { theme } from "@/theme";
import type { RootStackParamList } from "@/navigation/types";
import {
  deviceId,
  enqueue,
  library,
  pause,
  removeDownload,
  setWifiOnly,
  transfer,
  type SavedMovie,
} from "./downloads";

import { useDownloadOwner } from "./useDownloadedSource";

type LibraryProps = NativeStackScreenProps<
  RootStackParamList,
  "OfflineLibrary"
>;
type DownloadTab = "active" | "completed";
type DownloadSection = { key: DownloadTab; data: SavedMovie[] };

function RowSeparator() {
  return <View style={styles.rowGap} />;
}

function formatSize(bytes: number) {
  return bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : `${Math.round(bytes / 1024 ** 2)} MB`;
}

function DownloadProgress({
  item,
  waitingForWifi,
}: {
  item: SavedMovie;
  waitingForWifi: boolean;
}) {
  const { t } = useLanguage();
  const d = t.downloads;
  const active = transfer((s) =>
    s.id === item.movieId && item.state === "queued" ? s : null,
  );
  const preparation =
    active?.stage === "preparing" ? active.preparation : undefined;
  const percent =
    preparation?.phase === "reading"
      ? preparation.percent
      : active?.stage === "preparing"
        ? 0
        : (active?.percent ?? item.percent ?? 0);
  const status = preparation
    ? d[preparation.phase]
    : active
      ? d[active.stage]
      : item.state === "queued" && waitingForWifi
        ? d.waitingWifi
        : d[item.state];
  const total = item.bytes ?? 0;
  const received = Math.min(
    total,
    active?.bytesWritten ?? (total * percent) / 100,
  );
  const rate = active?.bytesPerSecond ?? 0;
  const time = Math.ceil((total - received) / rate / 60);
  return (
    <View style={styles.progress}>
      {active?.stage !== "preparing" && total > 0 && (
        <ThemedText variant="muted">
          {formatSize(received)} / {formatSize(total)} · {item.quality}
        </ThemedText>
      )}
      {rate > 0 && received < total && (
        <ThemedText variant="muted">
          {(rate / 1024 ** 2).toFixed(1)} MB/s ·{" "}
          {d.remaining.replace("{minutes}", String(time))}
        </ThemedText>
      )}
      <ProgressTrack
        progress={percent / 100}
        color={active ? theme.colors.primary : theme.colors.textMuted}
        trackColor={theme.colors.borderStrong}
        style={styles.progressTrack}
      />
      <ThemedText variant="muted">
        {(active?.stage !== "preparing" || preparation?.phase === "reading") &&
          `${percent}% · `}
        {status}
      </ThemedText>
    </View>
  );
}

function DownloadPoster({
  item,
  online,
}: {
  item: SavedMovie;
  online: boolean;
}) {
  const movie = useMovie(
    online && !item.posterUrl ? item.movieId : undefined,
  ).data;
  return <PosterThumb uri={item.posterUrl || movie?.posterUrl || movie?.coverUrl} width={80} />;
}

export function OfflineLibrary({ route, navigation }: LibraryProps) {
  const { t, language } = useLanguage();
  const d = t.downloads;
  const selection = route.params;
  const owner = useDownloadOwner();
  const onlineUser = useAuthStore((s) => s.user?.id);
  const subscription = useSubscriptionStatus({ enabled: !!onlineUser });
  const storedItems = library((s) => s.items);
  const items = useMemo(() => storedItems.filter((item) => item.userId === owner), [storedItems, owner]);
  const wifi = library((s) => s.wifiOnly);
  const [picked, setPicked] = useState("");
  const [tab, setTab] = useState<DownloadTab>("active");
  const [settings, setSettings] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<SavedMovie | null>(null);
  const network = useNetworkState();
  const waitingForWifi =
    wifi &&
    network.type !== undefined &&
    network.type !== NetworkStateType.WIFI;
  const selectedMovie = useMovie(
    onlineUser ? selection?.movieId : undefined,
  ).data;
  const active = useMemo(() => items.filter((item) => item.state !== "ready"), [items]);
  const completed = useMemo(() => items.filter((item) => item.state === "ready"), [items]);
  const sections: DownloadSection[] = [];
  if (tab === "active" && active.length) sections.push({ key: "active", data: active });
  if (completed.length) sections.push({ key: "completed", data: completed });
  const options = useQuery({
    queryKey: ["download-options", selection?.movieId, owner],
    enabled: !!onlineUser && !!selection && !!subscription.data?.isActive,
    queryFn: ({ signal }) =>
      videosApi.getStreamInfo(selection!.movieId, { signal }),
    staleTime: 60_000,
  });
  const usage = useQuery({
    queryKey: [
      "download-count",
      owner,
      items.filter((item) => item.reserved ?? !!item.version).length,
    ],
    enabled: !!onlineUser && !!owner,
    queryFn: async ({ signal }) => {
      const [local, slots] = await Promise.all([
        deviceId(),
        apiClient.get<{ items: {movieId:string;deviceId:string;movie:{title:string};createdAt:string}[]; limit: number }>("/downloads/me", { signal }),
      ]);
      return { ...slots, local };
    },
    staleTime: 0,
  });
  const qualities = (options.data?.qualities ?? [])
    .map((q) => q.label)
    .filter((q) => ["1080p", "720p", "480p", "360p"].includes(q));
  const quality = qualities.includes(picked)
    ? picked
    : ["720p", "480p", "360p", "1080p"].find((q) => qualities.includes(q));
  const existing = items.some((i) => i.movieId === selection?.movieId);
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const glass = useGlassBar();
  const listRef = useAnimatedRef<SectionList<SavedMovie, DownloadSection>>();
  useScrollOffset(listRef, glass.scrollY);
  return (
    <View style={styles.page}>
      <GlassTarget targetRef={glass.blurTarget}>
        <SectionList<SavedMovie, DownloadSection>
          ref={listRef}
          sections={sections}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={16}
          stickySectionHeadersEnabled={false}
          keyExtractor={(i) => i.movieId}
          ItemSeparatorComponent={RowSeparator}
          renderSectionHeader={({ section }) =>
            section.key === "completed" && tab === "active" ? (
              <View style={styles.sectionHeading}>
                <ThemedText variant="caption" weight="extrabold" color={theme.colors.textMuted} accessibilityRole="header">
                  {d.completed}
                </ThemedText>
                <View style={styles.sectionRule} />
              </View>
            ) : null
          }
          contentContainerStyle={[
            styles.list,
            { paddingTop: glass.barHeight, paddingBottom: insets.bottom + theme.spacing.xl },
          ]}
          ListHeaderComponent={
            <View style={styles.group}>
              <PageHeading title={d.library} style={styles.heading} />
              <SegmentedControl
                wrap
                value={tab}
                onChange={(value) => setTab(value === "completed" ? "completed" : "active")}
                options={[
                  { value: "active", label: `${d.downloading} (${active.length})` },
                  { value: "completed", label: `${d.downloaded} (${completed.length})` },
                ]}
              />
              {selection && !existing && (
                <View style={styles.card}>
                  <ThemedText variant="section">{selection.title}</ThemedText>
                  {subscription.data?.isActive && (
                    <>
                      <View style={styles.choices}>
                        {qualities.map((q) => (
                          <Button
                            key={q}
                            title={q}
                            variant={q === quality ? "solid" : "secondary"}
                            onPress={() => setPicked(q)}
                          />
                        ))}
                      </View>
                      {quality && selection.duration > 0 && (
                        <ThemedText variant="muted">
                          {d.estimate}{" "}
                          {formatSize(
                            (selection.duration *
                              60 *
                              ({
                                "1080p": 5000,
                                "720p": 2800,
                                "480p": 1200,
                                "360p": 800,
                              }[quality] ?? 1200) *
                              1000) /
                              8,
                          )}
                        </ThemedText>
                      )}
                      {options.isError ? (
                        <Button
                          title={t.common.retry}
                          onPress={() => void options.refetch()}
                        />
                      ) : (
                        <Button
                          title={
                            options.isLoading
                              ? t.common.loading
                              : quality
                                ? d.download
                                : d.unavailable
                          }
                          disabled={!quality || !owner}
                          onPress={() => {
                            if (owner && quality)
                              void enqueue({
                                ...selection,
                                posterUrl:
                                  selectedMovie?.posterUrl ??
                                  selectedMovie?.coverUrl,
                                userId: owner,
                                quality,
                                state: "queued",
                              });
                            setTab("active");
                          }}
                        />
                      )}
                    </>
                  )}
                  {subscription.isError && (
                    <Button
                      title={t.common.retry}
                      onPress={() => void subscription.refetch()}
                    />
                  )}
                </View>
              )}
              {onlineUser && subscription.data && !subscription.data.isActive && (
                <Button
                  title={d.upgrade}
                  variant="premium"
                  onPress={() =>
                    navigation.navigate("Profile", { screen: "Subscribe" })
                  }
                />
              )}
            </View>
          }
          ListEmptyComponent={
            selection ? undefined : (
              <StateBlock
                art={<HaloIcon icon="download-outline" />}
                title={d.noDownloadsYet}
                body={d.empty}
                style={styles.stateBlock}
              />
            )
          }
          renderItem={({ item }) => {
            const ready = item.state === "ready";
            const play = () =>
              navigation.navigate("Player", {
                movieId: item.movieId,
                offlineOnly: true,
              });
            const remove = () => setPendingRemoval(item);
            return (
              <View style={styles.downloadRow}>
                <DownloadPoster item={item} online={!!onlineUser} />
                <View style={styles.details}>
                  <View style={styles.row}>
                    <ThemedText
                      variant="body"
                      weight="extrabold"
                      style={styles.title}
                    >
                      {item.title}
                    </ThemedText>
                    {ready && (
                      <IconButton
                        icon="ellipsis-horizontal"
                        variant="ghost"
                        accessibilityLabel={d.remove}
                        onPress={remove}
                      />
                    )}
                  </View>
                  {ready ? (
                    <>
                      <ThemedText variant="caption" color={theme.colors.textMuted}>
                        {item.bytes ? formatSize(item.bytes) + " · " : ""}
                        {item.quality}
                      </ThemedText>
                      <Pressable
                        onPress={play}
                        onLongPress={remove}
                        accessibilityRole="button"
                        accessibilityLabel={`${t.player.play} ${item.title}, ${d.ready}`}
                        accessibilityActions={[{ name: "remove", label: d.remove }]}
                        onAccessibilityAction={(event) => {
                          if (event.nativeEvent.actionName === "remove") remove();
                        }}
                        style={({ pressed }) => [styles.play, pressed && styles.playPressed]}
                      >
                        <Ionicons
                          name="play-circle-outline"
                          size={20}
                          color={theme.colors.text}
                        />
                        <ThemedText weight="bold">{t.player.play}</ThemedText>
                      </Pressable>
                    </>
                  ) : (
                    <>
                      <DownloadProgress item={item} waitingForWifi={waitingForWifi} />
                      {item.state !== "removing" && (
                        <View style={styles.actions}>
                          {item.state === "queued" ? (
                            <IconButton
                              icon="pause"
                              variant="tonal"
                              accessibilityLabel={d.pause}
                              onPress={() => pause(item)}
                            />
                          ) : !!onlineUser ? (
                            <IconButton
                              icon="play"
                              variant="tonal"
                              accessibilityLabel={d.resume}
                              onPress={() => void enqueue(item)}
                            />
                          ) : null}
                          <IconButton
                            icon="close"
                            variant="ghost"
                            accessibilityLabel={d.remove}
                            onPress={remove}
                          />
                        </View>
                      )}
                    </>
                  )}
                  {item.state === "failed" && (
                    <ThemedText variant="muted">
                      {item.error === "space"
                        ? d.space
                        : item.error === "limit"
                          ? d.limit
                          : item.error === "expired"
                            ? d.expired
                            : item.error === "preparation"
                              ? d.preparationFailed
                              : item.error === "background"
                                ? d.backgroundFailed
                                : d.failedHint}
                    </ThemedText>
                  )}
                </View>
              </View>
            );
          }}
        />
      </GlassTarget>

      <GlassBarBackground scrollY={glass.scrollY} height={glass.barHeight} blurTarget={glass.blurTarget} />
      <TopBar
        floating
        touchThrough
        onLayout={glass.onBarLayout}
        onBack={() => navigation.goBack()}
        backAccessibilityLabel={t.common.back}
        rightIcon="options-outline"
        onRightPress={() => setSettings(true)}
        rightAccessibilityLabel={d.settings}
      />

      <BottomSheet
        visible={settings}
        title={d.settings}
        onClose={() => setSettings(false)}
        snapHeight={192 + Math.ceil(38 * fontScale) + Math.max(insets.bottom, theme.spacing.md)}
        footer={<Button title={t.library.done} onPress={() => setSettings(false)} />}
      >
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.settings}>
          <View style={styles.row}>
            <ThemedText variant="body" style={styles.title}>{d.wifi}</ThemedText>
            <Switch accessibilityLabel={d.wifi} value={wifi} onValueChange={setWifiOnly} />
          </View>
          {usage.data && (
            <ThemedText variant="muted" color={theme.colors.textMuted}>
              {d.slots
                .replace("{used}", String(usage.data.items.length))
                .replace("{limit}", String(usage.data.limit))}
            </ThemedText>
          )}
          {usage.data?.items.filter((slot) => slot.deviceId !== usage.data?.local || !items.some((i) => i.movieId === slot.movieId)).map((slot) => {
            const label = language === "mm" ? "နေရာလွှတ်ရန်" : "Free slot";
            return <Pressable key={slot.deviceId+slot.movieId} accessibilityRole="button" style={styles.row}
              onPress={() => Alert.alert(slot.movie.title,
                language === "mm" ? "နေရာလွှတ်မလား။ အခြားစက်ထဲကဖိုင်ကို မဖျက်ပါ။" : "Free this slot? Files on another device will stay there.",
                [{ text:t.common.cancel, style:"cancel" },{ text:label, onPress:async () => {
                  try {
                    await apiClient.delete("/downloads/"+slot.movieId+"/"+slot.deviceId);
                    await usage.refetch();
                  } catch { Alert.alert(d.limit); }
                }}])}>
              <ThemedText variant="body" numberOfLines={1} style={styles.title}>{slot.movie.title} · {new Date(slot.createdAt).toLocaleDateString()}</ThemedText>
              <ThemedText variant="muted" color={theme.colors.textMuted}>{label}</ThemedText>
            </Pressable>;
          })}
        </ScrollView>
      </BottomSheet>
      <ConfirmDialog
        visible={pendingRemoval !== null}
        title={d.remove}
        message={pendingRemoval?.title}
        cancelLabel={t.common.cancel}
        confirmLabel={t.common.remove}
        onCancel={() => setPendingRemoval(null)}
        onConfirm={() => {
          if (!pendingRemoval) return;
          setPendingRemoval(null);
          void removeDownload(pendingRemoval).catch(() => {});
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  heading: { paddingHorizontal: 0 },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
    marginTop: theme.spacing.lg,
    marginBottom: theme.spacing.sm,
  },
  sectionRule: { flex: 1, height: 1, backgroundColor: theme.colors.border },
  progress: { gap: theme.spacing.xs },
  progressTrack: { marginTop: theme.spacing.xs },
  list: { flexGrow: 1, paddingHorizontal: theme.layout.screenPadding },
  group: { gap: theme.spacing.md, paddingBottom: theme.spacing.md },
  settings: { gap: theme.spacing.sm, paddingVertical: theme.spacing.sm },
  card: {
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.surface,
  },
  downloadRow: { flexDirection: "row", gap: 14, minHeight: 120 },
  rowGap: { height: theme.spacing.md },
  details: { flex: 1, minWidth: 0, gap: theme.spacing.xs, paddingTop: theme.spacing.xs },
  title: { flex: 1, minWidth: 0 },
  actions: { flexDirection: "row", gap: theme.spacing.sm, marginTop: theme.spacing.xs },
  play: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
    minHeight: theme.layout.minTouch,
  },
  playPressed: { opacity: 0.75 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 5,
  },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm },
  stateBlock: { marginTop: 72 },
});
