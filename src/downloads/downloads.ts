import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Directory, Paths } from "expo-file-system";
import { PermissionsAndroid, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { randomUUID } from "expo-crypto";
import { downloadsApi } from "@/api/downloads.api";
import { subscriptionsService } from "@/services/subscriptions.service";
import { useAuthStore } from "@/store/authStore";
import { tokenStore } from "@/services/token-store";
import { ApiError } from "@/utils/errors";
import { rememberExpiry } from "./access";
import { Offline, type NativeDownloadState } from "./native";

export type DownloadError = "limit" | "expired" | "space" | "unavailable" | "transfer";

export interface SavedSubtitle {
  language: string;
  label: string;
  format: "SRT" | "VTT" | "ASS";
  isDefault: boolean;
}

/** What the customer asked to keep. */
export interface NewDownload {
  userId: string;
  movieId: string;
  title: string;
  posterUrl?: string | null;
  seriesId?: string;
  seriesTitle?: string;
  episodeLabel?: string;
  quality: string;
  bytes?: number;
}

export interface SavedMovie extends NewDownload {
  state: NativeDownloadState;
  error?: DownloadError;
  version?: string;
  /** The server holds one of the account's download slots for it. */
  reserved?: boolean;
  /** When the current download link was issued. */
  grantedAt?: number;
  subtitles?: SavedSubtitle[];
  addedAt: number;
}

export const library = create<{ items: SavedMovie[] }>()(
  persist((): { items: SavedMovie[] } => ({ items: [] }), {
    name: "myanflix-offline-v2",
    storage: createJSONStorage(() => AsyncStorage),
  }),
);

/** Changes too often to be worth writing to disk. */
export const live = create<{
  wifiOnly: boolean;
  waiting: boolean;
  progress: Record<string, { percent: number; bytes: number; bytesPerSecond: number }>;
}>(() => ({ wifiOnly: true, waiting: false, progress: {} }));

/** One saved copy per title and quality, shared by the accounts on this phone. */
export const downloadId = (item: { movieId: string; quality: string }) =>
  `${item.movieId}.${item.quality}`;

const STALE_LINK_MS = 60 * 60_000;
/** A download just handed over may not be listed by the phone yet. */
const HANDOVER_GRACE_MS = 15_000;
const SPARE_BYTES = 200 * 1024 * 1024;

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
let installation: Promise<string> | undefined;
export function deviceId() {
  return (installation ??= (async () => {
    const stored = await SecureStore.getItemAsync("offline_device");
    if (stored) return stored;
    const id = randomUUID();
    await SecureStore.setItemAsync("offline_device", id);
    return id;
  })().catch((e) => {
    installation = undefined;
    throw e;
  }));
}

export async function savedOwner() {
  const token = await tokenStore.getAccessToken();
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof payload.sub === "string" && uuid.test(payload.sub) ? (payload.sub as string) : null;
  } catch {
    return null;
  }
}

const currentUser = () => useAuthStore.getState().user?.id;

const same = (a: { userId: string; movieId: string }, b: { userId: string; movieId: string }) =>
  a.userId === b.userId && a.movieId === b.movieId;

const find = (item: { userId: string; movieId: string }) =>
  library.getState().items.find((x) => same(x, item));

/** Keeps the object identity when nothing changed, so screens do not redraw. */
function patch(item: SavedMovie, values: Partial<SavedMovie>) {
  const entry = find(item);
  if (!entry) return;
  if (Object.entries(values).every(([name, value]) => entry[name as keyof SavedMovie] === value)) return;
  library.setState((s) => ({
    items: s.items.map((x) => (same(x, item) ? { ...x, ...values } : x)),
  }));
}

const drop = (item: SavedMovie) =>
  library.setState((s) => ({ items: s.items.filter((x) => !same(x, item)) }));

function hydrated() {
  if (library.persist.hasHydrated()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = library.persist.onFinishHydration(() => {
      done();
      resolve();
    });
  });
}

export const noticeTitle = (item: NewDownload) =>
  item.seriesTitle ? [item.seriesTitle, item.episodeLabel].filter(Boolean).join(" · ") : item.title;

/** Deletes the saved files, unless another account on this phone also has them. */
async function discard(item: SavedMovie) {
  const id = downloadId(item);
  const shared = library
    .getState()
    .items.some((x) => x.userId !== item.userId && x.state !== "removing" && downloadId(x) === id);
  if (!shared) await Offline?.remove(id);
}

// ---- Handing downloads to the phone ----

