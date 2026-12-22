import { apiClient } from "@/api/client";
import type { RequestSignalOptions } from "@/types/api";

export interface DownloadOption {
  quality: string;
  bytes: number;
}

export interface DownloadGrant {
  url: string;
  expiresAt: string;
  version: string;
  subtitles: {
    language: string;
    label: string;
    format: "SRT" | "VTT" | "ASS";
    isDefault: boolean;
    url: string;
  }[];
}

export interface DownloadSlots {
  items: {
    movieId: string;
    deviceId: string;
    createdAt: string;
    movie: { title: string };
  }[];
  limit: number;
}

export const downloadsApi = {
  options(movieId: string, options: RequestSignalOptions = {}) {
    return apiClient.get<{ qualities: DownloadOption[] }>(`/downloads/${movieId}/options`, options);
  },

  grant(movieId: string, deviceId: string, quality: string) {
    return apiClient.post<DownloadGrant>(`/downloads/${movieId}/grant`, { deviceId, quality });
  },

  slots(options: RequestSignalOptions = {}) {
    return apiClient.get<DownloadSlots>("/downloads/me", options);
  },

  release(movieId: string, deviceId: string) {
    return apiClient.delete(`/downloads/${movieId}/${deviceId}`);
  },
};
