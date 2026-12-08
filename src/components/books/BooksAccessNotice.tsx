import type { ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { ThemedText } from "@/components/ui/ThemedText";
import { useBooksAccess, type BooksAccessStatus } from "@/hooks/useBooksAccess";
import { useLanguage } from "@/localization/LanguageProvider";
import { theme } from "@/theme";

interface NoticeProps {
  status: Exclude<BooksAccessStatus, "premium">;
  onUpgrade: () => void;
  onRetry: () => void;
}

function BooksAccessNotice({ status, onUpgrade, onRetry }: NoticeProps) {
  const { t } = useLanguage();

  return (
    <View style={styles.notice}>
      {status === "checking" ? (
        <>
          <ActivityIndicator color={theme.colors.premium} />
          <ThemedText variant="body" color={theme.colors.textMuted}>{t.books.checkingPremium}</ThemedText>
        </>
      ) : status === "unavailable" ? (
        <>
          <ThemedText variant="body" color={theme.colors.textMuted} style={styles.center}>
            {t.books.premiumStatusError}
          </ThemedText>
          <Button title={t.common.retry} onPress={onRetry} variant="secondary" />
        </>
      ) : (
        <>
          <Ionicons name="lock-closed-outline" size={24} color={theme.colors.premium} accessible={false} />
          <ThemedText variant="body" color={theme.colors.textBody} style={styles.center}>
            {t.books.premiumBody}
          </ThemedText>
          <Button title={t.books.getPremium} onPress={onUpgrade} variant="premium" labelLines={2} />
        </>
      )}
    </View>
  );
}

/** Keeps book content unmounted until membership is confirmed. */
export function BooksAccessGate({
  children,
  onBack,
  onUpgrade,
}: {
  children: ReactNode;
  onBack: () => void;
  onUpgrade: () => void;
}) {
  const { t } = useLanguage();
  const { status, subscription } = useBooksAccess();

  if (status === "premium") return children;

  return (
    <SafeAreaView style={styles.screen}>
      <IconButton icon="chevron-back" accessibilityLabel={t.common.back} onPress={onBack} />
      <BooksAccessNotice status={status} onUpgrade={onUpgrade} onRetry={() => void subscription.refetch()} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background, paddingHorizontal: theme.layout.screenPadding },
  notice: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  center: { textAlign: "center", maxWidth: 320 },
});
