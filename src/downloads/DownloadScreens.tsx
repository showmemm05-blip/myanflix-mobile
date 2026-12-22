import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Switch, View, useWindowDimensions } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import Animated, { useAnimatedRef, useScrollOffset } from "react-native-reanimated";
import { useQuery } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { downloadsApi } from "@/api/downloads.api";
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
import { ThemedText } from "@/components/ui/ThemedText";
import { useLanguage } from "@/localization/LanguageProvider";
import { useAuthStore } from "@/store/authStore";
import { useMovie } from "@/hooks/useMovies";
import { theme } from "@/theme";
import type { RootStackParamList } from "@/navigation/types";
import {
  deviceId,
  downloadId,
  library,
  live,
  pause,
  removeDownload,
  resume,
  setWifiOnly,
  sync,
  wake,
  type SavedMovie,
  noticeTitle,
} from "./downloads";
import { formatSize, qualityName } from "./format";
import { Offline } from "./native";
import { useDownloadOwner, useOfflineAccess } from "./useDownloadedSource";

type Props = NativeStackScreenProps<RootStackParamList, "OfflineLibrary">;

function Poster({ item, width }: { item: SavedMovie; width: number }) {
  const online = useAuthStore((s) => !!s.user?.id);
  const movie = useMovie(online && !item.posterUrl ? item.movieId : undefined).data;
  return <PosterThumb uri={item.posterUrl || movie?.posterUrl || movie?.coverUrl} width={width} />;
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <ThemedText
      variant="caption"
      weight="extrabold"
      color={theme.colors.textMuted}
      accessibilityRole="header"
      style={styles.sectionTitle}
    >
      {children}
    </ThemedText>
  );
}

