import { StyleSheet, View, useWindowDimensions } from "react-native";
import { Skeleton } from "@/components/common/Skeleton";
import { homeHeroCardSize } from "@/components/hub/hubLayout";
import { useLanguage } from "@/localization/LanguageProvider";
import { theme } from "@/theme";

/** Loading placeholder for the Movies carousel frame. */
export function HomeSkeleton() {
  const { t } = useLanguage();
  const { width, height } = useWindowDimensions();
  const card = homeHeroCardSize(width, height, theme.layout.screenPadding);

  return (
    <View style={[styles.hero, card]} accessible accessibilityRole="progressbar" accessibilityLabel={t.common.loading}>
      <View style={styles.heroCopy}>
        <Skeleton width="44%" height={25} radius="sm" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignSelf: "center",
    justifyContent: "flex-end",
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius["2xl"],
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.borderStrong,
  },
  heroCopy: { padding: theme.spacing.md },
});
