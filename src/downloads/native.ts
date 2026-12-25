import { Platform } from "react-native";
import { isRunningInExpoGo, requireOptionalNativeModule, type NativeModule } from "expo";

/**
 * The phone's own downloader (modules/offline-download-service). It keeps
 * working after the app is closed, encrypts what it saves and shows the
 * notifications; JavaScript only hands it links and reads its state back.
 */
export type NativeDownloadState =
  | "queued"
  | "downloading"
  | "paused"
  | "ready"
  | "failed"
  | "removing";

export interface NativeDownload {
  id: string;
  state: NativeDownloadState;
  percent: number;
  bytes: number;
}

declare class OfflineModule extends NativeModule<{
  onChange: () => void;
  onOpen: (event: { id: string }) => void;
}> {
  isSupported(): boolean;
  configure(texts: Record<string, string>): Promise<void>;
  start(id: string, url: string, title: string, bytes: number): Promise<void>;
  pause(id: string, reason: number): Promise<void>;
  resume(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  wake(): Promise<void>;
  list(): Promise<{ waiting: boolean; wifiOnly: boolean; items: NativeDownload[] }>;
  setWifiOnly(enabled: boolean): Promise<void>;
  setThrottled(active: boolean): void;
  saveSubtitle(id: string, language: string, text: string): Promise<void>;
  readSubtitle(id: string, language: string): Promise<string | null>;
  playbackUri(id: string): string;
  usage(): Promise<{ used: number; free: number }>;
  takeOpenRequest(): Promise<string | null>;
  setSecure(enabled: boolean): Promise<void>;
}

const native = requireOptionalNativeModule<OfflineModule>("MyanFlixOffline");

/** Null where saving for offline is not built yet (iOS, web, Android below 8). */
export const Offline = native?.isSupported() ? native : null;
export const canDownload = Offline !== null;

/**
 * Expo Go cannot load the module above, so nothing can be saved there. The movie
 * and series pages still draw their download buttons, so the screen looks as it
 * does in the app; pressing one only says where downloading works.
 */
export const downloadPreview = !canDownload && Platform.OS === "android" && isRunningInExpoGo();
export const showDownloadButtons = canDownload || downloadPreview;

const SUBTITLE_SCHEME = "offline-subtitle:";

export const savedSubtitleUrl = (id: string, language: string) =>
  `${SUBTITLE_SCHEME}${id}/${language}`;

export const isSavedSubtitleUrl = (url: string) => url.startsWith(SUBTITLE_SCHEME);

export async function readSavedSubtitle(url: string) {
  const [id, language] = url.slice(SUBTITLE_SCHEME.length).split("/");
  const text = await Offline?.readSubtitle(id, language);
  if (!text) throw new Error("subtitle missing");
  return text;
}
