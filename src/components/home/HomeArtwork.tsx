import { StyleSheet } from "react-native";
import { Image } from "expo-image";

const ARTWORK = {
  adCurtain: require("../../../assets/home/ad-curtain.jpg"),
  adGlass: require("../../../assets/home/ad-glass.jpg"),
  cinema: require("../../../assets/home/movie-cinema.jpg"),
  lottery: require("../../../assets/home/lottery-lotus.jpg"),
} as const;

export function HomeArtwork({ scene }: { scene: keyof typeof ARTWORK }) {
  const contentPosition = { left: "50%", top: scene === "lottery" ? "37%" : "41%" };
  return (
    <Image
      source={ARTWORK[scene]}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      contentPosition={contentPosition}
      accessible={false}
    />
  );
}
