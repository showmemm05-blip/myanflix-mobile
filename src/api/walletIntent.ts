import AsyncStorage from "@react-native-async-storage/async-storage";
import { randomUUID } from "expo-crypto";
import { useAuthStore } from "@/store/authStore";
import { ApiError } from "@/utils/errors";

// Serialize read/modify/write within this app process. A late response can
// only clear its own key. AsyncStorage contains an opaque UUID, never form data.
let storageQueue: Promise<unknown> = Promise.resolve();

function updateIntent(slot: string, completedKey?: string) {
  const update = storageQueue.then(async () => {
    const existing = await AsyncStorage.getItem(slot);
    if (completedKey) {
      if (existing === completedKey) await AsyncStorage.removeItem(slot);
      return completedKey;
    }
    if (existing) return existing;
    const key = randomUUID();
    await AsyncStorage.setItem(slot, key);
    return key;
  });
  storageQueue = update.catch(() => undefined);
  return update;
}

export async function hasPendingWithdrawal() {
  const userId = useAuthStore.getState().user?.id;
  return Boolean(userId && await AsyncStorage.getItem(`wallet-intent-v1:${userId}:withdrawal`));
}

export async function withWalletIntent<T>(
  operation: "withdrawal" | "subscription",
  send: (key: string, requestUserId: string) => Promise<T>,
): Promise<T> {
  const userId = useAuthStore.getState().user?.id;
  if (!userId) throw new ApiError("Sign in required.", 401);
  const slot = `wallet-intent-v1:${userId}:${operation}`;
  const key = await updateIntent(slot);
  if (useAuthStore.getState().user?.id !== userId) throw new ApiError("Sign in required.", 401);
  let result: T;
  try {
    result = await send(key, userId);
  } catch (error) {
    if (error instanceof ApiError && error.code === "WALLET_INTENT_CONFLICT") {
      await updateIntent(slot, key);
    }
    throw error;
  }
  await updateIntent(slot, key);
  return result;
}
