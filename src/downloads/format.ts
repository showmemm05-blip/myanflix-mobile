import type { useLanguage } from "@/localization/LanguageProvider";

type Words = ReturnType<typeof useLanguage>["t"]["downloads"];

export function formatSize(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(0, Math.round(bytes / 1024 ** 2))} MB`;
}

export function qualityName(words: Words, quality: string) {
  const names: Record<string, string> = {
    "1080p": words.qualityHigh,
    "720p": words.qualityStandard,
    "480p": words.qualitySaver,
    "360p": words.qualitySmallest,
  };
  return names[quality] ?? quality;
}
