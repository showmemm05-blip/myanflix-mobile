import { Pressable, StyleSheet, View } from "react-native";
import { ticketLabel, type Campaign } from "./api";
import {
  drawnLabel,
  GoldFrame,
  ink,
  Label,
  Overline,
  Photo,
  Ticket,
  TimeLeft,
  useCopy,
} from "./ui";

type Props = {
  campaign: Campaign;
  offset: number;
  open: () => void;
};

export function isWinner(c: Campaign) {
  return (
    c.status === "announced" &&
    c.winningNumber !== null &&
    (c.owned ?? []).includes(c.winningNumber)
  );
}

/** One draw in My Tickets or Past draws: a win, still open, or finished. */
export function MyTicketRow({ campaign, offset, open }: Props) {
  const tr = useCopy();
  const owned = campaign.owned ?? [];
  const winner = campaign.winningNumber;
  const label = (n: number) => ticketLabel(n, campaign.last);
  const yours = owned.length
    ? tr("Your tickets", "သင့်လက်မှတ်များ") + " " + owned.map(label).join(", ")
    : "";

  if (isWinner(campaign) && winner !== null) {
    return (
      <GoldFrame style={styles.winner}>
        <Overline gold>
          {tr("Your winning ticket", "သင့် ဆုရ မဲလက်မှတ်")}
        </Overline>
        <Label weight="semibold" tabular style={styles.winningNumber}>
          {label(winner)}
        </Label>
        <Label bold style={styles.winningName}>
          {campaign.name}
        </Label>
        {!!campaign.drawnAt && (
          <Label style={styles.meta}>{drawnLabel(campaign.drawnAt)}</Label>
        )}
        {owned.length > 1 && <Label style={styles.meta}>{yours}</Label>}
        <Pressable
          accessibilityRole="button"
          onPress={open}
          style={styles.record}
        >
          <Label weight="semibold" style={styles.recordText}>
            {tr("View draw record", "မဲပွဲမှတ်တမ်း ကြည့်ရန်")}
          </Label>
        </Pressable>
      </GoldFrame>
    );
  }

  const result = campaign.status === "announced";
  const status = result
    ? winner === null
      ? tr("Winner announced", "ဆုရှင် ကြေညာပြီး")
      : tr("Winning number", "ဆုရနံပါတ်") +
        " " +
        label(winner) +
        (owned.length ? " · " + tr("not won", "ဆုမရပါ") : "")
    : campaign.status === "ended"
      ? tr("Awaiting result", "ရလဒ်စောင့်နေသည်")
      : campaign.status === "scheduled"
        ? tr("Upcoming", "မကြာမီ စတင်မည်")
        : "";
  // One or two numbers sit beside the name; more wrap underneath it.
  const beside = owned.length <= 2;
  const tickets = owned.length > 0 && (
    <View style={[styles.tickets, !beside && styles.ticketsBelow]}>
      {owned.map((n) => (
        <Ticket key={n} text={label(n)} faded={result} />
      ))}
    </View>
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[campaign.name, status, yours]
        .filter(Boolean)
        .join(", ")}
      accessibilityHint={tr("Open draw details", "မဲပွဲအသေးစိတ် ကြည့်ရန်")}
      onPress={open}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.75 }]}
    >
      <View style={styles.main}>
        {!result && <Photo c={campaign} />}
        <View style={styles.text}>
          <Label weight="semibold" style={styles.name}>
            {campaign.name}
          </Label>
          {status ? (
            <Label style={styles.meta}>{status}</Label>
          ) : (
            <TimeLeft
              end={campaign.endsAt}
              offset={offset}
              style={styles.meta}
            />
          )}
        </View>
        {beside && tickets}
      </View>
      {!beside && tickets}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  winner: { marginTop: 16 },
  winningNumber: {
    fontSize: 58,
    lineHeight: 76,
    letterSpacing: 5,
    color: ink.gold,
  },
  winningName: { fontSize: 17, textAlign: "center" },
  meta: { fontSize: 12, color: ink.muted },
  record: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
  recordText: { fontSize: 13, color: ink.gold },
  row: {
    minHeight: 68,
    justifyContent: "center",
    paddingVertical: 10,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: ink.line,
  },
  main: { flexDirection: "row", alignItems: "center", gap: 14 },
  text: { flex: 1, minWidth: 0 },
  name: { fontSize: 14 },
  tickets: { flexDirection: "row", gap: 6 },
  ticketsBelow: { flexWrap: "wrap" },
});
