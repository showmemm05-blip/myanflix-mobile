import { useEffect, useState, type ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  Image,
  type TextStyle,
  type ViewStyle,
  type ImageStyle,
  type StyleProp,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ThemedText, type ThemedTextWeight } from "@/components/ui/ThemedText";
import { useWallet } from "@/hooks/useWallet";
import { ks } from "@/lottery/data/format";
import { useLanguage } from "@/localization/LanguageProvider";
import type { Campaign } from "./api";

/**
 * Lucky Draw's own look, "Classic gold": warm near-black, one soft gold, thin
 * rules. The rest of the app stays crimson; only the screens in this folder
 * use these colours.
 */
export const ink = {
  bg: "#0C0B09",
  card: "#161410",
  line: "#2E2A20",
  box: "#3A3427",
  edge: "rgba(216,178,92,0.38)",
  gold: "#D8B25C",
  goldSoft: "rgba(216,178,92,0.12)",
  onGold: "#1A1405",
  white: "#F4F1E9",
  muted: "#A8A294",
  faint: "#888172",
};
export function useCopy() {
  const { language } = useLanguage();
  return (en: string, mm: string) => (language === "mm" ? mm : en);
}

const MYANMAR_SCRIPT = /[\u1000-\u109F\uA9E0-\uA9FF\uAA60-\uAA7F]/;

