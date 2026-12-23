import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  View,
  StyleSheet,
} from "react-native";
import { useIsFocused } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useInfiniteQuery } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { ThemedText } from "@/components/ui/ThemedText";
import type { RootStackParamList } from "@/navigation/types";
import { useAuthStore } from "@/store/authStore";
import { ks } from "@/lottery/data/format";
import {
  Action,
  DrawStats,
  Label,
  Layout,
  Overline,
  Photo,
  TimeLeft,
  ink,
  s,
  useCopy,
} from "./ui";
import { luckyApi, type Campaign } from "./api";
import { isWinner, MyTicketRow } from "./MyTicketRow";

type Props = NativeStackScreenProps<RootStackParamList, "LuckyDraw">;

/** Why a draw cannot be bought right now, or null when it can. */
function useClosedReason() {
  const tr = useCopy();
  return (c: Campaign) =>
    c.sold >= c.last - c.first + 1
      ? tr("Sold out", "ရောင်းကုန်ပြီ")
      : c.status !== "active"
        ? tr("Sales ended", "ရောင်းချချိန် ပြီးဆုံးပါပြီ")
        : null;
}

function FeaturedCard({
  c,
  offset,
  details,
  choose,
}: {
  c: Campaign;
  offset: number;
  details: () => void;
  choose: () => void;
}) {
  const tr = useCopy();
  const closed = useClosedReason()(c);
  return (
    <View style={art.featured}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={c.name}
        accessibilityHint={tr("View prize details", "ဆုအသေးစိတ် ကြည့်ရန်")}
        onPress={details}
        style={({ pressed }) => pressed && s.pressed}
      >
        <Image
          source={{ uri: c.pictureUrl }}
          resizeMode="cover"
          accessible={false}
          style={art.hero}
        />
        <View style={art.featuredTitle}>
          <Overline gold>{tr("Featured draw", "အထူး ကံစမ်းမဲ")}</Overline>
          <Label bold numberOfLines={2} style={art.featuredName}>
            {c.name}
          </Label>
        </View>
      </Pressable>
      <View style={art.featuredFoot}>
        <DrawStats c={c} offset={offset} />
        <Action
          label={closed ?? tr("Choose numbers", "နံပါတ်ရွေးရန်")}
          disabled={closed !== null}
          onPress={choose}
        />
      </View>
    </View>
  );
}
function DrawRow({
  c,
  offset,
  open,
}: {
  c: Campaign;
  offset: number;
  open: () => void;
}) {
  const tr = useCopy();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={tr("View prize details", "ဆုအသေးစိတ် ကြည့်ရန်")}
      onPress={open}
      style={({ pressed }) => [art.row, pressed && s.pressed]}
    >
      <Photo c={c} />
      <View style={art.rowText}>
        <Label weight="semibold" numberOfLines={2} style={art.rowName}>
          {c.name}
        </Label>
        <TimeLeft end={c.endsAt} offset={offset} style={art.rowMeta} />
      </View>
      <View style={art.rowPriceBox}>
        <Label bold tabular style={art.rowPrice}>
          {ks(c.price)}
        </Label>
        <Label style={art.rowMeta}>{tr("per ticket", "တစ်စောင်လျှင်")}</Label>
      </View>
    </Pressable>
  );
}
function PrizeDetails({
  c,
  offset,
  close,
  choose,
}: {
  c: Campaign;
  offset: number;
  close: () => void;
  choose: () => void;
}) {
  const tr = useCopy();
  const closed = useClosedReason()(c);
  return (
    <BottomSheet
      visible
      showClose
      title={tr("Prize details", "ဆုအသေးစိတ်")}
      onClose={close}
      footer={
        <Action
          label={closed ?? tr("Choose numbers", "နံပါတ်ရွေးရန်")}
          disabled={closed !== null}
          onPress={choose}
        />
      }
    >
      <ScrollView contentContainerStyle={art.sheetBody}>
        <ThemedText variant="section" accessibilityRole="header">
          {c.name}
        </ThemedText>
        {!!c.description && <Label style={s.muted}>{c.description}</Label>}
        <DrawStats c={c} offset={offset} boxed />
      </ScrollView>
    </BottomSheet>
  );
}
export function LuckyDrawScreen({ navigation, route }: Props) {
  const tr = useCopy();
  const mine = route.params?.tab === "mine";
  const focused = useIsFocused();
  const user = useAuthStore((st) => st.user?.id);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [history, setHistory] = useState(false);
  const scope = mine ? "mine" : history ? "results" : "active";
  const list = useInfiniteQuery({
    queryKey: ["lucky-draw", user, scope],
    queryFn: ({ pageParam, signal }) => luckyApi.list(scope, pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: (p, all) => (p.more ? all.length + 1 : undefined),
    enabled: focused,
    refetchInterval: focused ? 15000 : false,
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const open = (c: Campaign) =>
    navigation.navigate("LuckyNumbers", { id: c.id });
  const offset = list.data
    ? Date.parse(list.data.pages[0].serverTime) - list.dataUpdatedAt
    : 0;

  const active = scope === "active";
  const featured = active ? rows[0] : undefined;
  // My Tickets reads wins first, then draws still open, then finished ones.
  const group = (c: Campaign) =>
    isWinner(c) ? "won" : c.status !== "announced" ? "open" : "past";
  const displayed = mine
    ? ["won", "open", "past"].flatMap((g) => rows.filter((c) => group(c) === g))
    : active
      ? rows.slice(1)
      : rows;
  const detail =
    active && detailId ? rows.find((row) => row.id === detailId) : undefined;

  return (
    <Layout back={() => navigation.goBack()}>
      <FlatList
        contentContainerStyle={art.list}
        data={displayed}
        key={scope}
        keyExtractor={(r) => r.id}
        ListHeaderComponent={
          <View>
            <View style={art.tabs}>
              {(["active", "mine"] as const).map((key) => {
                const selected = mine === (key === "mine");
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      setHistory(false);
                      navigation.setParams({ tab: key });
                    }}
                    style={[art.tab, selected && art.tabOn]}
                  >
                    <Label
                      weight={selected ? "bold" : "medium"}
                      style={[art.tabText, selected ? s.gold : s.muted]}
                    >
                      {key === "active"
                        ? tr("Active Draws", "လက်ရှိ ကံစမ်းမဲများ")
                        : tr("My Tickets", "ကျွန်ုပ်၏ မဲလက်မှတ်များ")}
                    </Label>
                  </Pressable>
                );
              })}
            </View>
            {featured && (
              <FeaturedCard
                c={featured}
                offset={offset}
                details={() => setDetailId(featured.id)}
                choose={() => open(featured)}
              />
            )}
            {active && displayed.length > 0 && (
              <Overline style={art.section}>
                {tr("Open draws", "ဖွင့်ထားသော မဲပွဲများ")}
              </Overline>
            )}
            {scope === "results" && (
              <Overline style={art.section}>
                {tr("Past draws", "ပြီးခဲ့သော မဲပွဲများ")}
              </Overline>
            )}
            {list.isPending && (
              <ActivityIndicator color={ink.gold} style={art.state} />
            )}
            {list.isError && (
              <View style={art.state}>
                <Action
                  secondary
                  label={tr(
                    "Couldn’t load draws · Retry",
                    "မဲပွဲများ ပြန်တင်ရန်",
                  )}
                  onPress={() => void list.refetch()}
                />
              </View>
            )}
            {list.isSuccess && !rows.length && (
              <Label style={[s.muted, art.state]}>
                {mine
                  ? tr(
                      "Your purchased tickets will appear here.",
                      "ဝယ်ယူထားသော မဲလက်မှတ်များကို ဤနေရာတွင် ကြည့်နိုင်ပါသည်။",
                    )
                  : history
                    ? tr("No past draws yet.", "ပြီးခဲ့သော မဲပွဲမရှိသေးပါ။")
                    : tr(
                        "No active draws right now.",
                        "လက်ရှိ ကံစမ်းမဲပွဲ မရှိသေးပါ။",
                      )}
              </Label>
            )}
          </View>
        }
        renderItem={({ item, index }) => {
          if (active) {
            return (
              <DrawRow
                c={item}
                offset={offset}
                open={() => setDetailId(item.id)}
              />
            );
          }
          const starts =
            mine &&
            group(item) !== "won" &&
            (index === 0 || group(displayed[index - 1]) !== group(item));
          return (
            <View>
              {starts && (
                <Overline style={art.section}>
                  {group(item) === "open"
                    ? tr("Active tickets", "လက်ရှိ မဲလက်မှတ်များ")
                    : tr("Past draws", "ပြီးခဲ့သော မဲပွဲများ")}
                </Overline>
              )}
              <MyTicketRow
                campaign={item}
                offset={offset}
                open={() => open(item)}
              />
            </View>
          );
        }}
        ListFooterComponent={
          <View style={art.footer}>
            {list.hasNextPage ? (
              <Action
                secondary
                label={tr("More draws", "ထပ်ကြည့်ရန်")}
                disabled={list.isFetchingNextPage}
                onPress={() => void list.fetchNextPage()}
              />
            ) : null}
            {!mine && (
              <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [art.history, pressed && s.pressed]}
                onPress={() => setHistory(!history)}
              >
                <Label weight="semibold" style={art.historyText}>
                  {history
                    ? tr("Back to active draws", "လက်ရှိမဲပွဲများသို့")
                    : tr(
                        "Past draws & results",
                        "ပြီးခဲ့သော မဲပွဲများနှင့် ရလဒ်များ",
                      )}
                </Label>
                <Ionicons name="chevron-forward" size={16} color={ink.gold} />
              </Pressable>
            )}
          </View>
        }
      />
      {detail && (
        <PrizeDetails
          c={detail}
          offset={offset}
          close={() => setDetailId(null)}
          choose={() => {
            setDetailId(null);
            open(detail);
          }}
        />
      )}
    </Layout>
  );
}

