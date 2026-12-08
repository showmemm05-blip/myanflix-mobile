import { useEffect, useReducer } from "react";
import { useSubscriptionStatus } from "@/hooks/useSubscription";
import { useAuthStore } from "@/store/authStore";

export type BooksAccessStatus = "checking" | "unavailable" | "locked" | "premium";

export function useBooksAccess() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const subscription = useSubscriptionStatus({ enabled: isAuthenticated });
  const expiresAt = subscription.data?.expiresAt;
  const expiresAtMs = expiresAt ? Date.parse(expiresAt) : null;
  const [, refreshAtExpiry] = useReducer((revision: number) => revision + 1, 0);

  useEffect(() => {
    if (!isAuthenticated || !subscription.data?.isActive || expiresAtMs === null || !Number.isFinite(expiresAtMs)) {
      return;
    }

    let timeout: ReturnType<typeof setTimeout> | undefined;
    const scheduleExpiry = () => {
      const remaining = expiresAtMs - Date.now();
      if (remaining <= 0) {
        refreshAtExpiry();
      } else {
        timeout = setTimeout(scheduleExpiry, Math.min(remaining, 2_147_483_647));
      }
    };
    scheduleExpiry();
    return () => {
      if (timeout !== undefined) clearTimeout(timeout);
    };
  }, [isAuthenticated, subscription.data?.isActive, expiresAtMs]);

  let status: BooksAccessStatus = "locked";
  if (isAuthenticated && subscription.data) {
    if (subscription.data.isActive && (expiresAtMs === null || expiresAtMs > Date.now())) {
      status = "premium";
    }
  } else if (isAuthenticated) {
    status = subscription.isError || subscription.fetchStatus === "paused" ? "unavailable" : "checking";
  }

  return { status, isAuthenticated, subscription };
}
