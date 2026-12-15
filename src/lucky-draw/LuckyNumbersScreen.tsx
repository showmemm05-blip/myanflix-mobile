import { useMemo, useState, useRef } from "react";
import {
  ActivityIndicator,
  Keyboard,
  useWindowDimensions,
  View,
  StyleSheet,
  ScrollView,
  Share,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ThemedText } from "@/components/ui/ThemedText";
import { useIsFocused } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ks } from "@/lottery/data/format";
import { BottomSheet } from "@/components/ui/BottomSheet";
import type { RootStackParamList } from "@/navigation/types";
import { useWallet } from "@/hooks/useWallet";
import { useAuthStore } from "@/store/authStore";
import { errorMessage } from "@/utils/errors";
import { uuidV4 } from "@/utils/uuid";
import { luckyApi, ticketLabel } from "./api";
import { Action, Label, Layout, Photo, ink, s, useCopy } from "./ui";
import { ReviewNumbers } from "./ReviewNumbers";
import { TicketNumberBoard } from "./TicketNumberBoard";

type Props = NativeStackScreenProps<RootStackParamList, "LuckyNumbers">;
export function LuckyNumbersScreen({ navigation, route }: Props) {
  const { id } = route.params;
  const tr = useCopy();
  const { bottom } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const focused = useIsFocused();
  const client = useQueryClient();
  const user = useAuthStore((st) => st.user?.id);
  const wallet = useWallet().data;
  const detail = useQuery({
    queryKey: ["lucky-detail", id, user],
    queryFn: ({ signal }) => luckyApi.detail(id, signal),
    enabled: focused,
    refetchInterval: (q) =>
      !focused
        ? false
        : q.state.data?.status === "active"
          ? 5000
          : q.state.data?.status === "ended" && q.state.data.sold > 0
            ? 15000
            : false,
  });
  const c = detail.data;
  const [picked, setPicked] = useState<number[]>([]);
  const [review, setReview] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const key = useRef(uuidV4());
  const sold = useMemo(() => new Set(c?.numbers), [c?.numbers]);
  const total = (c?.price ?? 0) * picked.length;
  const buy = useMutation({
    mutationFn: () => luckyApi.buy(id, picked, key.current),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["wallet"] });
      void client.invalidateQueries({ queryKey: ["lucky-draw", user] });
      setReview(false);
      navigation.popTo("LuckyDraw", { tab: "mine" });
    },
    onError: (e) => {
      setMessage(
        errorMessage(
          e,
          tr(
            "Purchase could not be confirmed. Check My Tickets or retry.",
            "ဝယ်ယူမှုကို အတည်မပြုနိုင်ပါ။ မိမိမဲလက်မှတ်များကို စစ်ဆေးပါ။",
          ),
        ),
      );
      setReview(false);
      void detail.refetch();
    },
    onSettled: () => {
      lock.current = false;
    },
  });
  function toggle(n: number, removeOnly = false) {
    if (lock.current) return;
    setMessage("");
    key.current = uuidV4();
    setPicked((old) =>
      removeOnly || old.includes(n) ? old.filter((x) => x !== n) : [...old, n],
    );
  }
  const selectionCount = tr(
    picked.length +
      (picked.length === 1 ? " ticket selected" : " tickets selected"),
    "လက်မှတ် " + picked.length + " စောင် ရွေးထားသည်",
  );
  const stale = picked.some((n) => sold.has(n));
  const selectionWarning = stale
    ? tr(
        "Remove sold tickets to continue.",
        "ဆက်ဝယ်ရန် ရောင်းပြီးသော လက်မှတ်များကို ဖယ်ရှားပါ။",
      )
    : picked.length > 100
      ? tr(
          "Choose up to 100 tickets per purchase.",
          "တစ်ကြိမ်လျှင် မဲလက်မှတ် ၁၀၀ အထိ ဝယ်နိုင်ပါသည်။",
        )
      : "";
  const canBuy =
    !!c &&
    c.status === "active" &&
    picked.length > 0 &&
    picked.length <= 100 &&
    !stale &&
    wallet !== undefined &&
    wallet.balance >= total;
  return (
    <Layout back={() => navigation.goBack()}>
      {!c ? (
        <View style={s.body}>
          {detail.isError ? (
            <Action
              label={tr("Retry", "ပြန်ကြိုးစားရန်")}
              onPress={() => void detail.refetch()}
            />
          ) : (
            <ActivityIndicator color={ink.gold} />
          )}
        </View>
      ) : (
        <>
          {c.status === "active" ? (
            <TicketNumberBoard
              key={c.id}
              campaign={c}
              sold={sold}
              picked={picked}
              toggle={toggle}
            />
          ) : (
            <ScrollView contentContainerStyle={s.body}>
              <Photo c={c} hero />
              <Label style={s.title}>{c.name}</Label>
              <Label>
                {c.winningNumber === null
                  ? tr(
                      "Sales ended · Awaiting result",
                      "ရောင်းချမှုပြီးဆုံးပြီ · ရလဒ်စောင့်နေသည်",
                    )
                  : tr("Winning ticket", "ဆုရနံပါတ်") +
                    "　#" +
                    ticketLabel(c.winningNumber, c.last)}
              </Label>
              {c.drawnAt && (
                <Label>
                  {new Date(c.drawnAt).toLocaleString(undefined, {
                    timeZone: "Asia/Yangon",
                  })}{" "}
                  MMT
                </Label>
              )}
              {c.poolHash && (
                <>
                  <Label bold>
                    {tr("Draw verification", "မဲရလဒ် အတည်ပြုချက်")}
                  </Label>
                  <Label style={s.small}>
                    drand #{c.beaconRound} · SHA-256
                  </Label>
                  <Label style={s.small}>{c.poolHash}</Label>
                  <Action
                    secondary
                    label={tr("Share draw record", "မဲပွဲမှတ်တမ်း မျှဝေရန်")}
                    onPress={() => {
                      const record = {
                        version: 1,
                        campaignId: id,
                        numbers: c.numbers,
                        poolHash: c.poolHash,
                        chainHash: c.chainHash,
                        round: c.beaconRound,
                        randomness: c.randomness,
                        winner: c.winningNumber,
                        drawnAt: c.drawnAt,
                        algorithm:
                          "Pool = SHA256(UTF8(JSON.stringify(sorted numeric tickets))). For counter = 0,1,... hash UTF8(campaignId:poolHash:randomness:counter) with SHA256. Interpret as big-endian integer x. Accept first x < 2^256 - (2^256 mod count). Pick zero-based index x mod count.",
                      };
                      void Share.share({
                        message: JSON.stringify(record),
                      }).catch(() =>
                        setMessage(
                          tr("Could not share draw record.", "မျှဝေ၍ မရပါ။"),
                        ),
                      );
                    }}
                  />
                  {message && <Label style={s.gold}>{message}</Label>}
                </>
              )}
              {c.owned?.length ? (
                <Label>
                  {tr("Your numbers", "သင့်မဲနံပါတ်များ")}　
                  {c.owned.map((n) => ticketLabel(n, c.last)).join(", ")}
                </Label>
              ) : null}
            </ScrollView>
          )}
          {c.status === "active" && (
            <View style={s.footer}>
              {message && <Label style={s.gold}>{message}</Label>}
              {!!selectionWarning && (
                <Label style={s.gold}>{selectionWarning}</Label>
              )}
              {wallet && wallet.balance < total && (
                <Label>
                  {tr("Wallet balance is too low.", "လက်ကျန်ငွေ မလုံလောက်ပါ။")}
                </Label>
              )}
              <View style={s.row}>
                <View style={{ flex: 1 }}>
                  <Label style={[s.muted, s.small]}>{selectionCount}</Label>
                  <Label bold>{ks(total)}</Label>
                </View>
                <Action
                  label={tr("Review tickets", "လက်မှတ်များ စစ်ဆေးရန်")}
                  disabled={!picked.length || buy.isPending}
                  onPress={() => {
                    Keyboard.dismiss();
                    setReview(true);
                  }}
                />
              </View>
            </View>
          )}
          <BottomSheet
            showClose
            visible={review && c.status === "active"}
            snapHeight={292 * Math.max(1, fontScale) + Math.max(16, bottom)}
            title={tr("Review tickets", "လက်မှတ်များ စစ်ဆေးရန်")}
            subtitle={selectionCount}
            onClose={() => {
              if (!lock.current) setReview(false);
            }}
            dismissible={!buy.isPending}
            footer={
              <Action
                label={
                  buy.isPending
                    ? tr("Processing…", "စစ်ဆေးနေသည်…")
                    : tr("Confirm purchase", "ဝယ်ယူမှု အတည်ပြုရန်") +
                      " · " +
                      ks(total)
                }
                disabled={!canBuy || buy.isPending}
                onPress={() => {
                  if (!lock.current && canBuy) {
                    lock.current = true;
                    buy.mutate();
                  }
                }}
              />
            }
          >
            <ScrollView contentContainerStyle={styles.reviewBody}>
              <View style={s.inline}>
                <Photo c={c} style={styles.reviewPhoto} />
                <ThemedText
                  weight="semibold"
                  numberOfLines={2}
                  style={styles.flex}
                >
                  {c.name}
                </ThemedText>
                <Label style={[s.small, s.muted]}>
                  {ks(c.price)} {tr("each", "တစ်စောင်လျှင်")}
                </Label>
              </View>
              {review && (
                <ReviewNumbers
                  picked={picked}
                  last={c.last}
                  sold={sold}
                  disabled={buy.isPending}
                  remove={(n) => {
                    if (lock.current) return;
                    toggle(n, true);
                    if (picked.length === 1) setReview(false);
                  }}
                />
              )}
              {!!selectionWarning && (
                <Label style={s.gold}>{selectionWarning}</Label>
              )}
              <View style={[s.inline, styles.reviewBalance]}>
                <Ionicons name="wallet-outline" size={17} color={ink.gold} />
                <Label style={[styles.flex, s.small, s.muted]}>
                  {wallet && wallet.balance < total
                    ? tr("Amount short", "လိုအပ်ငွေ")
                    : tr("Balance after purchase", "ဝယ်ယူပြီးနောက် လက်ကျန်")}
                </Label>
                <Label bold>
                  {wallet ? ks(Math.abs(wallet.balance - total)) : "—"}
                </Label>
              </View>
            </ScrollView>
          </BottomSheet>
        </>
      )}
    </Layout>
  );
}
const styles = StyleSheet.create({
  flex: { flex: 1 },
  reviewBody: { gap: 6 },
  reviewPhoto: { width: 34, height: 34, borderRadius: 7 },
  reviewBalance: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: ink.line,
    paddingTop: 7,
  },
});
