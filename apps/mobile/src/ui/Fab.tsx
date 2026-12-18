import { Feather } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import { radius, shadow, sizing } from "../theme";
import { useTheme } from "../theme-context";
import type { IconName } from "./IconButton";

/**
 * The floating action button: a 56 accent circle with one glyph, carrying the
 * one floating shadow (DESIGN.md §4). The caller positions it (Pages puts it
 * bottom right, 16 above the tab bar) and pads its list by what it covers.
 */
export function Fab({
  label,
  onPress,
  icon = "plus",
  loading = false,
  style,
}: {
  /** Spoken name; the button itself shows only the glyph. */
  label: string;
  onPress: () => void;
  icon?: IconName;
  loading?: boolean;
  style?: ViewStyle;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: loading }}
      disabled={loading}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        onPress();
      }}
      style={({ pressed }) => [
        styles.fab,
        { backgroundColor: pressed ? colors.accentPressed : colors.accent },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={colors.onAccent} />
      ) : (
        <Feather name={icon} size={24} color={colors.onAccent} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    width: sizing.fab,
    height: sizing.fab,
    borderRadius: radius.full,
    alignItems: "center",
    justifyContent: "center",
    ...shadow.floating,
  },
});
