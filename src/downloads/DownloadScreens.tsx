import { useState } from "react";
import {
  Alert,
  Pressable,
  SectionList,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { NetworkStateType, useNetworkState } from "expo-network";
import { useQuery } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TopBar } from "@/components/layout/TopBar";
import { Button } from "@/components/ui/Button";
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
function formatSize(bytes: number) {
  return bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : `${Math.round(bytes / 1024 ** 2)} MB`;
}

function IconAction({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.iconAction}
    >
      <Ionicons name={icon} size={19} color={theme.colors.text} />
    </Pressable>
  );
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
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel={item.title}
        accessibilityValue={{ min: 0, now: percent, max: 100 }}
      >
        <View
          style={[
            styles.fill,
            !active && styles.inactiveFill,
            { width: `${percent}%` },
          ]}
        />
      </View>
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
  const poster = item.posterUrl || movie?.posterUrl || movie?.coverUrl;
  return (
    <View style={styles.poster}>
      <Ionicons name="film-outline" size={25} color={theme.colors.textMuted} />
      {poster && (
        <Image
          source={poster}
          cachePolicy="memory-disk"
          contentFit="cover"
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}

export function OfflineLibrary({ route, navigation }: LibraryProps) {
  const { t } = useLanguage();
  const d = t.downloads;
  const selection = route.params;
  const owner = useDownloadOwner();
  const onlineUser = useAuthStore((s) => s.user?.id);
  const subscription = useSubscriptionStatus({ enabled: !!onlineUser });
  const items = library((s) => s.items).filter((item) => item.userId === owner);
  const wifi = library((s) => s.wifiOnly);
  const [picked, setPicked] = useState("");
  const [tab, setTab] = useState<"active" | "completed">("active");
  const [settings, setSettings] = useState(false);
  const network = useNetworkState();
  const waitingForWifi =
    wifi &&
    network.type !== undefined &&
    network.type !== NetworkStateType.WIFI;
  const selectedMovie = useMovie(
    onlineUser ? selection?.movieId : undefined,
  ).data;
  const active = items.filter((item) => item.state !== "ready");
  const completed = items.filter((item) => item.state === "ready");
  const sections = [
    ...(tab === "active" && active.length
      ? [{ key: "active", data: active }]
      : []),
    ...(completed.length ? [{ key: "completed", data: completed }] : []),
  ];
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
    queryFn: ({ signal }) =>
      apiClient.get<{ items: unknown[]; limit: number }>("/downloads/me", {
        signal,
      }),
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
  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <TopBar
          title={d.library}
          onBack={() => navigation.goBack()}
          rightIcon="options-outline"
          onRightPress={() => setSettings((value) => !value)}
          rightAccessibilityLabel={d.settings}
        />
        <View style={styles.tabs} accessibilityRole="tablist">
          {(
            [
              ["active", d.downloading, active.length],
              ["completed", d.downloaded, completed.length],
            ] as const
          ).map(([key, label, count]) => (
            <Pressable
              key={key}
              style={[styles.tab, tab === key && styles.selectedTab]}
              onPress={() => setTab(key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === key }}
            >
              <ThemedText weight={tab === key ? "bold" : "medium"}>
                {label} ({count})
              </ThemedText>
            </Pressable>
          ))}
        </View>
        {settings && (
          <View style={styles.settings}>
            <View style={styles.row}>
              <ThemedText variant="body">{d.wifi}</ThemedText>
              <Switch
                accessibilityLabel={d.wifi}
                value={wifi}
                onValueChange={setWifiOnly}
              />
            </View>
            {usage.data && (
              <ThemedText variant="muted">
                {d.slots
                  .replace("{used}", String(usage.data.items.length))
                  .replace("{limit}", String(usage.data.limit))}
              </ThemedText>
            )}
          </View>
        )}
      </View>
      <SectionList
        sections={sections}
        stickySectionHeadersEnabled={false}
        keyExtractor={(i) => i.movieId}
        renderSectionHeader={({ section }) =>
          section.key === "completed" && tab === "active" ? (
            <ThemedText variant="section" style={styles.sectionHeading}>
              {d.completed}
            </ThemedText>
          ) : null
        }
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + 24 },
        ]}
        ListHeaderComponent={
          <View style={styles.group}>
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
            <ThemedText variant="muted">{d.empty}</ThemedText>
          )
        }
        renderItem={({ item }) => {
          const ready = item.state === "ready";
          const play = () =>
            navigation.navigate("Player", {
              movieId: item.movieId,
              offlineOnly: true,
            });
          const remove = () =>
            Alert.alert(d.remove, item.title, [
              { text: t.common.cancel, style: "cancel" },
              {
                text: d.remove,
                style: "destructive",
                onPress: () => void removeDownload(item).catch(() => {}),
              },
            ]);
          return (
            <View style={[styles.card, styles.downloadRow]}>
              <DownloadPoster item={item} online={!!onlineUser} />
              <View style={styles.details}>
                <View style={styles.row}>
                  <ThemedText
                    weight="bold"
                    numberOfLines={2}
                    style={styles.title}
                  >
                    {item.title}
                  </ThemedText>
                  {!ready && item.state !== "removing" && (
                    <View style={styles.actions}>
                      {item.state === "queued" ? (
                        <IconAction
                          icon="pause"
                          label={d.pause}
                          onPress={() => pause(item)}
                        />
                      ) : (
                        !!onlineUser && (
                          <IconAction
                            icon="play"
                            label={d.resume}
                            onPress={() => void enqueue(item)}
                          />
                        )
                      )}
                      <IconAction
                        icon="close"
                        label={d.remove}
                        onPress={remove}
                      />
                    </View>
                  )}
                </View>
                {ready ? (
                  <>
                    <ThemedText variant="muted">
                      {item.bytes ? formatSize(item.bytes) + " · " : ""}
                      {item.quality}
                    </ThemedText>
                    <Pressable
                      onPress={play}
                      accessibilityRole="button"
                      style={styles.play}
                    >
                      <Ionicons
                        name="play"
                        size={14}
                        color={theme.colors.text}
                      />
                      <ThemedText weight="bold">{t.player.play}</ThemedText>
                    </Pressable>
                  </>
                ) : (
                  <DownloadProgress
                    item={item}
                    waitingForWifi={waitingForWifi}
                  />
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
              {ready && (
                <Pressable
                  onPress={play}
                  onLongPress={remove}
                  accessibilityRole="button"
                  accessibilityLabel={d.ready}
                  accessibilityActions={[{ name: "remove", label: d.remove }]}
                  onAccessibilityAction={(event) => {
                    if (event.nativeEvent.actionName === "remove") remove();
                  }}
                >
                  <Ionicons name="checkmark-circle" size={28} color={green} />
                </Pressable>
              )}
              {ready && (
                <IconAction
                  icon="ellipsis-horizontal"
                  label={d.remove}
                  onPress={remove}
                />
              )}
            </View>
          );
        }}
      />
    </View>
  );
}

