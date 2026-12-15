import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  View,
  Platform,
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
import { Action, Label, Layout, Photo, TimeLeft, ink, s, useCopy } from "./ui";
import { luckyApi, ticketLabel, type Campaign } from "./api";
import { MyTicketRow } from "./MyTicketRow";

type Props = NativeStackScreenProps<RootStackParamList, "LuckyDraw">;

function DrawCard({
  c,
  open,
  featured = false,
}: {
  c: Campaign;
  open: () => void;
  featured?: boolean;
}) {
  const tr = useCopy();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={tr("View prize details", "ဆုအသေးစိတ် ကြည့်ရန်")}
      onPress={open}
      style={({ pressed }) => [
        art.productCard,
        featured && art.fullWidth,
        pressed && art.pressed,
      ]}
    >
      <Image
        source={{ uri: c.pictureUrl }}
        resizeMode="cover"
        accessible={false}
        style={[art.poster, featured && art.widePoster]}
      />
      <View style={art.cardFooter}>
        <View style={art.cardText}>
          <ThemedText
            weight="semibold"
            numberOfLines={2}
            style={featured ? art.featureName : art.name}
          >
            {c.name}
          </ThemedText>
          <Label style={art.price}>
            {ks(c.price)}{" "}
            <Label style={art.caption}>/ {tr("ticket", "စောင်")}</Label>
          </Label>
        </View>
        {featured && (
          <View style={art.arrow}>
            <Ionicons name="arrow-forward" color={ink.gold} size={15} />
          </View>
        )}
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
  const quantity = c.last - c.first + 1;
  return (
    <BottomSheet
      visible
      showClose
      title={tr("Prize details", "ဆုအသေးစိတ်")}
      onClose={close}
      footer={
        <Action
          label={tr("Choose numbers", "နံပါတ်ရွေးရန်")}
          disabled={c.status !== "active" || c.sold >= quantity}
          onPress={choose}
        />
      }
    >
      <ScrollView contentContainerStyle={art.sheetBody}>
        <ThemedText variant="section" accessibilityRole="header">
          {c.name}
        </ThemedText>
        {!!c.description && <Label style={s.muted}>{c.description}</Label>}
        <View style={art.infoRow}>
          <Label style={s.muted}>{tr("Per ticket", "တစ်စောင်လျှင်")}</Label>
          <Label bold>{ks(c.price)}</Label>
        </View>
        <View style={art.infoRow}>
          <Label style={s.muted}>{tr("Available", "ကျန်ရှိ")}</Label>
          <Label bold>
            {(quantity - c.sold).toLocaleString()} / {quantity.toLocaleString()}
          </Label>
        </View>
        <TimeLeft end={c.endsAt} offset={offset} style={s.gold} />
      </ScrollView>
    </BottomSheet>
  );
}
function OwnedCard({
  c,
  open,
  offset,
}: {
  c: Campaign;
  open: () => void;
  offset: number;
}) {
  const tr = useCopy();
  const owned = c.owned ?? [];
  const [expanded, setExpanded] = useState(false);
  const won = c.winningNumber !== null && owned.includes(c.winningNumber);
  return (
    <Pressable accessibilityRole="button" onPress={open} style={s.card}>
      <View style={s.inline}>
        <Photo c={c} />
        <View style={{ flex: 1, gap: 4 }}>
          <Label bold>{c.name}</Label>
          <Label style={won ? s.gold : s.muted}>
            {won
              ? tr("🏆 You won!", "🏆 သင် ဆုရရှိပါပြီ")
              : c.status === "announced"
                ? tr("Winner announced", "ဆုရှင် ကြေညာပြီး")
                : c.status === "ended"
                  ? tr(
                      "Ended · Awaiting result",
                      "ပြီးဆုံးပြီ · ရလဒ်စောင့်နေသည်",
                    )
                  : tr("Live draw", "မဲရောင်းချနေသည်")}
          </Label>
          {c.status === "active" && <TimeLeft end={c.endsAt} offset={offset} />}
        </View>
      </View>
      <View style={[s.inline, { flexWrap: "wrap" }]}>
        {owned.slice(0, expanded ? owned.length : 8).map((n) => (
          <View key={n} style={[s.tag, { backgroundColor: "#e7ddc7" }]}>
            <Label bold style={{ color: "#1D1830" }}>
              #{ticketLabel(n, c.last)}
            </Label>
          </View>
        ))}
        {owned.length > 8 && (
          <Pressable
            accessibilityRole="button"
            onPress={(e) => {
              e.stopPropagation();
              setExpanded(!expanded);
            }}
          >
            <Label style={s.gold}>
              {expanded
                ? tr("Show less", "အနည်းငယ်သာ ကြည့်ရန်")
                : "+" + (owned.length - 8)}
            </Label>
          </Pressable>
        )}
      </View>
      {c.winningNumber !== null && (
        <View>
          <Label style={s.small}>{tr("Winning ticket", "ဆုရနံပါတ်")}</Label>
          <Label bold style={[s.gold, { fontSize: 32, lineHeight: 46 }]}>
            #{ticketLabel(c.winningNumber, c.last)}
          </Label>
        </View>
      )}
      {c.drawnAt && (
        <Label style={[s.small, s.muted]}>
          {new Date(c.drawnAt).toLocaleString(undefined, {
            timeZone: "Asia/Yangon",
          })}{" "}
          MMT
        </Label>
      )}
    </Pressable>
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
  const grid = scope === "active";
  const inProgress = mine ? rows.filter((c) => c.status !== "announced") : [];
  const displayed = mine
    ? [...inProgress, ...rows.filter((c) => c.status === "announced")]
    : grid
      ? rows.slice(1)
      : rows;
  const featured = grid ? rows[0] : undefined;
  const detail =
    grid && detailId ? rows.find((row) => row.id === detailId) : undefined;
  const offset = list.data
    ? Date.parse(list.data.pages[0].serverTime) - list.dataUpdatedAt
    : 0;
  const open = (c: Campaign) =>
    navigation.navigate("LuckyNumbers", { id: c.id });
  return (
    <Layout back={() => navigation.goBack()}>
      <FlatList
        contentContainerStyle={[s.body, mine && { gap: 0 }]}
        data={displayed}
        numColumns={grid ? 2 : 1}
        columnWrapperStyle={grid ? art.gridRow : undefined}
        key={scope}
        keyExtractor={(r) => r.id}
        ListHeaderComponent={
          <View style={{ gap: 16 }}>
            <View style={s.tabTrack}>
              {(["active", "mine"] as const).map((key) => {
                const active = mine === (key === "mine");
                return (
                  <Pressable
                    key={key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      setHistory(false);
                      navigation.setParams({ tab: key });
                    }}
                    style={[s.tab, active && s.tabOn]}
                  >
                    <Label bold={active} style={active ? s.gold : s.muted}>
                      {key === "active"
                        ? tr("Active Draws", "လက်ရှိ ကံစမ်းမဲများ")
                        : tr("My Tickets", "ကျွန်ုပ်၏ မဲလက်မှတ်များ")}
                    </Label>
                  </Pressable>
                );
              })}
            </View>
            {featured && (
              <DrawCard
                c={featured}
                featured
                open={() => setDetailId(featured.id)}
              />
            )}
            {history && !mine && (
              <Label style={s.title}>
                {tr("Past draws", "ပြီးခဲ့သော မဲပွဲများ")}
              </Label>
            )}
            {list.isPending && <ActivityIndicator color={ink.gold} />}
            {list.isError && (
              <Action
                secondary
                label={tr(
                  "Couldn’t load draws · Retry",
                  "မဲပွဲများ ပြန်တင်ရန်",
                )}
                onPress={() => void list.refetch()}
              />
            )}
            {list.isSuccess && !rows.length && (
              <Label style={s.muted}>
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
          if (mine) {
            const result = item.status === "announced";
            const first = index === 0 || index === inProgress.length;
            const last =
              index === inProgress.length - 1 || index === displayed.length - 1;
            return (
              <View>
                {first && (
                  <ThemedText
                    accessibilityRole="header"
                    variant="section"
                    style={art.sectionTitle}
                  >
                    {result
                      ? tr("Results", "ရလဒ်များ")
                      : tr("In progress", "လက်ရှိ မဲပွဲများ")}
                  </ThemedText>
                )}
                <MyTicketRow
                  campaign={item}
                  offset={offset}
                  first={first}
                  last={last}
                  open={() => open(item)}
                />
              </View>
            );
          }
          return grid ? (
            <DrawCard c={item} open={() => setDetailId(item.id)} />
          ) : (
            <OwnedCard c={item} offset={offset} open={() => open(item)} />
          );
        }}
        ListFooterComponent={
          <View
            style={{ gap: 10, marginTop: mine && list.hasNextPage ? 14 : 0 }}
          >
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
                style={{ paddingVertical: 12 }}
                onPress={() => setHistory(!history)}
              >
                <Label style={s.gold}>
                  {history
                    ? tr("Back to active draws", "လက်ရှိမဲပွဲများသို့")
                    : tr(
                        "Past draws & results",
                        "ပြီးခဲ့သော မဲပွဲများနှင့် ရလဒ်များ",
                      )}
                </Label>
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
  sectionTitle: { marginTop: 20, marginBottom: 8 },
  gridRow: { justifyContent: "space-between", alignItems: "stretch" },
  pressed: { opacity: 0.82 },
  productCard: {
    width: "48.5%",
    backgroundColor: "#242424",
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#494641",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.24,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
      },
      android: { elevation: 4 },
    }),
  },
  poster: {
    width: "100%",
    aspectRatio: 1.65,
    backgroundColor: "#151316",
    borderTopLeftRadius: 17,
    borderTopRightRadius: 17,
  },
  fullWidth: { width: "100%" },
  widePoster: { aspectRatio: 2.5 },
  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  cardText: { flex: 1, gap: 2 },
  name: { fontSize: 15, lineHeight: 21, color: ink.white },
  featureName: { fontSize: 20, lineHeight: 27, color: ink.white },
  caption: { fontSize: 12, lineHeight: 18, color: ink.muted },
  price: { fontSize: 13, lineHeight: 19, color: ink.gold },
  arrow: {
    alignItems: "center",
    justifyContent: "center",
    width: 28,
    height: 28,
    borderWidth: 1,
    borderColor: "#675b45",
    borderRadius: 14,
  },
  sheetBody: { gap: 14, paddingVertical: 12 },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
});
