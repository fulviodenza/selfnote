import { Feather } from "@expo/vector-icons";
import { Pressable, StyleSheet, type ViewStyle } from "react-native";
import { hitSlop, radius, sizing } from "../theme";
import { useTheme } from "../theme-context";

/** A Feather glyph name (e.g. "x", "plus", "refresh-cw", "copy"). */
export type IconName = React.ComponentProps<typeof Feather>["name"];

export interface IconButtonProps {
  /** A Feather icon name, e.g. "settings", "chevron-left", "plus", "x". */
  icon: IconName;
  onPress: () => void;
  label: string;
  active?: boolean;
  /** "danger" paints the glyph in the destructive hue (delete-forever actions). */
  tone?: "default" | "danger";
  disabled?: boolean;
  style?: ViewStyle;
}

/** 44px visual square (radius 12) inside a 48px touch target; the hover fill when pressed. */
export function IconButton({
  icon,
  onPress,
  label,
  active = false,
  tone = "default",
  disabled = false,
  style,
}: IconButtonProps) {
  const { colors } = useTheme();
  const color = disabled
    ? colors.inkFaint
    : tone === "danger"
      ? colors.danger
      : active
        ? colors.accent
        : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={hitSlop(sizing.iconVisual)}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: pressed ? colors.hover : "transparent" },
        style,
      ]}
    >
      <Feather name={icon} size={22} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    width: sizing.iconVisual,
    height: sizing.iconVisual,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
});
