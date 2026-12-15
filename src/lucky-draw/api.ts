import { apiClient } from "@/api/client";
export interface Campaign {
  id: string;
  name: string;
  description: string;
  pictureUrl: string;
  startsAt: string;
  endsAt: string;
  first: number;
  last: number;
  price: number;
  sold: number;
  status: "active" | "scheduled" | "ended" | "announced";
  owned?: number[];
  winningNumber: number | null;
  drawnAt: string | null;
  poolHash: string | null;
  beaconRound: number | null;
  randomness: string | null;
}
export interface Detail extends Campaign {
  numbers: number[];
  serverTime: string;
  chainHash: string;
}
export interface LuckyPage {
  items: Campaign[];
  more: boolean;
  serverTime: string;
}
const path = "/lottery/lucky-draws";
export const luckyApi = {
  list: (
    scope: "active" | "mine" | "results",
    page: number,
    signal: AbortSignal,
  ) =>
    apiClient.get<LuckyPage>(path + (scope === "active" ? "" : "/" + scope), {
      params: { page },
      signal,
    }),
  detail: (id: string, signal: AbortSignal) =>
    apiClient.get<Detail>(path + "/" + id, { signal }),
  buy: (id: string, numbers: number[], requestKey: string) =>
    apiClient.post<{ purchaseId: string; numbers: number[] }>(
      path + "/" + id + "/purchases",
      { requestKey, numbers },
    ),
};
export const ticketLabel = (n: number, last: number) =>
  String(n).padStart(Math.max(3, String(last).length), "0");