let queue: Promise<unknown> = Promise.resolve();
const inFlight = new Set<string>();

/** One at a time, so a whole season keeps its episode order. */
function handOver(item: SavedMovie) {
  const entryKey = `${item.userId}/${item.movieId}`;
  if (inFlight.has(entryKey)) return queue;
  inFlight.add(entryKey);
  return (queue = queue
    .then(() => request(item))
    .catch(() => {})
    .finally(() => inFlight.delete(entryKey)));
}

async function request(item: SavedMovie) {
  const wanted = () => {
    const entry = find(item);
    return !!entry && entry.state !== "removing" && entry.state !== "paused" && currentUser() === item.userId;
  };
  if (!Offline || !wanted()) return;
  try {
    if (item.bytes) {
      const { free } = await Offline.usage();
      if (free < item.bytes + SPARE_BYTES) return patch(item, { state: "failed", error: "space" });
    }
    const grant = await downloadsApi.grant(item.movieId, await deviceId(), item.quality);
    patch(item, { reserved: true });
    if (!wanted()) return;
    await rememberExpiry(item.userId, grant.expiresAt);
    const id = downloadId(item);
    // The title's video was replaced: the old pieces do not belong to it.
    const previous = find(item)?.version;
    if (previous && previous !== grant.version) await Offline.remove(id);

    const subtitles: SavedSubtitle[] = [];
    for (const { url, ...track } of grant.subtitles) {
      try {
        const response = await fetch(url);
        if (!response.ok) continue;
        await Offline.saveSubtitle(id, track.language, await response.text());
        subtitles.push(track);
      } catch {
        // A missing subtitle must not cost the customer the film.
      }
    }
    if (!wanted()) return;
    await Offline.start(id, grant.url, noticeTitle(item), item.bytes ?? 0);
    patch(item, {
      state: "queued",
      error: undefined,
      version: grant.version,
      grantedAt: Date.now(),
      subtitles,
    });
  } catch (error) {
    const status = error instanceof ApiError ? error.status : null;
    if (status === 409 && /limit/i.test((error as Error).message))
      patch(item, { state: "failed", error: "limit" });
    else if (status === 403) patch(item, { state: "failed", error: "expired" });
    else if (status === 404) patch(item, { state: "failed", error: "unavailable" });
    // No answer at all: stays queued and is tried again when the network returns.
    else if (status !== 0 && status !== 409) patch(item, { state: "failed", error: "transfer" });
  }
}

// ---- What the screens call ----

let notificationPermission: Promise<unknown> | undefined;

export async function enqueue(downloads: NewDownload[]) {
  if (!Offline) return;
  if (Platform.OS === "android" && Platform.Version >= 33) {
    notificationPermission ??= PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    ).catch(() => {
      notificationPermission = undefined;
    });
    await notificationPermission;
  }
  const added: SavedMovie[] = [];
  const now = Date.now();
  downloads.forEach((download, index) => {
    const existing = find(download);
    if (existing && existing.state !== "failed" && existing.state !== "removing") return;
    added.push({ ...download, state: "queued", addedAt: now + index });
  });
  library.setState((s) => ({
    items: [...s.items.filter((x) => !added.some((a) => same(a, x))), ...added],
  }));
  for (const item of added) void handOver(item);
}

export async function pause(item: SavedMovie) {
  patch(item, { state: "paused" });
  await Offline?.pause(downloadId(item), 1);
}

/** Also "Retry": every start gets a fresh link, and saved pieces are kept. */
export async function resume(item: SavedMovie) {
  patch(item, { state: "queued", error: undefined });
  await Offline?.resume(downloadId(item));
  await handOver(item);
}

export async function removeDownload(item: SavedMovie) {
  patch(item, { state: "removing" });
  await discard(item);
  await releaseSlot(item);
}

/** Only the server confirming frees the entry; offline it waits and retries. */
async function releaseSlot(item: SavedMovie) {
  if (currentUser() !== item.userId) return;
  await downloadsApi.release(item.movieId, await deviceId());
  if (find(item)?.state === "removing") drop(item);
}

export async function setWifiOnly(enabled: boolean) {
  live.setState({ wifiOnly: enabled });
  await Offline?.setWifiOnly(enabled);
  await sync();
}

/** Streaming comes first: downloads drop to a trickle while a stream plays. */
export function prioritizePlayer(active: boolean) {
  Offline?.setThrottled(active);
}

// ---- Keeping the app's list equal to the phone's ----

