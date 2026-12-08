import { useLayoutEffect, useRef, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent, type ViewInstance } from "react-native";
import { Image } from "expo-image";
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useTitleHeroHeight } from "@/components/detail/TitleHero";
import { theme } from "@/theme";
import type { MovieArtworkOrigin } from "@/navigation/types";

const OPENING_MS = 420;

interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Animate the selected carousel image over the native screen while its detail data loads. */
export function MovieArtworkOpening({ origin }: { origin: MovieArtworkOrigin }) {
  const heroHeight = useTitleHeroHeight();
  const ref = useRef<ViewInstance>(null);
  const [frame, setFrame] = useState<Frame>();
  const [displayed, setDisplayed] = useState(false);
  const [finished, setFinished] = useState(false);
  const progress = useSharedValue(0);

  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    ref.current?.measureInWindow((x, y) => {
      if (!ref.current || layout.width <= 0 || layout.height <= 0) return;
      setFrame({ left: origin.x - x, top: origin.y - y, width: layout.width, height: heroHeight });
    });
  };

  useLayoutEffect(() => {
    if (!displayed) return;
    progress.value = withTiming(
      1,
      { duration: OPENING_MS, easing: Easing.bezier(0.2, 0.72, 0.22, 1) },
      (complete) => { if (complete) runOnJS(setFinished)(true); },
    );
  }, [displayed, progress]);

  const background = useAnimatedStyle(() => ({ opacity: displayed ? Math.pow(1 - progress.value, 2.5) : 0 }));
  const artwork = useAnimatedStyle(() => {
    if (!frame) return { opacity: 0 };
    const ahead = progress.value;
    const remaining = 1 - ahead;
    return {
      left: frame.left * remaining,
      top: frame.top * remaining,
      width: origin.width * remaining + frame.width * ahead,
      height: origin.height * remaining + frame.height * ahead,
      borderRadius: origin.radius * remaining,
      opacity: displayed ? Math.min(1, remaining / 0.25) : 0,
    };
  });

  if (finished) return null;
  return (
    <View
      ref={ref}
      collapsable={false}
      onLayout={measure}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      {frame && (
        <>
          <Animated.View style={[styles.background, background]} />
          <Animated.View style={[styles.artwork, artwork]}>
            <Image
              source={{ uri: origin.artUrl }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              onDisplay={() => setDisplayed(true)}
              onError={() => setFinished(true)}
              accessible={false}
            />
          </Animated.View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  background: { ...StyleSheet.absoluteFill, backgroundColor: theme.colors.background },
  artwork: { position: "absolute", overflow: "hidden" },
});
