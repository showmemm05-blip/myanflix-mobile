import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ThemedText } from "@/components/ui/ThemedText";
import { ticketLabel, type Campaign } from "./api";
import { ink, Label, Photo, s, TimeLeft, useCopy } from "./ui";

type Props = {
  campaign: Campaign;
  first: boolean;
  last: boolean;
  offset: number;
  open: () => void;
};

export function MyTicketRow({ campaign, first, last, offset, open }: Props) {
  const tr = useCopy();
  const owned = campaign.owned ?? [];
  const result = campaign.status === "announced";
  const winner = campaign.winningNumber;
  const won = result && winner !== null && owned.includes(winner);
  const count =
    owned.length + tr(owned.length === 1 ? " ticket" : " tickets", " စောင်");

  return (
    <View
      style={[
        styles.surface,
        first && styles.first,
        last && styles.last,
        result && styles.resultCard,
      ]}
    >
      <View style={[styles.row, !last && !result && styles.divider]}>
        <Pressable
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          onPress={open}
        >
          <Photo c={campaign} style={styles.photo} />
        </Pressable>
        <View style={styles.content}>
          <Pressable
            onPress={open}
            accessibilityRole="button"
            accessibilityHint={tr(
              "Open draw details",
              "မဲပွဲအသေးစိတ် ကြည့်ရန်",
            )}
            style={styles.summary}
          >
            <View style={styles.titleLine}>
              <ThemedText weight="semibold" style={styles.name}>
                {campaign.name}
              </ThemedText>
              {result && !won && (
                <Ionicons name="chevron-forward" size={17} color={ink.muted} />
              )}
            </View>
            {result ? (
              won ? (
                <>
                  <View style={styles.meta}>
                    <Ionicons name="checkmark" size={16} color={ink.gold} />
                    <Label bold style={s.gold}>
                      {tr("You won", "သင် ဆုရရှိပါပြီ")}
                    </Label>
                  </View>
                  <Label style={[s.small, s.muted]}>
                    {tr("Winning ticket", "ဆုရနံပါတ်")}　
                    <Label bold>#{ticketLabel(winner, campaign.last)}</Label>
                  </Label>
                </>
              ) : (
                <Label style={[s.small, s.muted]}>
                  {tr("Draw complete", "မဲပွဲ ပြီးဆုံးပြီ")}
                </Label>
              )
            ) : (
              <View style={styles.meta}>
                <Label style={[s.small, s.muted]}>{count} ·</Label>
                {campaign.status === "active" ? (
                  <TimeLeft
                    end={campaign.endsAt}
                    offset={offset}
                    style={s.muted}
                  />
                ) : (
                  <Label style={[s.small, s.muted]}>
                    {campaign.status === "ended"
                      ? tr("Awaiting result", "ရလဒ်စောင့်နေသည်")
                      : tr("Upcoming", "မကြာမီ စတင်မည်")}
                  </Label>
                )}
              </View>
            )}
          </Pressable>
          {owned.length > 0 && (
            <View style={styles.numbers}>
              {result && (
                <Label style={[s.small, s.muted]}>
                  {tr("Your tickets", "သင့်လက်မှတ်များ")}
                </Label>
              )}
              {owned.map((n) => (
                <ThemedText
                  key={n}
                  tabular
                  weight="medium"
                  style={styles.number}
                >
                  {ticketLabel(n, campaign.last)}
                </ThemedText>
              ))}
            </View>
          )}
        </View>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  surface: { backgroundColor: ink.card, paddingHorizontal: 12 },
  first: { borderTopLeftRadius: 14, borderTopRightRadius: 14 },
  last: { borderBottomLeftRadius: 14, borderBottomRightRadius: 14 },
  resultCard: { borderRadius: 14, marginBottom: 6 },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 12,
  },
  divider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: ink.line,
  },
  photo: { width: 56, height: 56, borderRadius: 9 },
  content: { flex: 1, minWidth: 0, gap: 3 },
  summary: { minHeight: 44, justifyContent: "center", gap: 2 },
  titleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { flex: 1, fontSize: 16, color: ink.white },
  meta: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: 5,
  },
  numbers: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: 12,
    rowGap: 4,
  },
  number: { fontSize: 15, color: ink.white },
});