export function Label({
  children,
  style,
  bold = false,
  weight,
  tabular,
  numberOfLines,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  bold?: boolean;
  weight?: ThemedTextWeight;
  tabular?: boolean;
  numberOfLines?: number;
}) {
  const flat = StyleSheet.flatten([s.text, style]);
  // Myanmar stacks marks above and below, so it needs taller lines than Latin.
  const myanmar = [children]
    .flat()
    .some((c) => typeof c === "string" && MYANMAR_SCRIPT.test(c));
  return (
    <ThemedText
      weight={weight ?? (bold ? "bold" : "regular")}
      tabular={tabular}
      numberOfLines={numberOfLines}
      style={[
        { lineHeight: Math.ceil((flat?.fontSize ?? 15) * (myanmar ? 1.7 : 1.45)) },
        flat,
      ]}
    >
      {children}
    </ThemedText>
  );
}
/** The small spaced heading above a section. */
export function Overline({
  children,
  gold = false,
  style,
}: {
  children: string;
  gold?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Label bold style={[s.overline, gold && s.gold, style]}>
      {children}
    </Label>
  );
}
export function Action({
  label,
  onPress,
  disabled = false,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.action,
        secondary ? s.actionSecondary : s.actionPrimary,
        { opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
      ]}
    >
      <Label
        bold
        style={{
          color: secondary ? ink.gold : ink.onGold,
          textAlign: "center",
        }}
      >
        {label}
      </Label>
    </Pressable>
  );
}
export function Layout({
  back,
  title,
  subtitle,
  children,
}: {
  back: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
}) {
  const balance = useWallet().data?.balance;
  const { t } = useLanguage();
  const tr = useCopy();
  return (
    <SafeAreaView style={s.root}>
      <StatusBar style="light" />
      <View style={s.header}>
        <Pressable
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel={t.common.back}
          style={({ pressed }) => [s.back, pressed && s.pressed]}
        >
          <Ionicons name="chevron-back" size={18} color={ink.white} />
        </Pressable>
        <View style={s.headerText}>
          <ThemedText
            accessibilityRole="header"
            variant="compactTitle"
            weight="bold"
            numberOfLines={1}
            style={{ color: ink.white }}
          >
            {title ?? t.lottery.luckyDraw}
          </ThemedText>
          {!!subtitle && (
            <Label numberOfLines={1} style={s.subtitle}>
              {subtitle}
            </Label>
          )}
        </View>
        <View style={s.balance}>
          <Overline gold>{tr("Balance", "လက်ကျန်ငွေ")}</Overline>
          <Label bold tabular style={s.balanceValue}>
            {balance === undefined ? "—" : ks(balance)}
          </Label>
        </View>
      </View>
      {children}
    </SafeAreaView>
  );
}
export function Photo({
  c,
  style,
}: {
  c: Campaign;
  style?: StyleProp<ImageStyle>;
}) {
  return (
    <Image
      source={{ uri: c.pictureUrl }}
      resizeMode="cover"
      style={[s.photo, style]}
      accessibilityLabel={c.name}
    />
  );
}
/** How long sales stay open, refreshed while the screen is up. */
export function useTimeLeft(end: string, offset = 0) {
  const tr = useCopy();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const mins = Math.max(0, Math.ceil((Date.parse(end) - now - offset) / 60000));
  const d = Math.floor(mins / 1440),
    h = Math.floor(mins / 60) % 24;
  const duration = d
    ? d + tr("d ", "ရက် ") + h + tr("h", "နာရီ")
    : h + tr("h ", "နာရီ ") + (mins % 60) + tr("m", "မိနစ်");
  return { ended: !mins, duration };
}
export function TimeLeft({
  end,
  offset = 0,
  style,
}: {
  end: string;
  offset?: number;
  style?: StyleProp<TextStyle>;
}) {
  const tr = useCopy();
  const { ended, duration } = useTimeLeft(end, offset);
  return (
    <Label style={[s.small, style]}>
      {ended
        ? tr("Sales ended", "ရောင်းချချိန် ပြီးဆုံးပါပြီ")
        : tr("Ends in ", "ကျန်ချိန် ") + duration}
    </Label>
  );
}
/** Ticket price, tickets left and time left, side by side. */
export function DrawStats({
  c,
  offset,
  boxed = false,
}: {
  c: Campaign;
  offset: number;
  boxed?: boolean;
}) {
  const tr = useCopy();
  const { ended, duration } = useTimeLeft(c.endsAt, offset);
  const total = c.last - c.first + 1;
  const items = [
    {
      label: tr("Ticket price", "လက်မှတ်ဈေး"),
      value: ks(c.price),
      color: ink.gold,
    },
    {
      label: tr("Tickets left", "ကျန်လက်မှတ်"),
      value:
        Math.max(0, total - c.sold).toLocaleString() +
        " / " +
        total.toLocaleString(),
      color: ink.white,
    },
    {
      label: tr("Ends in", "ကျန်ချိန်"),
      value: ended ? tr("Ended", "ပြီးဆုံး") : duration,
      color: ink.white,
    },
  ];
  return (
    <View style={[s.stats, boxed && s.statsBoxed]}>
      {items.map((item, index) => (
        <View
          key={item.label}
          accessible
          style={[
            s.stat,
            index > 0 && s.statRule,
            boxed ? s.statCentered : index > 0 && s.statInset,
          ]}
        >
          <Label style={[s.statLabel, boxed && s.centeredText]}>
            {item.label}
          </Label>
          <Label
            bold
            tabular
            style={[
              s.statValue,
              { color: item.color },
              boxed && s.centeredText,
            ]}
          >
            {item.value}
          </Label>
        </View>
      ))}
    </View>
  );
}
/** The double gold rule around a winning number. */
export function GoldFrame({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[s.frame, style]}>
      <View style={s.frameInner}>{children}</View>
    </View>
  );
}
export function Ticket({
  text,
  faded = false,
}: {
  text: string;
  faded?: boolean;
}) {
  return (
    <View style={[s.ticket, faded && s.ticketFaded]}>
      <Label bold tabular style={[s.ticketText, faded && s.faint]}>
        {text}
      </Label>
    </View>
  );
}
/** A chosen number that can be taken out again. */
export function RemoveTicket({
  text,
  label,
  sold = false,
  disabled = false,
  onPress,
}: {
  text: string;
  label: string;
  sold?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [s.remove, pressed && s.pressed]}
    >
      <Label bold tabular style={[s.ticketText, sold && s.soldText]}>
        {text}
      </Label>
      <Ionicons name="close" size={13} color={ink.white} />
    </Pressable>
  );
}
export function drawnLabel(drawnAt: string) {
  return (
    new Date(drawnAt).toLocaleString(undefined, {
      timeZone: "Asia/Yangon",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }) + " MMT"
  );
}
export const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: ink.bg },
  header: {
    minHeight: 64,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: ink.line,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1, minWidth: 0 },
  subtitle: { fontSize: 12, color: ink.muted },
  balance: { alignItems: "flex-end" },
  balanceValue: { fontSize: 14 },
  text: { fontSize: 15, color: ink.white },
  overline: {
    fontSize: 11,
    letterSpacing: 1.4,
    textTransform: "uppercase",
    color: ink.muted,
  },
  gold: { color: ink.gold },
  muted: { color: ink.muted },
  faint: { color: ink.faint },
  small: { fontSize: 13 },
  pressed: { opacity: 0.75 },
  inline: { flexDirection: "row", alignItems: "center", gap: 8 },
  photo: { width: 54, height: 54, borderRadius: 8, backgroundColor: ink.card },
  action: {
    minHeight: 50,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  actionPrimary: { backgroundColor: ink.gold },
  actionSecondary: { borderWidth: 1, borderColor: ink.gold },
  stats: { flexDirection: "row" },
  statsBoxed: {
    borderWidth: 1,
    borderColor: ink.line,
    borderRadius: 10,
    backgroundColor: ink.card,
    paddingVertical: 8,
  },
  stat: { flex: 1, minWidth: 0 },
  statRule: { borderLeftWidth: 1, borderLeftColor: ink.line },
  statInset: { paddingLeft: 12 },
  statCentered: { paddingHorizontal: 4 },
  centeredText: { textAlign: "center" },
  statLabel: { fontSize: 11, color: ink.muted },
  statValue: { fontSize: 14 },
  frame: {
    padding: 5,
    borderWidth: 1,
    borderColor: ink.gold,
    borderRadius: 12,
  },
  frameInner: {
    borderWidth: 1,
    borderColor: ink.edge,
    borderRadius: 8,
    backgroundColor: ink.card,
    paddingHorizontal: 16,
    paddingVertical: 14,
    alignItems: "center",
  },
  ticket: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: "rgba(216,178,92,0.55)",
    borderRadius: 6,
  },
  ticketFaded: { borderColor: ink.line },
  ticketText: { fontSize: 14, color: ink.white },
  soldText: { color: ink.faint, textDecorationLine: "line-through" },
  remove: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: ink.gold,
    borderRadius: 8,
    backgroundColor: ink.goldSoft,
  },
});
