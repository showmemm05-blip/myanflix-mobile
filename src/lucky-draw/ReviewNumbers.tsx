import { useMemo } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { ThemedText } from "@/components/ui/ThemedText";
import { ticketLabel } from "./api";
import { ink, Label, s, useCopy } from "./ui";

type Props = {
  picked: number[];
  last: number;
  sold: ReadonlySet<number>;
  disabled: boolean;
  remove: (number: number) => void;
};
export function ReviewNumbers({ picked, last, sold, disabled, remove }: Props) {
  const tr = useCopy();
  const sorted = useMemo(() => [...picked].sort((a, b) => a - b), [picked]);
  return (
    <View>
      <Label style={[s.small, s.muted]}>
        {tr("Tap a number to remove it", "ဖယ်ရှားလိုသော နံပါတ်ကို နှိပ်ပါ")}
      </Label>
      <FlatList
        data={sorted}
        keyExtractor={String}
        horizontal
        contentContainerStyle={styles.numbers}
        renderItem={({ item }) => {
          const label = ticketLabel(item, last);
          return (
            <Pressable
              accessibilityRole="button"
              disabled={disabled}
              accessibilityLabel={
                tr("Remove ticket ", "လက်မှတ်ဖယ်ရှားရန် ") +
                label +
                (sold.has(item) ? tr(", sold", "၊ ရောင်းပြီး") : "")
              }
              onPress={() => remove(item)}
              style={({ pressed }) => [
                styles.cell,
                pressed && { opacity: 0.65 },
              ]}
            >
              <View style={styles.circle}>
                <ThemedText
                  tabular
                  weight="semibold"
                  adjustsFontSizeToFit
                  numberOfLines={1}
                  style={[
                    styles.number,
                    sold.has(item) && styles.sold,
                    label.length > 4 && { fontSize: 11 },
                  ]}
                >
                  {label}
                </ThemedText>
                <View style={styles.minus}>
                  <Ionicons name="remove" size={10} color={ink.gold} />
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  numbers: { gap: 4 },
  cell: {
    width: 46,
    height: 48,
    justifyContent: "center",
    alignItems: "center",
  },
  circle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: ink.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  number: { color: ink.gold, width: "100%", textAlign: "center", fontSize: 14 },
  sold: { color: ink.muted, textDecorationLine: "line-through" },
  minus: {
    position: "absolute",
    top: -2,
    right: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: ink.gold,
    backgroundColor: ink.bg,
  },
});
