import { useMemo } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { ticketLabel } from "./api";
import { Label, RemoveTicket, s, useCopy } from "./ui";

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
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.numbers}
        renderItem={({ item }) => {
          const label = ticketLabel(item, last);
          return (
            <RemoveTicket
              text={label}
              label={
                tr("Remove ticket ", "လက်မှတ်ဖယ်ရှားရန် ") +
                label +
                (sold.has(item) ? tr(", sold", "၊ ရောင်းပြီး") : "")
              }
              sold={sold.has(item)}
              disabled={disabled}
              onPress={() => remove(item)}
            />
          );
        }}
      />
    </View>
  );
}
const styles = StyleSheet.create({
  numbers: { gap: 8, paddingVertical: 6 },
});