/** The one being downloaded now, with its bar, speed and time left. */
function ActiveCard({ item, onRemove }: { item: SavedMovie; onRemove: () => void }) {
  const { t } = useLanguage();
  const d = t.downloads;
  const progress = live((s) => s.progress[downloadId(item)]);
  const percent = Math.min(100, Math.floor(progress?.percent ?? 0));
  const done = progress?.bytes ?? 0;
  const total = Math.max(item.bytes ?? 0, done);
  const rate = progress?.bytesPerSecond ?? 0;
  const minutes = rate > 0 && total > done ? Math.ceil((total - done) / rate / 60) : null;
  return (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <Poster item={item} width={72} />
        <View style={styles.grow}>
          <ThemedText variant="compactTitle" numberOfLines={2}>
            {item.seriesTitle ?? item.title}
          </ThemedText>
          <ThemedText variant="caption" color={theme.colors.textMuted} numberOfLines={1}>
            {item.seriesTitle ? `${item.episodeLabel} · ${item.title}` : qualityName(d, item.quality)}
          </ThemedText>
          {total > 0 && (
            <ThemedText variant="caption" tabular color={theme.colors.textMuted}>
              {d.progress.replace("{done}", formatSize(done)).replace("{total}", formatSize(total))}
            </ThemedText>
          )}
        </View>
      </View>
      <ProgressTrack progress={percent / 100} height={6} />
      <View style={styles.row}>
        <ThemedText variant="caption" tabular style={styles.grow}>
          {[
            `${percent}%`,
            rate > 0 ? `${(rate / 1024 ** 2).toFixed(1)} MB/s` : null,
            minutes !== null ? d.remaining.replace("{minutes}", String(minutes)) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </ThemedText>
        <IconButton icon="pause" variant="tonal" accessibilityLabel={d.pause} onPress={() => void pause(item)} />
        <IconButton icon="close" variant="ghost" accessibilityLabel={d.remove} onPress={onRemove} />
      </View>
    </View>
  );
}

/** Waiting, paused or unfinished. */
function PendingRow({
  item,
  waiting,
  onRemove,
}: {
  item: SavedMovie;
  waiting: boolean;
  onRemove: () => void;
}) {
  const { t } = useLanguage();
  const d = t.downloads;
  const percent = live((s) => Math.floor(s.progress[downloadId(item)]?.percent ?? 0));
  const online = useAuthStore((s) => !!s.user?.id);
  const failed = item.state === "failed";
  const paused = item.state === "paused";
  const reason = !failed
    ? null
    : item.error === "space"
      ? d.space
      : item.error === "limit"
        ? d.limit
        : item.error === "expired"
          ? d.expired
          : item.error === "unavailable"
            ? d.unavailable
            : d.failedHint;
  const status = failed
    ? reason
    : paused
      ? [d.paused, percent > 0 ? `${percent}%` : null].filter(Boolean).join(" · ")
      : waiting
        ? d.waitingWifi
        : [d.queued, item.bytes ? formatSize(item.bytes) : null].filter(Boolean).join(" · ");
  return (
    <View style={styles.listRow}>
      <Poster item={item} width={48} />
      <View style={styles.grow}>
        <ThemedText variant="body" weight="bold" numberOfLines={1}>
          {item.seriesTitle ? `${item.seriesTitle} · ${item.episodeLabel}` : item.title}
        </ThemedText>
        <ThemedText variant="caption" color={failed ? theme.colors.link : theme.colors.textMuted}>
          {status}
        </ThemedText>
      </View>
      {(paused || failed) && online && (
        <IconButton
          icon={failed ? "refresh" : "play"}
          variant="tonal"
          accessibilityLabel={failed ? t.common.retry : d.resume}
          onPress={() => void resume(item)}
        />
      )}
      <IconButton icon="close" variant="ghost" accessibilityLabel={d.remove} onPress={onRemove} />
    </View>
  );
}

function ReadyRow({
  item,
  note,
  noteColor = theme.colors.textMuted,
  onPlay,
  onRemove,
}: {
  item: SavedMovie;
  note: string;
  noteColor?: string;
  onPlay: () => void;
  onRemove: () => void;
}) {
  const { t } = useLanguage();
  const d = t.downloads;
  const size = live((s) => s.progress[downloadId(item)]?.bytes) ?? item.bytes ?? 0;
  const name = item.seriesTitle ? `${item.episodeLabel} · ${item.title}` : item.title;
  return (
    <Pressable
      onPress={onPlay}
      onLongPress={onRemove}
      accessibilityRole="button"
      accessibilityLabel={`${t.player.play} ${name}`}
      style={({ pressed }) => [styles.listRow, pressed && styles.pressed]}
    >
      <Poster item={item} width={64} />
      <View style={styles.grow}>
        <ThemedText variant="body" weight="bold" numberOfLines={2}>
          {name}
        </ThemedText>
        <ThemedText variant="caption" color={theme.colors.textMuted}>
          {[qualityName(d, item.quality), size > 0 ? formatSize(size) : null].filter(Boolean).join(" · ")}
        </ThemedText>
        <ThemedText variant="caption" color={noteColor}>
          {note}
        </ThemedText>
      </View>
      <Ionicons name="play-circle" size={36} color={theme.colors.text} />
      <IconButton icon="ellipsis-vertical" variant="ghost" accessibilityLabel={d.remove} onPress={onRemove} />
    </Pressable>
  );
}

/** Slots held by the account's other phones and browsers. */
function SlotsSheet({
  visible,
  owner,
  items,
  onClose,
}: {
  visible: boolean;
  owner: string | null | undefined;
  items: SavedMovie[];
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const d = t.downloads;
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const online = useAuthStore((s) => !!s.user?.id);
  const [freeing, setFreeing] = useState<{ movieId: string; deviceId: string; title: string } | null>(null);
  const slots = useQuery({
    queryKey: ["download-slots", owner, items.length],
    enabled: visible && online,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const [device, list] = await Promise.all([deviceId(), downloadsApi.slots({ signal })]);
      return { ...list, device };
    },
  });
  const others = slots.data?.items.filter(
    (slot) => slot.deviceId !== slots.data.device || !items.some((i) => i.movieId === slot.movieId),
  );
  return (
    <>
      <BottomSheet
        visible={visible && !freeing}
        title={d.settings}
        onClose={onClose}
        snapHeight={200 + Math.ceil((others?.length ?? 0) * 52 * fontScale) + insets.bottom}
        footer={<Button title={t.library.done} onPress={onClose} />}
      >
        <Animated.ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.slots}>
          {!online && <ThemedText variant="muted">{t.common.networkError}</ThemedText>}
          {slots.data && (
            <ThemedText variant="muted" color={theme.colors.textMuted}>
              {d.slots.replace("{used}", String(slots.data.items.length)).replace("{limit}", String(slots.data.limit))}
            </ThemedText>
          )}
          {others?.map((slot) => (
            <View key={slot.deviceId + slot.movieId} style={styles.row}>
              <View style={styles.grow}>
                <ThemedText variant="body" numberOfLines={1}>
                  {slot.movie.title}
                </ThemedText>
                <ThemedText variant="caption" color={theme.colors.textMuted}>
                  {d.otherDevice} · {new Date(slot.createdAt).toLocaleDateString()}
                </ThemedText>
              </View>
              <Button
                title={d.freeSlot}
                variant="secondary"
                onPress={() => setFreeing({ movieId: slot.movieId, deviceId: slot.deviceId, title: slot.movie.title })}
              />
            </View>
          ))}
        </Animated.ScrollView>
      </BottomSheet>
      <ConfirmDialog
        visible={freeing !== null}
        title={freeing?.title ?? d.freeSlot}
        message={d.freeSlotQuestion}
        cancelLabel={t.common.cancel}
        confirmLabel={d.freeSlot}
        onCancel={() => setFreeing(null)}
        onConfirm={() => {
          if (!freeing) return;
          const slot = freeing;
          setFreeing(null);
          void downloadsApi
            .release(slot.movieId, slot.deviceId)
            .then(() => slots.refetch())
            .catch(() => {});
        }}
      />
    </>
  );
}

export function OfflineLibrary({ navigation }: Props) {
  const { t } = useLanguage();
  const d = t.downloads;
  const insets = useSafeAreaInsets();
  const owner = useDownloadOwner();
  const online = useAuthStore((s) => !!s.user?.id);
  const stored = library((s) => s.items);
  const wifiOnly = live((s) => s.wifiOnly);
  const waiting = live((s) => s.waiting);
  const items = stored
    .filter((item) => item.userId === owner && item.state !== "removing")
    .sort((a, b) => a.addedAt - b.addedAt);
  const active = items.filter((item) => item.state === "downloading");
  const pending = items.filter((item) => ["queued", "paused", "failed"].includes(item.state));
  const ready = items.filter((item) => item.state === "ready");
  const access = useOfflineAccess(ready[0]);

  const [openSeries, setOpenSeries] = useState<string[]>([]);
  const [settings, setSettings] = useState(false);
  const [removing, setRemoving] = useState<SavedMovie | null>(null);

  const usage = useQuery({
    queryKey: ["download-usage", ready.length, items.length],
    queryFn: () => Offline!.usage(),
    enabled: !!Offline,
    refetchInterval: active.length ? 3000 : false,
  });
  // The phone's list is the truth; read it whenever this page opens.
  useEffect(() => {
    void sync();
    void wake();
  }, []);

  const glass = useGlassBar();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  useScrollOffset(scrollRef, glass.scrollY);

  const expired = !!access && access.until <= Date.now();
  const note = !access
    ? ""
    : access.clockChanged
      ? d.clockChanged
      : expired
        ? d.renew
        : d.watchBy.replace(
            "{date}",
            new Date(access.until).toLocaleDateString(undefined, { day: "numeric", month: "short" }),
          );
  const noteColor = expired ? theme.colors.premium : theme.colors.textFaint;
  const play = (item: SavedMovie) => {
    if (!expired) navigation.navigate("Player", { movieId: item.movieId, offlineOnly: true });
    else if (online && !access?.clockChanged) navigation.navigate("Profile", { screen: "Subscribe" });
  };
  const readyRow = (item: SavedMovie) => (
    <ReadyRow
      key={item.movieId}
      item={item}
      note={note}
      noteColor={noteColor}
      onPlay={() => play(item)}
      onRemove={() => setRemoving(item)}
    />
  );

  // Movies stay single rows; a series' episodes fold under one heading.
  const series = new Map<string, SavedMovie[]>();
  for (const item of ready) {
    if (item.seriesId) series.set(item.seriesId, [...(series.get(item.seriesId) ?? []), item]);
  }
  const used = usage.data?.used ?? 0;
  const free = usage.data?.free ?? 0;

  return (
    <View style={styles.page}>
      <GlassTarget targetRef={glass.blurTarget}>
        <Animated.ScrollView
          ref={scrollRef}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.content,
            { paddingTop: glass.barHeight, paddingBottom: insets.bottom + theme.spacing.xl },
          ]}
        >
          <PageHeading title={d.library} style={styles.heading} />

          {!!usage.data && (
            <View style={styles.storage}>
              <ProgressTrack progress={used > 0 ? Math.max(0.01, used / (used + free)) : 0} height={6} />
              <ThemedText variant="caption" color={theme.colors.textMuted}>
                {d.usedSpace.replace("{used}", formatSize(used)).replace("{free}", formatSize(free))}
              </ThemedText>
            </View>
          )}

          <View style={styles.wifi}>
            <Ionicons name="wifi" size={20} color={theme.colors.textMuted} />
            <ThemedText variant="body" style={styles.grow}>
              {d.wifi}
            </ThemedText>
            <Switch
              accessibilityLabel={d.wifi}
              value={wifiOnly}
              onValueChange={(value) => void setWifiOnly(value)}
              trackColor={{ true: theme.colors.primary, false: theme.colors.borderStrong }}
              thumbColor={theme.colors.onPrimary}
            />
          </View>

          {waiting && (active.length > 0 || pending.length > 0) && (
            <View style={styles.banner} accessibilityRole="alert">
              <ThemedText variant="body" weight="bold" style={styles.grow}>
                {d.waitingWifi}
              </ThemedText>
              <Button title={d.useMobile} variant="secondary" onPress={() => void setWifiOnly(false)} />
            </View>
          )}

          {active.length > 0 && (
            <>
              <SectionTitle>{d.downloading}</SectionTitle>
              {active.map((item) => (
                <ActiveCard key={item.movieId} item={item} onRemove={() => setRemoving(item)} />
              ))}
            </>
          )}

          {pending.length > 0 && (
            <>
              <SectionTitle>{d.nextUp}</SectionTitle>
              {pending.map((item) => (
                <PendingRow key={item.movieId} item={item} waiting={waiting} onRemove={() => setRemoving(item)} />
              ))}
            </>
          )}

          {ready.length > 0 && (
            <>
              <SectionTitle>{d.ready}</SectionTitle>
              {ready.filter((item) => !item.seriesId).map(readyRow)}
              {[...series.entries()].map(([seriesId, episodes]) => {
                const open = openSeries.includes(seriesId);
                return (
                  <View key={seriesId} style={styles.series}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: open }}
                      onPress={() =>
                        setOpenSeries((current) =>
                          open ? current.filter((id) => id !== seriesId) : [...current, seriesId],
                        )
                      }
                      style={({ pressed }) => [styles.listRow, pressed && styles.pressed]}
                    >
                      <Poster item={episodes[0]} width={64} />
                      <View style={styles.grow}>
                        <ThemedText variant="body" weight="bold" numberOfLines={2}>
                          {episodes[0].seriesTitle}
                        </ThemedText>
                        <ThemedText variant="caption" color={theme.colors.textMuted}>
                          {d.episodes.replace("{count}", String(episodes.length))} ·{" "}
                          {formatSize(episodes.reduce((sum, item) => sum + (item.bytes ?? 0), 0))}
                        </ThemedText>
                      </View>
                      <Ionicons
                        name={open ? "chevron-up" : "chevron-down"}
                        size={22}
                        color={theme.colors.textMuted}
                      />
                    </Pressable>
                    {open && episodes.map(readyRow)}
                  </View>
                );
              })}
              <View style={styles.footnote}>
                <Ionicons name="lock-closed" size={13} color={theme.colors.textFaint} />
                <ThemedText variant="caption" color={theme.colors.textFaint}>
                  {d.onlyInApp}
                </ThemedText>
              </View>
            </>
          )}

          {!items.length && (
            <StateBlock
              art={<HaloIcon icon="download-outline" />}
              title={d.noDownloadsYet}
              body={d.empty}
              style={styles.empty}
            />
          )}
        </Animated.ScrollView>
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

      <SlotsSheet visible={settings} owner={owner} items={items} onClose={() => setSettings(false)} />
      <ConfirmDialog
        visible={removing !== null}
        title={d.remove}
        message={removing ? noticeTitle(removing) : undefined}
        cancelLabel={t.common.cancel}
        confirmLabel={t.common.remove}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          setRemoving(null);
          void removeDownload(removing).catch(() => {});
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  content: { flexGrow: 1, paddingHorizontal: theme.layout.screenPadding, gap: theme.spacing.md },
  heading: { paddingHorizontal: 0 },
  storage: { gap: theme.spacing.xs },
  wifi: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
    minHeight: 52,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface,
  },
  banner: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing.sm,
    padding: theme.spacing.md,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.premiumSoft,
  },
  sectionTitle: { marginTop: theme.spacing.sm },
  card: {
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.colors.surface,
  },
  cardTop: { flexDirection: "row", gap: theme.spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: theme.spacing.sm },
  listRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: theme.layout.minTouch },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  series: { gap: theme.spacing.md },
  pressed: { opacity: 0.75 },
  footnote: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  empty: { marginTop: 48 },
  slots: { gap: theme.spacing.md, paddingVertical: theme.spacing.sm },
});