const samples = new Map<string, { bytes: number; at: number; rate: number }>();
let syncing: Promise<void> | null = null;

export function sync() {
  return (syncing ??= readPhone().finally(() => {
    syncing = null;
  }));
}

async function readPhone() {
  if (!Offline) return;
  await hydrated();
  const status = await Offline.list();
  const saved = new Map(status.items.map((item) => [item.id, item]));
  const progress: ReturnType<typeof live.getState>["progress"] = {};
  const now = Date.now();
  for (const item of status.items) {
    const last = samples.get(item.id);
    let rate = last?.rate ?? 0;
    if (item.state !== "downloading") samples.delete(item.id);
    else if (!last || item.bytes < last.bytes) samples.set(item.id, { bytes: item.bytes, at: now, rate: 0 });
    else if (now - last.at >= 900) {
      const latest = ((item.bytes - last.bytes) * 1000) / (now - last.at);
      rate = rate > 0 ? (rate * 3 + latest) / 4 : latest;
      samples.set(item.id, { bytes: item.bytes, at: now, rate });
    }
    progress[item.id] = {
      percent: item.percent,
      bytes: item.bytes,
      bytesPerSecond: item.state === "downloading" ? rate : 0,
    };
  }
  live.setState({ wifiOnly: status.wifiOnly, waiting: status.waiting, progress });

  for (const item of library.getState().items) {
    if (item.state === "removing") continue;
    const native = saved.get(downloadId(item));
    if (native?.state === "removing") {
      // Cancelled from the notification.
      patch(item, { state: "removing" });
    } else if (native && item.grantedAt) {
      patch(item, {
        state: native.state,
        error: native.state === "failed" ? (item.error ?? "transfer") : undefined,
      });
    } else if (!native && item.grantedAt && now - item.grantedAt > HANDOVER_GRACE_MS) {
      patch(item, { state: "removing" });
    }
  }
  for (const item of library.getState().items.filter((x) => x.state === "removing")) {
    await releaseSlot(item).catch(() => {});
  }
}

/**
 * Settles this phone with the server when online: a slot freed from another
 * device deletes the copy here, and a slot with no copy here is given back.
 */
async function reconcile(userId: string) {
  const asked = Date.now();
  const [device, slots] = await Promise.all([deviceId(), downloadsApi.slots()]);
  if (currentUser() !== userId) return;
  const mine = library.getState().items.filter((x) => x.userId === userId);
  for (const item of mine) {
    if (!item.reserved || item.state === "removing" || (item.grantedAt ?? asked) > asked - 5000) continue;
    if (slots.items.some((s) => s.deviceId === device && s.movieId === item.movieId)) continue;
    await discard(item);
    drop(item);
  }
  for (const slot of slots.items) {
    if (slot.deviceId !== device || find({ userId, movieId: slot.movieId })) continue;
    await downloadsApi.release(slot.movieId, device);
  }
}

/** Until when saved videos may play, asked again so a locked phone unlocks. */
async function refreshAccess(userId: string) {
  if (!library.getState().items.some((x) => x.userId === userId)) return;
  const status = await subscriptionsService.getStatus();
  if (currentUser() !== userId) return;
  await rememberExpiry(userId, status.isActive ? status.expiresAt : null);
}

/** The MP4 downloads of earlier builds are not playable any more. */
async function forgetOldFormat() {
  const old = new Directory(Paths.document, "offline-v1");
  if (old.exists) old.delete();
  await AsyncStorage.removeItem("myanflix-offline-v1");
}

const retried = new Set<string>();
let waking: Promise<void> | null = null;

/** App opened, account changed or network back: pick up where things stopped. */
export function wake() {
  return (waking ??= pickUp().finally(() => {
    waking = null;
  }));
}

async function pickUp() {
  if (!Offline) return;
  await hydrated();
  await forgetOldFormat().catch(() => {});
  await sync();
  const userId = currentUser();
  if (!userId) return;
  await refreshAccess(userId).catch(() => {});
  await reconcile(userId).catch(() => {});
  for (const item of library.getState().items.filter((x) => x.userId === userId)) {
    const stale = !item.grantedAt || Date.now() - item.grantedAt > STALE_LINK_MS;
    if ((item.state === "queued" || item.state === "downloading") && stale) void handOver(item);
    else if (item.state === "failed" && item.error === "transfer" && !retried.has(downloadId(item))) {
      // Once per app session: usually just a link that ran out overnight.
      retried.add(downloadId(item));
      void handOver(item);
    }
  }
  await Offline.wake().catch(() => {});
}
