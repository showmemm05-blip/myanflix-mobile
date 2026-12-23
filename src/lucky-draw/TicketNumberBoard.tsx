import { useMemo, useRef, useState, type ComponentRef } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ThemedText } from "@/components/ui/ThemedText";
import { theme } from "@/theme";
import { ticketLabel, type Campaign } from "./api";
import { DrawStats, ink, Label, s, useCopy } from "./ui";

const COLUMNS = 5;
/** Numbers shown under one range tab. */
const RANGE = 100;
/** Tab width once there are too many ranges to share the screen. */
const TAB_WIDTH = 78;
/** The most tickets one purchase may hold. */
const MOST_PER_PURCHASE = 100;

type Props = {
  campaign: Campaign;
  offset: number;
  sold: Set<number>;
  picked: number[];
  toggle: (number: number) => void;
};

export function TicketNumberBoard({
  campaign,
  offset,
  sold,
  picked,
  toggle,
}: Props) {
  const tr = useCopy();
  const { first, last } = campaign;
  const [range, setRange] = useState(0);
  const [search, setSearch] = useState("");
  const tabs = useRef<ComponentRef<typeof ScrollView>>(null);
  const grid = useRef<FlatList<number>>(null);
  const ranges = Math.ceil((last - first + 1) / RANGE);
  const current = Math.min(range, ranges - 1);
  const numbers = useMemo(() => {
    const result: number[] = [];
    const start = search ? first : first + current * RANGE;
    const end = search ? last : Math.min(last, start + RANGE - 1);
    for (let n = start; n <= end; n++) {
      if (!search || ticketLabel(n, last).includes(search)) result.push(n);
    }
    return result;
  }, [first, last, search, current]);

  function show(index: number) {
    setRange(index);
    setSearch("");
    tabs.current?.scrollTo({ x: Math.max(0, (index - 1) * TAB_WIDTH) });
    grid.current?.scrollToOffset({ offset: 0, animated: false });
  }
  /** Adds one number at random from those still for sale. */
  function surprise() {
    const taken = new Set(picked);
    const free: number[] = [];
    for (let n = first; n <= last; n++) {
      if (!sold.has(n) && !taken.has(n)) free.push(n);
    }
    if (!free.length) return;
    const n = free[Math.floor(Math.random() * free.length)];
    toggle(n);
    show(Math.floor((n - first) / RANGE));
  }
  const full = picked.length >= MOST_PER_PURCHASE;

  const header = (
    <View style={b.header}>
      <DrawStats c={campaign} offset={offset} boxed />
      {ranges > 1 && (
        <ScrollView
          ref={tabs}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={b.tabs}
          contentContainerStyle={b.tabRow}
        >
          {Array.from({ length: ranges }, (_, index) => {
            const start = first + index * RANGE;
            const text = start + "–" + Math.min(last, start + RANGE - 1);
            const selected = !search && index === current;
            return (
              <Pressable
                key={index}
                accessibilityRole="tab"
                accessibilityLabel={
                  tr("Number range ", "နံပါတ်အုပ်စု ") + text
                }
                accessibilityState={{ selected }}
                onPress={() => show(index)}
                style={[
                  b.tab,
                  ranges > 5 ? b.tabFixed : b.tabShared,
                  selected && b.tabOn,
                ]}
              >
                <Label
                  bold
                  tabular
                  numberOfLines={1}
                  style={[b.tabText, selected && s.gold]}
                >
                  {text}
                </Label>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      <View style={b.tools}>
        <View style={b.search}>
          <Ionicons name="search" size={16} color={ink.muted} />
          <TextInput
            accessibilityLabel={tr("Find ticket number", "မဲနံပါတ် ရှာရန်")}
            value={search}
            maxLength={6}
            keyboardType="number-pad"
            placeholder={tr("Find a number", "နံပါတ် ရှာရန်")}
            placeholderTextColor={ink.muted}
            onChangeText={(value) => setSearch(value.replace(/[^0-9]/g, ""))}
            style={b.input}
          />
          {!!search && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr("Clear search", "ရှာဖွေမှု ဖျက်ရန်")}
              hitSlop={10}
              onPress={() => setSearch("")}
            >
              <Ionicons name="close-circle" size={17} color={ink.muted} />
            </Pressable>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityHint={tr(
            "Adds a random available number",
            "ရနိုင်သော နံပါတ်တစ်ခုကို ကျပန်းရွေးပေးသည်",
          )}
          accessibilityState={{ disabled: full }}
          disabled={full}
          onPress={surprise}
          style={({ pressed }) => [
            b.surprise,
            full && b.disabled,
            pressed && s.pressed,
          ]}
        >
          <Label bold style={b.surpriseText}>
            {tr("Pick for me", "ကျပန်းရွေးရန်")}
          </Label>
        </Pressable>
      </View>
    </View>
  );

  return (
    <FlatList
      ref={grid}
      style={{ flex: 1 }}
      data={numbers}
      extraData={[picked, sold]}
      numColumns={COLUMNS}
      keyExtractor={String}
      initialNumToRender={45}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={b.body}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <Label style={[s.muted, b.empty]}>
          {tr("No matching number", "ကိုက်ညီသော နံပါတ်မရှိပါ")}
        </Label>
      }
      ListFooterComponent={
        <View style={b.legend}>
          <View style={b.key}>
            <View style={b.swatch} />
            <Label style={b.legendText}>
              {tr("Available", "ဝယ်ယူနိုင်")}
            </Label>
          </View>
          <View style={b.key}>
            <View style={[b.swatch, b.swatchOn]} />
            <Label style={b.legendText}>{tr("Selected", "ရွေးထား")}</Label>
          </View>
          <View style={b.key}>
            <Label style={[b.legendText, b.struck]}>000</Label>
            <Label style={b.legendText}>{tr("Sold", "ရောင်းပြီး")}</Label>
          </View>
        </View>
      }
      renderItem={({ item }) => {
        const taken = sold.has(item),
          selected = picked.includes(item),
          label = ticketLabel(item, last);
        return (
          <View style={b.cell}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel={
                label +
                " " +
                (taken
                  ? tr("Sold", "ရောင်းပြီး")
                  : selected
                    ? tr("Selected", "ရွေးထားသည်")
                    : tr("Available", "ဝယ်ယူနိုင်သည်"))
              }
              accessibilityState={{ checked: selected, disabled: taken }}
              // A sold number that is already picked stays pressable to remove.
              disabled={taken && !selected}
              onPress={() => toggle(item)}
              style={({ pressed }) => [
                b.number,
                selected && b.selected,
                taken && !selected && b.sold,
                pressed && s.pressed,
              ]}
            >
              <ThemedText
                tabular
                weight="semibold"
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[
                  b.digits,
                  selected && { color: ink.onGold },
                  taken && !selected && b.soldDigits,
                ]}
              >
                {label}
              </ThemedText>
            </Pressable>
          </View>
        );
      }}
    />
  );
}

const b = StyleSheet.create({
  // Cells carry 4pt of padding each, so the sides are 4pt short of 16.
  body: { paddingHorizontal: 12, paddingBottom: 12 },
  header: { paddingHorizontal: 4, paddingBottom: 8, gap: 10 },
  tabs: { borderBottomWidth: 1, borderBottomColor: ink.line },
  tabRow: { flexGrow: 1 },
  tab: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabShared: { flexGrow: 1, flexBasis: 0 },
  tabFixed: { width: TAB_WIDTH },
  tabOn: { borderBottomColor: ink.gold },
  tabText: { fontSize: 12, color: ink.muted },
  tools: { flexDirection: "row", alignItems: "center", gap: 8 },
  search: {
    flex: 1,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: ink.line,
    borderRadius: 10,
  },
  input: {
    flex: 1,
    padding: 0,
    color: ink.white,
    fontSize: 14,
    fontFamily: theme.font.regular,
  },
  surprise: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: ink.gold,
    borderRadius: 10,
  },
  surpriseText: { fontSize: 13, color: ink.gold },
  disabled: { opacity: 0.45 },
  cell: { width: "20%", padding: 4 },
  number: {
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: ink.box,
    borderRadius: 8,
  },
  selected: { backgroundColor: ink.gold, borderColor: ink.gold },
  sold: { borderColor: "transparent" },
  digits: {
    width: "100%",
    fontSize: 14,
    textAlign: "center",
    color: ink.white,
  },
  soldDigits: { color: ink.faint, textDecorationLine: "line-through" },
  empty: { paddingHorizontal: 4, paddingVertical: 12 },
  legend: {
    flexDirection: "row",
    justifyContent: "center",
    flexWrap: "wrap",
    columnGap: 18,
    paddingTop: 10,
  },
  key: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: ink.faint,
  },
  swatchOn: { backgroundColor: ink.gold, borderColor: ink.gold },
  legendText: { fontSize: 11, color: ink.muted },
  struck: { textDecorationLine: "line-through" },
});
