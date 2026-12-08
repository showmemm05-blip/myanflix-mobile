import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Directory, File, Paths } from "expo-file-system";
import { fetch } from "expo/fetch";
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
  quality: string;
  state: "queued" | "paused" | "ready" | "failed" | "removing";
  bytes?: number;
  version?: string;
  error?: string;
}
type Grant = { expiresAt: string } & (
  | { state: "preparing" }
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
export const transfer = create<{ id: string | null; percent: number }>(() => ({
  id: null,
  percent: 0,
}));
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
let installation: Promise<string> | undefined;
function deviceId() {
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
let current: { item: SavedMovie; controller: AbortController } | null = null;
export function prioritizePlayer(active: boolean) {
  watching = active;
  if (active) current?.controller.abort();
  else void runQueue();
}
export function enqueue(item: SavedMovie) {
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
  if (current && same(item, current.item)) current.controller.abort();
}
export async function removeDownload(item: SavedMovie) {
  pause(item);
  patch(item, { state: "removing" });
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
const CHUNK = 4 * 1024 * 1024;
async function processItem(item: SavedMovie, signal: AbortSignal) {
  const request = () =>
    apiClient.post<Grant>(
      "/downloads/" + item.movieId,
      { deviceId: device, quality: item.quality },
      { signal },
    );
  const device = await deviceId();
  let grant = await request();
  while (grant.state === "preparing") {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    signal.throwIfAborted();
    grant = await request();
  }
  signal.throwIfAborted();
  await rememberExpiry(item.userId, grant.expiresAt);
  const dir = folder(item);
  if (dir.exists && item.version !== grant.version) dir.delete();
  dir.create({ intermediates: true, idempotent: true });
  const file = movieFile({ ...item, version: grant.version });
  patch(item, { bytes: grant.bytes, version: grant.version });
  if (!file.exists) file.create();
  let offset = file.size;
  if (offset > grant.bytes) throw new Error("invalid");
  if (Paths.availableDiskSpace < grant.bytes - offset + 16 * 1024 * 1024)
    throw new Error("space");
  while (offset < grant.bytes) {
    signal.throwIfAborted();
    if (Date.parse(grant.expiresAt) <= Date.now()) throw new Error("expired");
    const end = Math.min(offset + CHUNK, grant.bytes) - 1;
    const response = await fetch(grant.url, {
      headers: { Range: `bytes=${offset}-${end}` },
      signal,
    });
    if (
      response.status !== 206 ||
      response.headers.get("Content-Range") !==
        `bytes ${offset}-${end}/${grant.bytes}`
    ) {
      await response.body?.cancel();
      throw new Error("transfer");
    }
    const data = new Uint8Array(await response.arrayBuffer());
    signal.throwIfAborted();
    if (data.length !== end - offset + 1) throw new Error("incomplete");
    const handle = file.open();
    try {
      handle.offset = offset;
      await handle.writeBytes(data);
    } finally {
      handle.close();
    }
    offset += data.length;
    transfer.setState({ percent: Math.floor((100 * offset) / grant.bytes) });
  }
  signal.throwIfAborted();
  patch(item, { state: "ready" });
}
export async function runQueue() {
  if (running || watching || !library.persist.hasHydrated()) return;
  running = true;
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
      const controller = new AbortController();
      current = { item, controller };
      transfer.setState({ id: item.movieId, percent: 0 });
      try {
        await processItem(item, controller.signal);
      } catch (e) {
        if (!controller.signal.aborted) {
          const status = (e as { status?: number }).status;
          patch(item, {
            state: "failed",
            error:
              status === 409
                ? "limit"
                : status === 403
                  ? "expired"
                  : e instanceof Error
                    ? e.message
                    : "transfer",
          });
        }
      } finally {
        current = null;
        transfer.setState({ id: null, percent: 0 });
      }
    }
  } catch {
    /* The next network or foreground event retries queued work. */
  } finally {
    running = false;
  }
}
export function networkChanged(state: Network.NetworkState) {
  if (
    !state.isConnected ||
    (library.getState().wifiOnly &&
      state.type !== Network.NetworkStateType.WIFI)
  )
    current?.controller.abort();
  else {
    void syncRemovals().catch(() => {});
    void runQueue();
  }
}
useAuthStore.subscribe((state, prev) => {
  if (state.user?.id !== prev.user?.id) {
    current?.controller.abort();
    void runQueue();
  }
});
