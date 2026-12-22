import { useMemo } from "react";
import type Ionicons from "@expo/vector-icons/Ionicons";
import { useLanguage } from "@/localization/LanguageProvider";
import { theme } from "@/theme";
import { downloadId, library, live } from "./downloads";
import { useDownloadOwner } from "./useDownloadedSource";

/** What a title's download button should show. */
export function useTitleDownload(movieId: string) {
  const { t } = useLanguage();
  const owner = useDownloadOwner();
  const item = library((s) =>
    s.items.find((x) => x.userId === owner && x.movieId === movieId && x.state !== "removing"),
  );
  const percent = live((s) => (item ? Math.floor(s.progress[downloadId(item)]?.percent ?? 0) : 0));
  const d = t.downloads;

  const look: { icon: keyof typeof Ionicons.glyphMap; label: string; color?: string } = !item
    ? { icon: "download-outline", label: d.download }
    : item.state === "ready"
      ? { icon: "checkmark-circle", label: d.downloaded, color: theme.colors.success }
      : item.state === "downloading"
        ? { icon: "arrow-down-circle", label: `${percent}%`, color: theme.colors.primary }
        : item.state === "paused"
          ? { icon: "pause-circle-outline", label: d.paused }
          : item.state === "failed"
            ? { icon: "alert-circle-outline", label: t.common.retry, color: theme.colors.primary }
            : { icon: "time-outline", label: d.queued };

  return { item, ...look };
}

/** Titles this account already has or is getting. */
export function useSavedIds() {
  const owner = useDownloadOwner();
  const items = library((s) => s.items);
  return useMemo(
    () =>
      new Set(
        items
          .filter((x) => x.userId === owner && x.state !== "removing" && x.state !== "failed")
          .map((x) => x.movieId),
      ),
    [items, owner],
  );
}
