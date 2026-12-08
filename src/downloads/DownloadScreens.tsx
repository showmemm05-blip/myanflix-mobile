import { useEffect, useState } from "react";
import {
  Alert,
  AppState,
  FlatList,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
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
import { useSubscriptionStatus } from "@/hooks/useSubscription";
import { theme } from "@/theme";
import type { RootStackParamList } from "@/navigation/types";
import {
  enqueue,
  library,
  movieFile,
  offlineExpiry,
  pause,
  removeDownload,
  runQueue,
  savedOwner,
  transfer,
  type SavedMovie,
} from "./downloads";

type LibraryProps = NativeStackScreenProps<
  RootStackParamList,
  "OfflineLibrary"
>;
const mb = (bytes: number) => Math.ceil(bytes / 1048576) + " MB";
function useOwner() {
  const user = useAuthStore((s) => s.user?.id);
  const unreachable = useAuthStore((s) => s.sessionUnreachable);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!user && unreachable)
      void savedOwner()
        .then((id) => {
          if (alive) setSaved(id);
        })
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user, unreachable]);
  return user ?? (unreachable ? saved : null);
}

export function OfflineLibrary({ route, navigation }: LibraryProps) {
  const { t } = useLanguage();
  const d = t.downloads;
  const selection = route.params;
  const owner = useOwner();
  const onlineUser = useAuthStore((s) => s.user?.id);
  const subscription = useSubscriptionStatus({ enabled: !!onlineUser });
  const items = library((s) => s.items).filter(
    (item) => item.userId === owner && item.state !== "removing",
  );
  const wifi = library((s) => s.wifiOnly);
  const live = transfer();
  const [picked, setPicked] = useState("");
  const options = useQuery({
    queryKey: ["download-options", selection?.movieId, owner],
    enabled: !!onlineUser && !!selection && !!subscription.data?.isActive,
    queryFn: ({ signal }) =>
      videosApi.getStreamInfo(selection!.movieId, { signal }),
    staleTime: 60_000,
  });
  const usage = useQuery({
    queryKey: ["download-count", owner, items.length],
    enabled: !!onlineUser && !!owner,
    queryFn: ({ signal }) =>
      apiClient.get<{ items: unknown[]; limit: number }>("/downloads/me", {
        signal,
      }),
    staleTime: 5000,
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
      <TopBar title={d.library} onBack={() => navigation.goBack()} />
      <FlatList
        data={items}
        keyExtractor={(i) => i.movieId}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + 24 },
        ]}
        ListHeaderComponent={
          <View style={styles.group}>
            {usage.data && (
              <ThemedText variant="muted">
                {d.slots
                  .replace("{used}", String(usage.data.items.length))
                  .replace("{limit}", String(usage.data.limit))}
              </ThemedText>
            )}
            <View style={styles.row}>
              <ThemedText variant="body">{d.wifi}</ThemedText>
              <Switch
                accessibilityLabel={d.wifi}
                value={wifi}
                onValueChange={(value) => {
                  library.setState({ wifiOnly: value });
                  void runQueue();
                }}
              />
            </View>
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
                        {mb(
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
                            enqueue({
                              ...selection,
                              userId: owner,
                              quality,
                              state: "queued",
                            });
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
          selection ? undefined : <ThemedText variant="muted">{d.empty}</ThemedText>
        }
        renderItem={({ item }) => {
          const busy = live.id === item.movieId && item.state === "queued";
          return (
            <View style={styles.card}>
              <ThemedText variant="section">{item.title}</ThemedText>
              <ThemedText variant="muted">
                {item.quality} · {item.bytes ? mb(item.bytes) + " · " : ""}
                {busy
                  ? live.percent
                    ? live.percent + "%"
                    : d.preparing
                  : d[item.state]}
              </ThemedText>
              {item.state === "failed" && (
                <ThemedText variant="muted">
                  {item.error === "space"
                    ? d.space
                    : item.error === "limit"
                      ? d.limit
                      : item.error === "expired"
                        ? d.expired
                        : d.failedHint}
                </ThemedText>
              )}
              <View style={styles.choices}>
                {item.state === "ready" ? (
                  <Button
                    title={t.player.play}
                    onPress={() =>
                      navigation.navigate("OfflineMovie", {
                        movieId: item.movieId,
                      })
                    }
                  />
                ) : item.state === "queued" ? (
                  <Button title={d.pause} onPress={() => pause(item)} />
                ) : (
                  <Button
                    title={t.common.retry}
                    disabled={!onlineUser}
                    onPress={() => enqueue(item)}
                  />
                )}
                <Button
                  title={d.remove}
                  variant="ghost"
                  onPress={() =>
                    Alert.alert(d.remove, item.title, [
                      { text: t.common.cancel, style: "cancel" },
                      {
                        text: d.remove,
                        style: "destructive",
                        onPress: () => {
                          void removeDownload(item).catch(() => {});
                        },
                      },
                    ])
                  }
                />
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}

export function OfflineMovie({
  route,
  navigation,
}: NativeStackScreenProps<RootStackParamList, "OfflineMovie">) {
  const owner = useOwner();
  const { t } = useLanguage();
  const item = library((s) =>
    s.items.find(
      (i) =>
        i.userId === owner &&
        i.movieId === route.params.movieId &&
        i.state === "ready",
    ),
  );
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    async function verify() {
      if (!owner || !item) return;
      const remaining = (await offlineExpiry(owner)) - Date.now();
      if (!alive) return;
      setAllowed(remaining > 0 && movieFile(item).exists);
      clearTimeout(timer);
      if (remaining > 0)
        timer = setTimeout(
          () => {
            void verify().catch(() => setAllowed(false));
          },
          Math.min(remaining, 86400000),
        );
    }
    const check = () => {
      void verify().catch(() => {
        if (alive) setAllowed(false);
      });
    };
    setAllowed(false);
    check();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") check();
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      sub.remove();
    };
  }, [owner, item]);
  return (
    <View style={styles.page}>
      <TopBar
        title={item?.title ?? t.downloads.library}
        onBack={() => navigation.goBack()}
      />
      {allowed && item ? (
        <LocalPlayer
          key={item.userId + item.movieId}
          uri={movieFile(item).uri}
        />
      ) : (
        <ThemedText variant="body" style={styles.list}>
          {t.downloads.expired}
        </ThemedText>
      )}
    </View>
  );
}
function LocalPlayer({ uri }: { uri: string }) {
  const player = useVideoPlayer({ uri, contentType: "progressive" }, (p) =>
    p.play(),
  );
  return <VideoView style={styles.video} player={player} nativeControls />;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  video: { flex: 1 },
  list: { padding: theme.layout.screenPadding, gap: 12 },
  group: { gap: 12, marginBottom: 12 },
  card: {
    padding: 16,
    gap: 10,
    borderRadius: 16,
    backgroundColor: theme.colors.surface,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
