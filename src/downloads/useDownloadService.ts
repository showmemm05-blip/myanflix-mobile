import { useEffect } from "react";
import { AppState } from "react-native";
import * as Network from "expo-network";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useLanguage } from "@/localization/LanguageProvider";
import type { RootStackParamList } from "@/navigation/types";
import { useAuthStore } from "@/store/authStore";
import { downloadId, library, resume, savedOwner, sync, wake } from "./downloads";
import { Offline } from "./native";

/**
 * Keeps downloads moving while the app is open and answers taps on their
 * notifications. Mounted once, by the root navigator.
 */
export function useDownloadService() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const signedIn = useAuthStore((s) => s.isAuthenticated || s.sessionUnreachable);
  const { t } = useLanguage();
  const busy = library((s) =>
    s.items.some((x) => x.state === "queued" || x.state === "downloading" || x.state === "removing"),
  );

  useEffect(() => {
    void Offline?.configure(t.downloads.notice);
  }, [t]);

  useEffect(() => {
    void wake();
    const connection = Network.addNetworkStateListener((state) => {
      if (state.isConnected) void wake();
    });
    const foreground = AppState.addEventListener("change", (state) => {
      if (state === "active") void wake();
    });
    const changes = Offline?.addListener("onChange", () => void sync());
    return () => {
      connection.remove();
      foreground.remove();
      changes?.remove();
    };
  }, [userId]);

  // Progress is not announced, so it is read while something is unfinished.
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void sync();
    }, 1000);
    return () => clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    if (!Offline || !signedIn) return;
    const open = async (id: string) => {
      await sync();
      const owner = useAuthStore.getState().user?.id ?? (await savedOwner());
      const item = library.getState().items.find((x) => x.userId === owner && downloadId(x) === id);
      if (item?.state === "ready") {
        navigation.navigate("Player", { movieId: item.movieId, offlineOnly: true });
        return;
      }
      if (item?.state === "failed") void resume(item);
      navigation.navigate("OfflineLibrary");
    };
    // The tap that started the app, then taps while it is running.
    void Offline.takeOpenRequest().then((id) => {
      if (id) void open(id);
    });
    const taps = Offline.addListener("onOpen", ({ id }) => void open(id));
    return () => taps.remove();
  }, [signedIn, navigation]);
}
