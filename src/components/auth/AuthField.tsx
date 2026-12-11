import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
// Deep import, not the "@expo/vector-icons" root: that barrel statically
// require()s all 15 icon sets, bundling 19 TTFs (4 MB). Don't "tidy" it back.
import Ionicons from "@expo/vector-icons/Ionicons";
import { AUTH_EASING, AuthLabel } from "@/components/auth/AuthParts";
import { theme, tabularNums, withAlpha } from "@/theme";
import { useScrollIntoView } from "@/hooks/useKeyboardLift";
import { useLanguage } from "@/localization/LanguageProvider";

const RESTING_BORDER = withAlpha(theme.colors.text, 0);
const GLASS_FILL = withAlpha(theme.colors.surfaceElevated, 0.84);
const GLASS_FOCUS_BORDER = withAlpha(theme.colors.text, 0.23);

interface Props extends Omit<TextInputProps, "style" | "placeholderTextColor"> {
  /** Visible and spoken field label. */
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  appearance?: "glass";
  /** Adds the eye toggle to a `secureTextEntry` field. Presentation only. */
  revealable?: boolean;
  /** Paints the danger ring while the form is reporting an error about this field. */
  invalid?: boolean;
  /** Tabular figures with a little tracking — the phone number field. */
  numeric?: boolean;
}

/**
 * Shared auth field with room to grow at larger text sizes. The glass
 * appearance uses a translucent fill and a stronger edge on focus.
 */
export function AuthField({
  label,
  icon,
  appearance,
  revealable,
  invalid,
  numeric,
  secureTextEntry,
  editable = true,
  onFocus,
  onBlur,
  ...rest
}: Props) {
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const { t } = useLanguage();
  const reduceMotion = useReducedMotion();
  const scrollIntoView = useScrollIntoView();
  const focusScroll = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showToggle = !!revealable && !!secureTextEntry;
  const glass = appearance === "glass";
  const edge = glass
    ? (focused ? GLASS_FOCUS_BORDER : theme.colors.borderStrong)
    : (focused ? theme.colors.primary : RESTING_BORDER);
  const ring = invalid ? theme.colors.danger : edge;
  const fill = glass && !focused ? GLASS_FILL : theme.colors.surfaceElevated;
  const borderColor = useSharedValue(ring);
  const backgroundColor = useSharedValue(fill);

  useEffect(() => () => clearTimeout(focusScroll.current), []);

  useEffect(() => {
    const timing = { duration: 150, easing: AUTH_EASING };
    borderColor.value = reduceMotion ? ring : withTiming(ring, timing);
    backgroundColor.value = reduceMotion ? fill : withTiming(fill, timing);
  }, [backgroundColor, borderColor, fill, reduceMotion, ring]);
  const fieldColors = useAnimatedStyle(() => ({
    borderColor: borderColor.value,
    backgroundColor: backgroundColor.value,
  }));

  return (
    <View style={styles.container}>
      <AuthLabel>{label}</AuthLabel>

      <Animated.View
        style={[
          styles.field,
          glass && styles.fieldGlass,
          showToggle && styles.fieldWithToggle,
          fieldColors,
          !editable && styles.fieldDisabled,
        ]}
      >
        {icon && <Ionicons name={icon} size={20} color={theme.colors.textFaint} />}

        <TextInput
          {...rest}
          accessibilityLabel={rest.accessibilityLabel ?? label}
          editable={editable}
          secureTextEntry={secureTextEntry && !revealed}
          placeholderTextColor={theme.colors.textFaint}
          selectionColor={theme.colors.primary}
          cursorColor={theme.colors.primary}
          style={[styles.input, glass && styles.inputGlass, numeric && styles.inputNumeric]}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
            // Focus moving between fields under an ALREADY open keyboard
            // fires no keyboard event, so the field asks for itself. A beat
            // later, so the focus ring and any step layout have settled.
            clearTimeout(focusScroll.current);
            focusScroll.current = setTimeout(scrollIntoView, 80);
          }}
          onBlur={(event) => {
            clearTimeout(focusScroll.current);
            setFocused(false);
            onBlur?.(event);
          }}
        />

        {showToggle && (
          <Pressable
            onPress={() => setRevealed((value) => !value)}
            style={({ pressed }) => [styles.toggle, pressed && styles.togglePressed]}
            accessibilityRole="button"
            accessibilityLabel={revealed ? t.profile.hidePassword : t.profile.showPassword}
            accessibilityState={{ selected: revealed }}
          >
            <Ionicons
              name={revealed ? "eye-off-outline" : "eye-outline"}
              size={20}
              color={theme.colors.textMuted}
            />
          </Pressable>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: theme.spacing.sm },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    minHeight: 56,
    paddingLeft: 17,
    paddingRight: theme.spacing.md,
    borderRadius: 16,
    borderWidth: 1.5,
    backgroundColor: theme.colors.surfaceElevated,
  },
  fieldGlass: { minHeight: 48, borderRadius: theme.radius.xl, borderWidth: 1, paddingLeft: theme.spacing.md },
  /** The 44pt eye sits 6pt in from the right edge. */
  fieldWithToggle: { paddingRight: 6 },
  fieldDisabled: { opacity: 0.6 },
  input: {
    flex: 1,
    paddingVertical: 14,
    color: theme.colors.text,
    fontFamily: theme.font.regular,
    fontSize: 17,
  },
  inputGlass: { alignSelf: "stretch", paddingVertical: theme.spacing.sm, fontSize: 16 },
  inputNumeric: { ...tabularNums, letterSpacing: 0.34 },
  toggle: {
    width: theme.layout.minTouch,
    height: theme.layout.minTouch,
    alignItems: "center",
    justifyContent: "center",
  },
  togglePressed: { opacity: 0.6 },
});
