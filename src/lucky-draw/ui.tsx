import { useEffect, useState, type ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  Image,
  type TextStyle,
  type ImageStyle,
  type StyleProp,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ThemedText } from "@/components/ui/ThemedText";
import { theme } from "@/theme";
import { useWallet } from "@/hooks/useWallet";
import { ks } from "@/lottery/data/format";
import { useLanguage } from "@/localization/LanguageProvider";
import type { Campaign } from "./api";

export const ink = {
  bg: "#151515",
  card: "#202020",
  line: "#454049",
  edge: "#897451",
  gold: "#F3CB82",
  white: theme.colors.text,
  muted: "#BDB9C3",
};
export function useCopy() {
  const { language } = useLanguage();
  return (en: string, mm: string) => (language === "mm" ? mm : en);
}
export function Label({
  children,
  style,
  bold = false,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  bold?: boolean;
}) {
  return (
    <ThemedText weight={bold ? "bold" : "regular"} style={[s.text, style]}>
      {children}
    </ThemedText>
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
        { opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
      ]}
    >
      <View
        style={[
          s.actionFill,
          { backgroundColor: secondary ? "#302c25" : ink.gold },
        ]}
      >
        <Label bold style={{ color: secondary ? ink.gold : "#221809" }}>
          {label}
        </Label>
      </View>
    </Pressable>
  );
}
export function Layout({
  back,
  children,
}: {
  back: () => void;
  children: ReactNode;
}) {
  const balance = useWallet().data?.balance;
  const { t } = useLanguage();
  return (
    <SafeAreaView style={s.root}>
      <StatusBar style="light" />
      <View style={s.header}>
        <Pressable
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel={t.common.back}
          style={[s.inline, { minHeight: 44, flexShrink: 1 }]}
        >
          <Ionicons name="chevron-back" size={14} color={ink.gold} />
          <Ionicons name="ticket-outline" size={19} color={ink.gold} />
          <ThemedText variant="compactTitle">
            {t.lottery.luckyDraw}
          </ThemedText>
        </Pressable>
        <View style={s.balance}>
          <Ionicons name="wallet-outline" size={15} color={ink.gold} />
          <Label style={s.small}>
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
  hero = false,
  style,
}: {
  c: Campaign;
  hero?: boolean;
  style?: StyleProp<ImageStyle>;
}) {
  return (
    <Image
      source={{ uri: c.pictureUrl }}
      resizeMode="cover"
      style={[hero ? s.hero : s.photo, style]}
      accessibilityLabel={c.name}
    />
  );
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
  return (
    <Label style={[s.small, style]}>
      {mins
        ? tr("Ends in ", "ကျန်ချိန် ") + duration
        : tr("Sales ended", "ရောင်းချချိန် ပြီးဆုံးပါပြီ")}
    </Label>
  );
}
export const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: ink.bg },
  header: {
    minHeight: 56,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  text: { fontSize: 15, color: ink.white },
  title: {
    fontSize: 24,
    lineHeight: 34,
    fontFamily: theme.font.bold,
    color: ink.white,
  },
  gold: { color: ink.gold },
  muted: { color: ink.muted },
  small: { fontSize: 13 },
  inline: { flexDirection: "row", alignItems: "center", gap: 8 },
  balance: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: ink.line,
    backgroundColor: ink.card,
  },
  body: { padding: 16, gap: 16, paddingBottom: 28 },
  card: {
    backgroundColor: ink.card,
    borderColor: ink.edge,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  photo: { height: 80, width: 80, borderRadius: 10, backgroundColor: ink.bg },
  hero: {
    width: "100%",
    height: 236,
    backgroundColor: ink.bg,
    borderRadius: 12,
  },
  action: {
    overflow: "hidden",
    borderWidth: 1,
    borderColor: ink.edge,
    borderRadius: 11,
  },
  actionFill: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  footer: {
    padding: 16,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: ink.line,
    backgroundColor: theme.colors.surface,
  },
  tabTrack: {
    flexDirection: "row",
    padding: 3,
    borderRadius: 12,
    backgroundColor: ink.card,
    borderColor: ink.line,
    borderWidth: 1,
  },
  tab: {
    flex: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "transparent",
  },
  tabOn: { borderColor: ink.gold, backgroundColor: "#28251f" },
  tag: {
    borderWidth: 1,
    borderColor: ink.edge,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
});