const green = "#24B98B";
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  header: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.borderStrong,
  },
  tabs: {
    flexDirection: "row",
    marginHorizontal: 16,
  },
  tab: {
    flex: 1,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  selectedTab: { borderBottomColor: theme.colors.text },
  sectionHeading: { marginTop: 12, marginBottom: 9 },
  progress: { gap: 5 },
  track: {
    height: 5,
    borderRadius: 3,
    overflow: "hidden",
    backgroundColor: "#2B2F3B",
    marginTop: 4,
  },
  fill: { height: "100%", backgroundColor: green, borderRadius: 3 },
  inactiveFill: { backgroundColor: theme.colors.textMuted },
  list: { padding: 16 },
  group: { gap: 12 },
  settings: {
    backgroundColor: "#171A25",
    borderRadius: 12,
    padding: 12,
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 12,
  },
  card: {
    padding: 12,
    gap: 10,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#282D3B",
    backgroundColor: "#171A25",
    marginBottom: 10,
  },
  downloadRow: { flexDirection: "row", alignItems: "center" },
  poster: {
    width: 60,
    height: 87,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#252838",
    overflow: "hidden",
  },
  details: { flex: 1, gap: 5 },
  title: { flex: 1 },
  actions: { flexDirection: "row", gap: 5 },
  iconAction: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 19,
    backgroundColor: "#2B2F3B",
  },
  play: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 32,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 5,
  },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
