import { requireOptionalNativeModule } from "expo";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Directory,
  DownloadTask,
  File,
  Paths,
  type DownloadPauseState,
} from "expo-file-system";
import { AppState, PermissionsAndroid, Platform } from "react-native";
import * as Network from "expo-network";
import * as SecureStore from "expo-secure-store";
import { randomUUID } from "expo-crypto";
import { apiClient } from "@/api/client";
import { useAuthStore } from "@/store/authStore";
import { tokenStore } from "@/services/token-store";

export interface SavedMovie {
  userId: string;
  movieId: string;
  title: string;
  posterUrl?: string | null;
  quality: string;
  state: "queued" | "paused" | "ready" | "failed" | "removing";
  reserved?: boolean;
  percent?: number;
  bytes?: number;
  version?: string;
  error?: string;
}
type Preparation =
  | { phase: "waiting" | "starting" | "muxing" | "uploading" }
  | { phase: "reading"; percent: number };
type Grant = { expiresAt: string } & (
  | { state: "preparing"; preparation?: Preparation }
  | { state: "ready"; url: string; version: string; bytes: number }
);
interface Library {
  items: SavedMovie[];
  wifiOnly: boolean;
}
export const library = create<Library>()(
  persist((): Library => ({ items: [], wifiOnly: true }), {
    name: "myanflix-offline-v1",
    storage: createJSONStorage(() => AsyncStorage),
  }),
);
type Transfer = {
  id: string | null;
  stage: "preparing" | "downloading";
  percent: number;
  preparation?: Preparation;
  bytesWritten?: number;
  bytesPerSecond?: number;
};
const idle: Transfer = {
  id: null,
  stage: "preparing",
  percent: 0,
  preparation: undefined,
  bytesWritten: undefined,
  bytesPerSecond: undefined,
};
export const transfer = create<Transfer>(() => idle);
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
    const payload = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    return typeof payload.sub === "string" && uuid.test(payload.sub)
      ? (payload.sub as string)
      : null;
  } catch {
    return null;
  }
}
export function rememberExpiry(userId: string, expiresAt: string | null) {
  return SecureStore.setItemAsync("offline_expiry_" + userId, expiresAt ?? "");
}
export async function offlineExpiry(userId: string) {
  return (
    Date.parse(
      (await SecureStore.getItemAsync("offline_expiry_" + userId)) ?? "",
    ) || 0
  );
}
const same = (a: SavedMovie, b: SavedMovie) =>
  a.userId === b.userId && a.movieId === b.movieId;
const patch = (item: SavedMovie, values: Partial<SavedMovie>) =>
  library.setState((s) => ({
    items: s.items.map((x) => (same(x, item) ? { ...x, ...values } : x)),
  }));
const folder = (item: SavedMovie) =>
  new Directory(Paths.document, "offline-v1", item.userId, item.movieId);
export const movieFile = (item: SavedMovie) =>
  new File(folder(item), item.version + ".mp4");
let running = false;
let watching = false;
const backgroundService =
  Platform.OS === "android"
    ? requireOptionalNativeModule<{
        start(title: string): void;
        update?: (title: string, percent: number) => void;
        stop(): void;
      }>("MyanFlixOfflineDownloadService")
    : null;
let notificationPermission: Promise<unknown> | undefined;
type ActiveTransfer = {
  item: SavedMovie;
  controller: AbortController;
  task?: DownloadTask;
  finished?: Promise<void>;
};
let current: ActiveTransfer | null = null;
transfer.subscribe((state, previous) => {
  if (!state.id || !current) return;
  const percent = state.stage === "downloading" ? state.percent : -1;
  if (
    state.id === previous.id &&
    state.stage === previous.stage &&
    (percent < 0 || state.percent === previous.percent)
  )
    return;
  backgroundService?.update?.(current.item.title, percent);
});
const iosResumes = new Map<
  string,
  { data: DownloadPauseState; percent: number }
>();

function interrupt(transfer: ActiveTransfer | null) {
  if (!transfer || transfer.controller.signal.aborted) return;
  transfer.controller.abort();
  if (transfer.task?.state === "active") {
    const task = transfer.task;
    void task.pauseAsync().catch(() => {
      if (task.state === "active") task.cancel();
    });
  }
}

