import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useAuthStore } from "@/store/authStore";
import type { StreamSubtitle } from "@/types/video";
import { offlineAccess, onAccessSaved } from "./access";
import { downloadId, library, savedOwner, type SavedMovie } from "./downloads";
import { Offline, savedSubtitleUrl } from "./native";

export function useDownloadOwner() {
  const user = useAuthStore((s) => s.user?.id);
  const unreachable = useAuthStore((s) => s.sessionUnreachable);
  const [saved, setSaved] = useState<string | null>();
  useEffect(() => {
    if (user || !unreachable) {
      setSaved(undefined);
      return;
    }
    let alive = true;
    void savedOwner().then(
      (id) => {
        if (alive) setSaved(id);
      },
      () => {
        if (alive) setSaved(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [user, unreachable]);
  return user ?? (unreachable ? saved : null);
}

type Access = {
  item: SavedMovie;
  until: number;
  clockChanged: boolean;
};

/** Until when saved videos may be played, re-read whenever the app comes back. */
export function useOfflineAccess(item: SavedMovie | undefined) {
  const [access, setAccess] = useState<Access>();
  useEffect(() => {
    if (!item) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
      const result = await offlineAccess(item.userId).catch(() => ({ until: 0, clockChanged: false }));
      if (!alive) return;
      setAccess({ item, ...result });
      clearTimeout(timer);
      const remaining = result.until - Date.now();
      if (remaining > 0) timer = setTimeout(() => void check(), Math.min(remaining, 86_400_000));
    };

    void check();
    const saved = onAccessSaved(() => void check());
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      subscription.remove();
      saved();
    };
  }, [item]);
  return access?.item === item ? access : undefined;
}

export function useDownloadedSource(movieId: string) {
  const owner = useDownloadOwner();
  const hydrated = useSyncExternalStore(library.persist.onFinishHydration, library.persist.hasHydrated);
  const item = library((state) =>
    state.items.find((entry) => entry.userId === owner && entry.movieId === movieId && entry.state === "ready"),
  );
  const access = useOfflineAccess(item);
  const subtitles = useMemo<StreamSubtitle[]>(
    () =>
      item
        ? (item.subtitles ?? []).map((track) => ({
            ...track,
            id: track.language,
            url: savedSubtitleUrl(downloadId(item), track.language),
          }))
        : [],
    [item],
  );
  const valid = !!access && access.until > Date.now();
  return {
    item,
    checking: !hydrated || owner === undefined || (!!item && !access),
    uri: item && valid && Offline ? Offline.playbackUri(downloadId(item)) : null,
    expired: !!access && !valid,
    clockChanged: !!access?.clockChanged,
    subtitles,
  };
}
