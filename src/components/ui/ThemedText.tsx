import { Text, type TextProps } from "react-native";
import { tabularNums, theme, typeLineHeight, type TypeVariant } from "@/theme";

export type ThemedTextWeight = keyof typeof theme.font;
/** Existing screens also use `heading` as an alias for `display`. */
export type ThemedTextVariant = TypeVariant | "heading";

interface Props extends TextProps {
  weight?: ThemedTextWeight;
  variant?: ThemedTextVariant;
  /** Renders digits with tabular figures — use for money, durations, counts, times. */
  tabular?: boolean;
  /** Shorthand for a one-off color without writing a style object. */
  color?: string;
}

/** Default ink per variant — the one thing the type scale doesn't carry. */
const VARIANT_COLOR: Record<TypeVariant, string> = {
  display: theme.colors.text,
  title: theme.colors.text,
  section: theme.colors.text,
  compactTitle: theme.colors.text,
  button: theme.colors.text,
  cardTitle: theme.colors.text,
  cardMeta: theme.colors.textFaint,
  body: theme.colors.text,
  caption: theme.colors.textMuted,
  muted: theme.colors.textFaint,
  label: theme.colors.textMuted,
  overline: theme.colors.textFaint,
};

/**
 * Every screen must use this instead of RN's raw `Text` — Myanmar script
 * needs Noto Sans Myanmar to render correctly (system fonts drop glyphs /
 * mis-stack combining marks on many Android devices), and this is the one
 * place that font is wired in.
 *
 * Myanmar script must never be letter-spaced: tracking pulls combining marks
 * away from their base consonants, and mm is this app's default language.
 * The check is content-driven rather than locale-driven because plenty of
 * strings mix scripts (titles, counts) — only text that actually carries
 * Myanmar codepoints loses its tracking, so Latin overlines keep theirs.
 */
const MYANMAR_SCRIPT = /[\u1000-\u109F\uA9E0-\uA9FF\uAA60-\uAA7F]/;
const noTracking = { letterSpacing: 0 };

function containsMyanmar(children: Props["children"]): boolean {
  if (typeof children === "string") return MYANMAR_SCRIPT.test(children);
  if (Array.isArray(children)) return children.some(containsMyanmar);
  return false;
}

export function ThemedText({ variant = "body", weight, tabular, color, style, ...rest }: Props) {
  const role = variant === "heading" ? "display" : variant;
  const scale = theme.type[role];
  const resolvedWeight: ThemedTextWeight = weight ?? scale.weight;
  const myanmar = containsMyanmar(rest.children);

  return (
    <Text
      textBreakStrategy={myanmar && role === "display" ? "balanced" : undefined}
      {...rest}
      style={[
        {
          fontFamily: theme.font[resolvedWeight],
          fontSize: scale.fontSize,
          lineHeight: typeLineHeight(role, myanmar),
          color: color ?? VARIANT_COLOR[role],
          letterSpacing: scale.letterSpacing,
        },
        tabular && tabularNums,
        style,
        // A local Latin style must not separate Myanmar combining marks.
        myanmar && noTracking,
      ]}
    />
  );
}
