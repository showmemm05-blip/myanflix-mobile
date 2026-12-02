import type { ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { theme, withAlpha } from "@/theme";

const finishes = {
  ads: { surface: "#211220", edge: "#A9557B" },
  movies: { surface: "#1D101C", edge: "#C66B78" },
  books: { surface: "#122422", edge: "#89AA8A" },
  lottery: { surface: "#FFE9C8", edge: "#F7C884" },
  coming: { surface: "#241721", edge: "#A77B9E" },
};

export function HomeCardFrame({ finish, radius = theme.radius["2xl"], style, children }: {
  finish: keyof typeof finishes;
  radius?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { surface, edge } = finishes[finish];
  const sideColor = withAlpha(edge, 0.44);
  return (
    <View style={[styles.frame, { backgroundColor: surface, borderRadius: radius }, style]}>
      {children}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.highlight,
          { borderRadius: radius, borderLeftColor: sideColor, borderRightColor: sideColor },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { alignSelf: "center" },
  highlight: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#FFF6E980",
  },
});
