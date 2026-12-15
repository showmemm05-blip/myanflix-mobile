import { useRef, useState } from "react";
import { Image, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown, useReducedMotion, ZoomIn } from "react-native-reanimated";
import Svg, { Defs, Ellipse, LinearGradient, Path, RadialGradient, Stop } from "react-native-svg";
import type { SessionSwitch } from "@/api/auth.api";
import { AuthButton } from "@/components/auth/AuthParts";
import { ThemedText } from "@/components/ui/ThemedText";
import { useLanguage } from "@/localization/LanguageProvider";
import { theme } from "@/theme";
import { ApiError } from "@/utils/errors";

interface Props {
  currentPlatform: SessionSwitch["currentPlatform"];
  onConfirm: () => Promise<void>;
  onDismiss: (expired: boolean) => void;
}

const artwork = require("../../../assets/auth/switch-devices.png");

function Device({ phone, height, label, destination = false }: {
  phone: boolean;
  height: number;
  label: string;
  destination?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  // The two objects share a sprite and the same 660px baseline.
  const scale = height / 660;
  const width = (phone ? 340 : 1010) * scale;
  return (
    <View style={[styles.device, { width: Math.max(width, height * 0.91) }]}>
      <View>
        <Svg width={width * 1.5} height={24} style={{ position: "absolute", left: -width / 4, bottom: -11 }}>
          <Defs>
            <RadialGradient id="floor">
              <Stop stopColor="#ed1731" stopOpacity=".45" />
              <Stop offset="1" stopColor="#ed1731" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Ellipse cx="50%" cy="50%" rx="50%" ry="50%" fill="url(#floor)" />
        </Svg>
        <View style={{ width, height, overflow: "hidden" }}>
          <Image source={artwork} resizeMode="contain" fadeDuration={0}
            style={{ position: "absolute", width: 1774 * scale, height: 887 * scale,
              left: -(phone ? 185 : 645) * scale, top: -110 * scale }} />
        </View>
        {destination && (
          <Animated.View entering={reduceMotion ? undefined : ZoomIn.delay(190).duration(210)} style={styles.check}>
            <Svg height={18} width={18} viewBox="0 0 24 24">
              <Path d="M6 12L10 16L18 8" fill="none" stroke="#fff" strokeWidth={3} />
            </Svg>
          </Animated.View>
        )}
      </View>
      <ThemedText variant="caption" weight="medium" style={styles.center}>{label}</ThemedText>
    </View>
  );
}

function Transfer({ height }: { height: number }) {
  return (
    <View style={[styles.flow, { height }]}>
      <Svg width="100%" height="70%" viewBox="0 0 120 64" preserveAspectRatio="none" fill="none">
        <Defs>
          <LinearGradient id="flow">
            <Stop stopColor="#d10b2b" stopOpacity="0" />
            <Stop offset=".56" stopColor="#ff203e" />
            <Stop offset="1" stopColor="#ff807d" />
          </LinearGradient>
          <RadialGradient id="halo">
            <Stop stopColor="#ff001c" stopOpacity=".8" />
            <Stop offset="1" stopColor="#ff001c" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Ellipse cx="75" cy="32" rx="52" ry="24" fill="url(#halo)" />
        <Path d="M0 13 C50 13 61 39 103 32 M0 55 C68 54 58 29 103 32" stroke="url(#flow)" opacity=".62" />
        <Path d="M0 22 C57 22 50 41 103 32 M0 46 C42 47 54 28 103 32 M0 32H106" stroke="url(#flow)" />
        <Path d="M77 32H111 M102 23L111 32 102 41" stroke="#fff" strokeWidth={2.5} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

export function SessionSwitchDialog({ currentPlatform, onConfirm, onDismiss }: Props) {
  const { t } = useLanguage();
  const copy = t.auth.deviceSwitch;
  const reduceMotion = useReducedMotion();
  const { width } = useWindowDimensions();
  const height = Math.min(116, (width - 72) * 0.306);
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");
  const locked = useRef(false);
  const busy = state === "pending";
  const mobile = currentPlatform === "MOBILE";
  const web = currentPlatform === "WEB";

  function dismiss(expired = false) {
    if (locked.current) return;
    locked.current = true;
    onDismiss(expired);
  }

  async function confirm() {
    if (locked.current) return;
    locked.current = true;
    setState("pending");
    try {
      // Successful sign-in unmounts this screen through RootNavigator.
      await onConfirm();
    } catch (error) {
      locked.current = false;
      if (error instanceof ApiError && (error.code === "SESSION_SWITCH_EXPIRED" || error.status === 401)) {
        dismiss(true);
        return;
      }
      setState("failed");
    }
  }

  return (
    <Modal transparent visible statusBarTranslucent navigationBarTranslucent
      animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => dismiss()}>
      <View style={styles.backdrop} accessibilityViewIsModal>
        <Pressable style={StyleSheet.absoluteFill} accessible={false} disabled={busy} onPress={() => dismiss()} />
        <Animated.View style={styles.panel} entering={reduceMotion ? undefined : FadeInDown.duration(220)}>
          <ScrollView bounces={false} contentContainerStyle={styles.content}>
            <View style={styles.stage} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Device height={height} phone={mobile} label={mobile ? copy.app : web ? copy.website : copy.other} />
              <Transfer height={height} />
              <Device height={height} phone label={copy.here} destination />
            </View>
            <ThemedText variant="title" weight="extrabold" style={styles.title} accessibilityRole="header">
              {copy.title}
            </ThemedText>
            <ThemedText color="#CBCAD0" style={styles.description}>
              {mobile ? copy.mobile : web ? copy.web : copy.unknown}
            </ThemedText>
            {state === "failed" && (
              <ThemedText accessibilityRole="alert" color="#FF9298" style={styles.description}>
                {copy.failed}
              </ThemedText>
            )}
            <AuthButton title={copy.action} onPress={confirm} loading={busy} style={styles.confirm} />
            <Pressable accessibilityRole="button" onPress={() => dismiss()} disabled={busy}
              style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}>
              <ThemedText weight="semibold">{t.common.cancel}</ThemedText>
            </Pressable>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1, backgroundColor: "rgba(3,3,7,0.78)", paddingHorizontal: 16, paddingVertical: 36,
    alignItems: "center", justifyContent: "center",
  },
  panel: {
    width: "100%", maxWidth: 460, maxHeight: "100%", borderRadius: 26, backgroundColor: "#151418",
    borderWidth: 1, borderColor: "#FFFFFF38", borderTopColor: "#FFFFFF7A", overflow: "hidden",
  },
  content: { paddingHorizontal: 18, paddingTop: 36, paddingBottom: 12 },
  stage: { flexDirection: "row", alignItems: "flex-start", marginBottom: 24 },
  device: { alignItems: "center", gap: 13 },
  check: {
    position: "absolute", right: -6, bottom: 0, width: 23, height: 23, backgroundColor: theme.colors.brand,
    borderWidth: 1, borderColor: "#FF7D80", borderRadius: 12, alignItems: "center", justifyContent: "center",
  },
  center: { textAlign: "center" },
  flow: { flex: 1, marginHorizontal: -10, justifyContent: "center" },
  title: { fontSize: 24, lineHeight: 35, textAlign: "center" },
  description: { textAlign: "center", marginTop: 10 },
  confirm: { marginTop: 26, borderRadius: 14, borderWidth: 1, borderColor: "#FB4551" },
  cancel: { minHeight: 48, alignItems: "center", justifyContent: "center", marginTop: 4 },
  pressed: { opacity: 0.65 },
});
