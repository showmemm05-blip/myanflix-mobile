import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { StyleSheet } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { AuthScreenShell } from "@/components/auth/AuthScreenShell";
import { PhoneAuthFlow } from "@/components/auth/PhoneAuthFlow";
import type { AuthStackParamList } from "@/navigation/types";
import { theme } from "@/theme";

type Props = NativeStackScreenProps<AuthStackParamList, "Login">;

export function LoginScreen({ route, navigation }: Props) {
  const initialPhone = route.params?.phone;

  return (
    <AuthScreenShell>
      <Svg
        width="100%"
        height={320}
        style={styles.glow}
        pointerEvents="none"
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Defs>
          <RadialGradient id="login-glow" cx="14%" cy="10%" rx="78%" ry="86%">
            <Stop offset="0%" stopColor={theme.colors.brand} stopOpacity={0.23} />
            <Stop offset="49%" stopColor={theme.colors.brand} stopOpacity={0.08} />
            <Stop offset="100%" stopColor={theme.colors.brand} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#login-glow)" />
      </Svg>
      <PhoneAuthFlow
        // Keyed on the pre-filled number: coming back from a password reset
        // starts the flow afresh on that number instead of resuming the
        // password step it left, with a password typed before the reset.
        key={initialPhone ?? ""}
        initialPhone={initialPhone}
        onForgotPassword={(phone) => navigation.navigate("ForgotPassword", { phone })}
      />
    </AuthScreenShell>
  );
}

const styles = StyleSheet.create({
  glow: { position: "absolute", top: 0, left: 0 },
});
