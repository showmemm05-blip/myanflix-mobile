import * as SecureStore from "expo-secure-store";

/**
 * Until when this account may play its saved videos, as the server last said.
 * `seen` is the latest time the phone has shown: a clock moved back to before
 * it locks saved videos until the app can ask the server again.
 */
interface Access {
  until: number;
  seen: number;
}

const CLOCK_SLACK_MS = 10 * 60_000;
const key = (userId: string) => `offline_access_${userId}`;

const listeners = new Set<() => void>();

/** Called after a newer answer is saved, so an open screen reads it again. */
export function onAccessSaved(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function rememberExpiry(userId: string, expiresAt: string | null) {
  const until = expiresAt ? Date.parse(expiresAt) || 0 : 0;
  await SecureStore.setItemAsync(key(userId), JSON.stringify({ until, seen: Date.now() }));
  listeners.forEach((listener) => listener());
}

export async function offlineAccess(userId: string): Promise<{ until: number; clockChanged: boolean }> {
  let stored: Access | null = null;
  try {
    stored = JSON.parse((await SecureStore.getItemAsync(key(userId))) ?? "null") as Access | null;
  } catch {
    stored = null;
  }
  if (!stored) return { until: 0, clockChanged: false };
  const now = Date.now();
  if (now < stored.seen - CLOCK_SLACK_MS) return { until: 0, clockChanged: true };
  if (now > stored.seen + 60_000) {
    await SecureStore.setItemAsync(key(userId), JSON.stringify({ until: stored.until, seen: now }));
  }
  return { until: stored.until, clockChanged: false };
}
