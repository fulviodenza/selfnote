import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, type ViewStyle } from "react-native";
import { fonts, sizing, tint as tintOf, type TintName } from "../theme";
import { useTheme } from "../theme-context";

export interface ChipProps {
  label: string;
  onPress?: () => void;
  /** The chosen filter: the ink chip (ink fill, on-accent text). */
  selected?: boolean;
  /**
   * A content tint (a label's, from labelColors): the tint's bg with its ink.
   * Without one the chip is neutral, raised with a hairline ring.
   */
  tint?: TintName;
  accessibilityLabel?: string;
  /** Optional leading element (an icon). */
  leading?: ReactNode;
  style?: ViewStyle;
}

/**
 * The one chip: filters, labels, quick choices. 30 high, radius 9, Inter
 * 13.5 / 500. Idle is neutral (raised, hairline ring) or a label's tint;
 * chosen is always the ink chip, so the current filter reads the same
 * whatever its colour. Mirrors the Pages label row in the v2 mockup.
 */
export function Chip({
  label,
  onPress,
  selected = false,
  tint,
  accessibilityLabel,
  leading,
  style,
}: ChipProps) {
  const { colors } = useTheme();
  const t = tint ? tintOf(colors, tint) : null;
  const bg = selected ? colors.accent : t ? t.bg : colors.raised;
  const fg = selected ? colors.onAccent : t ? t.ink : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      disabled={!onPress}
      // 30 drawn, 46 to tap: vertical only, so neighbours in a row do not overlap.
      hitSlop={{ top: 8, bottom: 8, left: 2, right: 2 }}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: bg },
        !selected && !t && { borderWidth: 1, borderColor: colors.hairline },
        pressed && styles.pressed,
        style,
      ]}
    >
      {leading}
      <Text style={[styles.text, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    height: sizing.chip,
    paddingHorizontal: 12,
    borderRadius: 9,
  },
  pressed: { opacity: 0.8 },
  text: { fontFamily: fonts.sansMedium, fontSize: 13.5, lineHeight: 18 },
});