export function prioritizePlayer(active: boolean) {
  watching = active;
  if (active) interrupt(current);
  else void runQueue();
}
export async function enqueue(item: SavedMovie) {
  if (
    Platform.OS === "android" &&
    Platform.Version >= 33 &&
    backgroundService?.update
  ) {
    notificationPermission ??= PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    ).catch(() => {
      notificationPermission = undefined;
    });
    await notificationPermission;
    if (useAuthStore.getState().user?.id !== item.userId) return;
  }
  library.setState((s) => ({
    items: [
      ...s.items.filter((x) => !same(x, item)),
      { ...item, state: "queued", error: undefined },
    ],
  }));
  void runQueue();
}
export function pause(item: SavedMovie) {
  patch(item, { state: "paused" });
  if (current && same(item, current.item)) interrupt(current);
}
export async function removeDownload(item: SavedMovie) {
  pause(item);
  patch(item, { state: "removing" });
  if (current && same(item, current.item))
    await current.finished?.catch(() => {});
  if (item.version) iosResumes.delete(movieFile(item).uri);
  const dir = folder(item);
  if (dir.exists) dir.delete();
  await releaseSlot(item);
}
async function releaseSlot(item: SavedMovie) {
  if (useAuthStore.getState().user?.id !== item.userId) return;
  await apiClient.delete(
    "/downloads/" + item.movieId + "/" + (await deviceId()),
  );
  library.setState((s) => ({
    items: s.items.filter((x) => !same(x, item) || x.state !== "removing"),
  }));
}
export async function syncRemovals() {
  for (const item of library
    .getState()
    .items.filter((i) => i.state === "removing"))
    await releaseSlot(item);
}
async function processItem(active: ActiveTransfer) {
  const { item, controller } = active;
  const signal = controller.signal;
  const device = await deviceId();
  const request = () =>
    apiClient.post<Grant>(
      "/downloads/" + item.movieId,
      { deviceId: device, quality: item.quality },
      { signal },
    );
  const deadline = Date.now() + 20 * 60_000;
  let grant = await request();
  if (!item.reserved) patch(item, { reserved: true });
  while (grant.state === "preparing") {
    transfer.setState({ preparation: grant.preparation });
    if (Date.now() >= deadline) throw new Error("preparation");
    await new Promise((resolve) => setTimeout(resolve, 4000));
    signal.throwIfAborted();
    grant = await request();
  }
  signal.throwIfAborted();
  await rememberExpiry(item.userId, grant.expiresAt);
  signal.throwIfAborted();
  const dir = folder(item);
  if (dir.exists && item.version !== grant.version) {
    if (item.version) iosResumes.delete(movieFile(item).uri);
    dir.delete();
  }
  dir.create({ intermediates: true, idempotent: true });
  const file = movieFile({ ...item, version: grant.version });
  const total = grant.bytes;
  patch(item, { bytes: total, version: grant.version });
  if (file.exists && file.size === total) {
    patch(item, { state: "ready", percent: 100 });
    return;
  }

  const saved = iosResumes.get(file.uri);
  iosResumes.delete(file.uri);
  // Android writes directly into the destination. Its native resume data
  // is the byte offset, so it can use a freshly signed URL after a relaunch.
  const offset =
    Platform.OS === "android" && file.exists && file.size < total
      ? file.size
      : 0;
  if (Paths.availableDiskSpace < total - offset + 16 * 1024 * 1024)
    throw new Error("space");

  const start = async (resumeData?: DownloadPauseState, percent = 0) => {
    signal.throwIfAborted();
    let previousBytes = Platform.OS === "android" ? offset : undefined;
    let previousTick = Date.now();
    let bytesPerSecond = 0;
    transfer.setState({
      stage: "downloading",
      preparation: undefined,
      percent,
      bytesWritten: previousBytes,
      bytesPerSecond,
    });
    const options = {
      sessionType: "background" as const,
      onProgress: ({ bytesWritten }: { bytesWritten: number }) => {
        if (signal.aborted) return;
        const now = Date.now();
        const elapsed = now - previousTick;
        if (
          previousBytes !== undefined &&
          elapsed < 500 &&
          bytesWritten < total
        )
          return;
        if (previousBytes !== undefined && elapsed > 0) {
          const rate =
            (1000 * Math.max(0, bytesWritten - previousBytes)) / elapsed;
          bytesPerSecond =
            bytesPerSecond > 0 ? (bytesPerSecond + rate) / 2 : rate;
        }
        previousTick = now;
        previousBytes = bytesWritten;
        transfer.setState({
          percent: Math.min(99, Math.floor((100 * bytesWritten) / total)),
          bytesWritten,
          bytesPerSecond,
        });
      },
    };
    const task = resumeData
      ? DownloadTask.fromSavable(resumeData, options)
      : File.createDownloadTask(grant.url, file, options);
    active.task = task;
    try {
      const result = await (resumeData
        ? task.resumeAsync()
        : task.downloadAsync());
      if (!result && task.state === "paused" && Platform.OS === "ios") {
        const data = task.savable();
        if (data.resumeData)
          iosResumes.set(file.uri, {
            data,
            percent: transfer.getState().percent,
          });
      }
      return result;
    } finally {
      active.task = undefined;
    }
  };

  const androidResume =
    offset > 0
      ? {
          url: grant.url,
          fileUri: file.uri,
          isDirectory: false,
          resumeData: String(offset),
        }
      : undefined;
  // iOS resume data embeds the original URL. Use it while it is valid and
  // fall back to a fresh task if the OS can no longer resume it.
  const resumeData = androidResume ?? saved?.data;
  let downloaded: File | null;
  try {
    downloaded = await start(
      resumeData,
      androidResume ? Math.floor((100 * offset) / total) : saved?.percent,
    );
  } catch (error) {
    if (!saved || signal.aborted) throw error;
    downloaded = await start();
  }
  if (signal.aborted) {
    const remaining =
      Platform.OS === "android" && file.exists
        ? Math.floor((100 * file.size) / total)
        : (iosResumes.get(file.uri)?.percent ?? 0);
    patch(item, { percent: Math.min(99, remaining) });
    return;
  }
  if (!downloaded || downloaded.size !== total) throw new Error("incomplete");
  if (Date.parse(grant.expiresAt) <= Date.now()) {
    downloaded.delete();
    throw new Error("expired");
  }
  patch(item, { state: "ready", percent: 100 });
}
export async function runQueue() {
  if (running || watching || !library.persist.hasHydrated()) return;
  running = true;
  let serviceStarted = false;
  try {
    while (!watching) {
      const owner = useAuthStore.getState().user?.id;
      const item = library
        .getState()
        .items.find((x) => x.userId === owner && x.state === "queued");
      if (!item) break;
      const net = await Network.getNetworkStateAsync();
      if (
        !net.isConnected ||
        (library.getState().wifiOnly &&
          net.type !== Network.NetworkStateType.WIFI)
      )
        break;
      if (
        watching ||
        useAuthStore.getState().user?.id !== owner ||
        !library
          .getState()
          .items.some((x) => same(x, item) && x.state === "queued")
      )
        break;
      const needsService = backgroundService && !serviceStarted;
      if (needsService && AppState.currentState !== "active") break;
      const controller = new AbortController();
      const active: ActiveTransfer = { item, controller };
      current = active;
      transfer.setState({
        id: item.movieId,
        stage: "preparing",
        percent: item.percent ?? 0,
      });
      try {
        if (needsService) {
          try {
            backgroundService.start(item.title);
            serviceStarted = true;
          } catch {
            throw new Error("background");
          }
        }
        active.finished = processItem(active);
        await active.finished;
      } catch (e) {
        if (!controller.signal.aborted) {
          const status = (e as { status?: number } | null)?.status;
          patch(item, {
            state: "failed",
            error:
              status === 409
                ? "limit"
                : status === 403
                  ? "expired"
                  : status === 503 ||
                      (transfer.getState().stage === "preparing" &&
                        status === 404)
                    ? "preparation"
                    : e instanceof Error
                      ? e.message
                      : "transfer",
          });
        }
      } finally {
        current = null;
        transfer.setState(idle);
      }
    }
  } catch {
    /* The next network or foreground event retries queued work. */
  } finally {
    running = false;
    if (serviceStarted) backgroundService?.stop();
  }
}
export function setWifiOnly(enabled: boolean) {
  library.setState({ wifiOnly: enabled });
  if (enabled) interrupt(current);
  void runQueue();
}
export function networkChanged(state: Network.NetworkState) {
  if (
    !state.isConnected ||
    (library.getState().wifiOnly &&
      state.type !== Network.NetworkStateType.WIFI)
  )
    interrupt(current);
  else {
    void syncRemovals().catch(() => {});
    void runQueue();
  }
}
useAuthStore.subscribe((state, prev) => {
  if (state.user?.id !== prev.user?.id) {
    interrupt(current);
    void runQueue();
  }
});
