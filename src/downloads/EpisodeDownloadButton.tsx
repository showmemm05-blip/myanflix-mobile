import { Button } from "@/components/ui/Button";
import { resume } from "./downloads";
import { useTitleDownload } from "./useTitleDownload";

/** Under each episode: says where its download stands. */
export function EpisodeDownloadButton({
  episodeId,
  title,
  onStart,
  onOpenDownloads,
}: {
  episodeId: string;
  title: string;
  onStart: () => void;
  onOpenDownloads: () => void;
}) {
  const download = useTitleDownload(episodeId);
  return (
    <Button
      title={download.label}
      icon={download.icon}
      variant="ghost"
      accessibilityLabel={`${download.label} ${title}`}
      onPress={() => {
        if (download.item?.state === "failed") void resume(download.item);
        else if (download.item) onOpenDownloads();
        else onStart();
      }}
    />
  );
}
