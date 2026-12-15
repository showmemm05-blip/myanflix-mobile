import { type ComponentRef, useMemo, useRef, useState } from "react";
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
import { ks } from "@/lottery/data/format";
import { ticketLabel, type Campaign } from "./api";
import { ink, Label, Photo, s, useCopy } from "./ui";

const COLUMNS = 5;
const MIN_ROWS = 4;
const ROW_HEIGHT = 47;
const SECTION_GAP = 9;
const BODY_PADDING = 10;
const BOARD_PADDING = 8;
const BOARD_BORDER = 1;
const ARROW = 44;
const GAP = 5;
const INSET = 16;

type Props = {
  campaign: Campaign;
  sold: Set<number>;
  picked: number[];
  toggle: (number: number) => void;
};

export function TicketNumberBoard({ campaign, sold, picked, toggle }: Props) {
  const tr = useCopy();
  const { first, last } = campaign;
  const [anchorIndex, setAnchorIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState("");
  const [menu, setMenu] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const rowBottom = useRef(0);
  const [menuTop, setMenuTop] = useState(0);
  const [viewport, setViewport] = useState(0);
  const [boardTop, setBoardTop] = useState<number | null>(null);
  const [legendHeight, setLegendHeight] = useState<number | null>(null);
  const rowSpace =
    boardTop === null || legendHeight === null
      ? 0
      : viewport -
        boardTop -
        2 * (BOARD_PADDING + BOARD_BORDER) -
        SECTION_GAP -
        legendHeight -
        BODY_PADDING;
  const pageSize =
    COLUMNS * Math.max(MIN_ROWS, Math.floor(rowSpace / ROW_HEIGHT));
  const matches = useMemo(() => {
    if (!search) return null;
    const result: number[] = [];
    for (let n = first; n <= last; n++) {
      if (ticketLabel(n, last).includes(search)) result.push(n);
    }
    return result;
  }, [first, last, search]);
  const count = matches?.length ?? last - first + 1;
  const pageCount = Math.ceil(count / pageSize);
  const current = Math.min(
    Math.floor(anchorIndex / pageSize),
    Math.max(0, pageCount - 1),
  );
  const at = (index: number) => (matches ? matches[index] : first + index);
  const range = (p: number) =>
    ticketLabel(at(p * pageSize), last) +
    " – " +
    ticketLabel(at(Math.min((p + 1) * pageSize, count) - 1), last);
  const numbers = Array.from(
    { length: Math.min(pageSize, count - current * pageSize) },
    (_, i) => at(current * pageSize + i),
  );
  const pages = useMemo(
    () => Array.from({ length: pageCount }, (_, i) => i),
    [pageCount],
  );

  function go(p: number) {
    setAnchorIndex(p * pageSize);
    setMenu(false);
  }
  function updateSearch(value: string) {
    setSearch(value.replace(/[^0-9]/g, ""));
    go(0);
  }
  function openMenu() {
    // Keep the list directly below the trigger, including on short screens.
    const height = Math.min(4, pageCount) * ARROW + 2;
    const bottom = rowBottom.current + GAP;
    const idealOffset = Math.max(offset.current, bottom + height - viewport);
    const target = Math.min(idealOffset, Math.max(0, bottom - ARROW - GAP));
    scroll.current?.scrollTo({ y: target, animated: false });
    setMenuTop(bottom - target);
    setMenu(true);
  }
  function arrow(next: boolean) {
    const disabled = next ? current + 1 >= pageCount : current === 0;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          next
            ? tr("Next range", "နောက်နံပါတ်အုပ်စု")
            : tr("Previous range", "ယခင်နံပါတ်အုပ်စု")
        }
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => go(current + (next ? 1 : -1))}
        style={[b.arrow, disabled && b.disabled]}
      >
        <Ionicons
          name={next ? "chevron-forward" : "chevron-back"}
          size={18}
          color={ink.white}
        />
      </Pressable>
    );
  }
  return (
    <View
      style={{ flex: 1 }}
      onLayout={(e) => setViewport(e.nativeEvent.layout.height)}
    >
      <ScrollView
        ref={scroll}
        scrollEnabled={!menu}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={(e) => {
          offset.current = e.nativeEvent.contentOffset.y;
        }}
        contentContainerStyle={b.body}
      >
        <View style={[s.inline, b.prize]}>
          <Photo c={campaign} style={b.photo} />
          <View style={{ flex: 1 }}>
            <Label bold>{campaign.name}</Label>
            <Label style={[s.small, s.muted]}>
              {ks(campaign.price)} {tr("per ticket", "တစ်စောင်လျှင်")}
            </Label>
          </View>
        </View>
        <View style={s.row}>
          <Label style={[s.title, { flexShrink: 1 }]}>
            {tr("Choose numbers", "နံပါတ်ရွေးရန်")}
          </Label>
          <View style={s.inline}>
            <Label style={[s.small, s.muted]}>
              {pageCount ? current + 1 : 0} / {pageCount}
            </Label>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr("Find ticket number", "မဲနံပါတ် ရှာရန်")}
              accessibilityState={{ expanded: searching }}
              onPress={() => {
                setSearching(!searching);
                updateSearch("");
              }}
              style={b.searchButton}
            >
              <Ionicons
                name={searching ? "close" : "search"}
                size={18}
                color={ink.gold}
              />
            </Pressable>
          </View>
        </View>
        {searching && (
          <TextInput
            autoFocus
            accessibilityLabel={tr("Find ticket number", "မဲနံပါတ် ရှာရန်")}
            value={search}
            maxLength={6}
            keyboardType="number-pad"
            placeholder={tr("Search ticket number…", "မဲနံပါတ် ရှာရန်…")}
            placeholderTextColor={ink.muted}
            onChangeText={updateSearch}
            style={b.input}
          />
        )}
        <View
          style={b.controls}
          onLayout={(e) => {
            const { y, height } = e.nativeEvent.layout;
            rowBottom.current = y + height;
          }}
        >
          {arrow(false)}
          <Pressable
            disabled={pageCount <= 1}
            accessibilityRole="button"
            accessibilityLabel={
              tr("Choose number range", "နံပါတ်အုပ်စု ရွေးရန်") +
              (pageCount ? ", " + range(current) : "")
            }
            accessibilityState={{ expanded: menu, disabled: pageCount <= 1 }}
            onPress={openMenu}
            style={b.range}
          >
            <Ionicons name="grid-outline" size={16} color={ink.gold} />
            <ThemedText
              numberOfLines={1}
              adjustsFontSizeToFit
              tabular
              weight="semibold"
              style={b.rangeText}
            >
              {pageCount ? range(current) : "—"}
            </ThemedText>
            <Ionicons
              name={menu ? "chevron-up" : "chevron-down"}
              size={16}
              color={ink.gold}
            />
          </Pressable>
          {arrow(true)}
        </View>
        <View
          style={b.board}
          onLayout={(e) => setBoardTop(e.nativeEvent.layout.y)}
        >
          {numbers.map((n, index) => {
            const taken = sold.has(n),
              selected = picked.includes(n),
              label = ticketLabel(n, last);
            return (
              <Pressable
                key={n}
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
                disabled={taken}
                onPress={() => {
                  // Keep this ticket in view when the picks tray changes height.
                  setAnchorIndex(current * pageSize + index);
                  toggle(n);
                }}
                style={b.cell}
              >
                <View
                  style={[b.circle, selected && b.selected, taken && b.sold]}
                >
                  <ThemedText
                    tabular
                    weight="semibold"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      b.digits,
                      label.length > 4 && { fontSize: 11 },
                      selected && { color: ink.bg },
                      taken && b.soldDigits,
                    ]}
                  >
                    {label}
                  </ThemedText>
                  {selected && !taken && (
                    <View style={b.check}>
                      <Ionicons name="checkmark" color={ink.gold} size={10} />
                    </View>
                  )}
                </View>
              </Pressable>
            );
          })}
          {!count && (
            <Label style={s.muted}>
              {tr("No matching number", "ကိုက်ညီသော နံပါတ်မရှိပါ")}
            </Label>
          )}
        </View>
        <View
          style={b.legend}
          onLayout={(e) => setLegendHeight(e.nativeEvent.layout.height)}
        >
          <Label style={b.legendText}>
            ○ {tr("Available", "ဝယ်ယူနိုင်")} {last - first + 1 - campaign.sold}
          </Label>
          <Label style={[b.legendText, s.gold]}>
            ✓ {tr("Selected", "ရွေးထား")} {picked.length}
          </Label>
          <Label style={b.legendText}>
            × {tr("Sold", "ရောင်းပြီး")} {campaign.sold}
          </Label>
        </View>
      </ScrollView>
      {menu && (
        <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel={tr("Close ranges", "နံပါတ်အုပ်စုများ ပိတ်ရန်")}
            onPress={() => setMenu(false)}
          />
          <View
            style={[
              b.menu,
              {
                top: menuTop,
                height: Math.min(
                  ARROW * Math.min(4, pageCount) + 2,
                  Math.max(ARROW + 2, viewport - menuTop),
                ),
              },
            ]}
          >
            <FlatList
              data={pages}
              initialNumToRender={6}
              initialScrollIndex={Math.min(current, Math.max(0, pageCount - 4))}
              keyExtractor={String}
              getItemLayout={(_, i) => ({
                index: i,
                length: ARROW,
                offset: ARROW * i,
              })}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: item === current }}
                  onPress={() => go(item)}
                  style={[b.option, item === current && b.optionOn]}
                >
                  <ThemedText
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    tabular
                    style={{
                      flex: 1,
                      color: item === current ? ink.gold : ink.white,
                    }}
                  >
                    {range(item)}
                  </ThemedText>
                  {item === current && (
                    <Ionicons name="checkmark" size={16} color={ink.gold} />
                  )}
                </Pressable>
              )}
            />
          </View>
        </View>
      )}
    </View>
  );
}

