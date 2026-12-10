import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useAuthStore } from "@/store/authStore";
import {
  library,
  movieFile,
  offlineExpiry,
  savedOwner,
  type SavedMovie,
} from "./downloads";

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
  expiry: number;
  uri: string | null;
};

export function useDownloadedSource(movieId: string) {
  const owner = useDownloadOwner();
  const hydrated = useSyncExternalStore(
    library.persist.onFinishHydration,
    library.persist.hasHydrated,
  );
  const item = library((state) =>
    state.items.find(
      (entry) =>
        entry.userId === owner &&
        entry.movieId === movieId &&
        entry.state === "ready",
    ),
  );
  const [access, setAccess] = useState<Access>();
  useEffect(() => {
    if (!item) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const check = async () => {
      const expiry = await offlineExpiry(item.userId).catch(() => 0);
      if (!alive) return;
      const remaining = expiry - Date.now();
      const file = movieFile(item);
      const uri =
        remaining > 0 && file.exists && file.size === item.bytes
          ? file.uri
          : null;
      setAccess({ item, expiry, uri });
      clearTimeout(timer);
      if (remaining > 0)
        timer = setTimeout(() => void check(), Math.min(remaining, 86_400_000));
    };

    void check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      subscription.remove();
    };
  }, [item]);

  const result = access?.item === item ? access : undefined;
  return {
    item,
    checking: !hydrated || owner === undefined || (!!item && !result),
    uri: result && result.expiry > Date.now() ? result.uri : null,
    expired: !!result && result.expiry <= Date.now(),
  };
}