const art = StyleSheet.create({
  list: { paddingHorizontal: 16, paddingBottom: 28 },
  tabs: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: ink.line,
  },
  tab: {
    flex: 1,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabOn: { borderBottomColor: ink.gold },
  tabText: { fontSize: 14, textAlign: "center" },
  featured: {
    marginTop: 16,
    borderWidth: 1,
    borderColor: ink.edge,
    borderRadius: 12,
    backgroundColor: ink.card,
    overflow: "hidden",
  },
  hero: { width: "100%", aspectRatio: 2.2, backgroundColor: ink.bg },
  featuredTitle: { paddingHorizontal: 16, paddingTop: 14 },
  featuredName: { fontSize: 21 },
  featuredFoot: { padding: 16, paddingTop: 12, gap: 14 },
  section: { marginTop: 20, marginBottom: 2 },
  state: { marginTop: 20 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 74,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: ink.line,
  },
  rowText: { flex: 1, minWidth: 0 },
  rowName: { fontSize: 14 },
  rowMeta: { fontSize: 12, color: ink.muted },
  rowPriceBox: { alignItems: "flex-end" },
  rowPrice: { fontSize: 14, color: ink.gold },
  footer: { gap: 8, marginTop: 8 },
  history: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  historyText: { flex: 1, fontSize: 13, color: ink.gold },
  sheetBody: { gap: 14, paddingVertical: 12 },
});