const b = StyleSheet.create({
  body: {
    paddingHorizontal: INSET,
    paddingVertical: BODY_PADDING,
    gap: SECTION_GAP,
  },
  prize: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: ink.line,
    paddingBottom: 12,
  },
  photo: { width: 61, height: 45, borderRadius: 6 },
  searchButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    backgroundColor: ink.card,
    color: ink.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: ink.line,
    minHeight: 44,
    paddingHorizontal: 12,
  },
  controls: { flexDirection: "row", alignItems: "center", gap: GAP },
  arrow: {
    height: ARROW,
    width: ARROW,
    borderRadius: ARROW / 2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: ink.line,
    backgroundColor: ink.card,
  },
  disabled: { opacity: 0.35 },
  range: {
    flex: 1,
    minWidth: 0,
    minHeight: ARROW,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: ink.edge,
    backgroundColor: "#292922",
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  rangeText: { flex: 1, textAlign: "center", color: ink.gold },
  board: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignContent: "flex-start",
    minHeight: MIN_ROWS * ROW_HEIGHT + 2 * (BOARD_PADDING + BOARD_BORDER),
    padding: BOARD_PADDING,
    borderRadius: 15,
    borderWidth: BOARD_BORDER,
    borderColor: "#393d38",
    backgroundColor: "#1c1f1e",
  },
  cell: {
    width: "20%",
    minHeight: ROW_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  circle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#50564e",
    backgroundColor: "#2d312e",
  },
  digits: {
    fontSize: 14,
    textAlign: "center",
    width: "100%",
    color: "#eee9d9",
  },
  selected: { backgroundColor: ink.gold, borderColor: ink.gold },
  sold: { backgroundColor: "transparent", borderColor: "transparent" },
  soldDigits: { color: "#91958e", textDecorationLine: "line-through" },
  check: {
    position: "absolute",
    top: -2,
    right: -2,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: ink.gold,
    backgroundColor: ink.card,
    alignItems: "center",
    justifyContent: "center",
  },
  legend: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  legendText: { fontSize: 12, color: ink.muted },
  menu: {
    position: "absolute",
    left: INSET + ARROW + GAP,
    right: INSET + ARROW + GAP,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: ink.edge,
    backgroundColor: "#262926",
    overflow: "hidden",
    elevation: 5,
  },
  option: {
    height: ARROW,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 5,
  },
  optionOn: { backgroundColor: "#39362d" },
});
