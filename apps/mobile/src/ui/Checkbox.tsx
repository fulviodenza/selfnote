import { Feather } from "@expo/vector-icons";
import { Pressable, StyleSheet } from "react-native";
import { hitSlop, radius } from "../theme";
import { useTheme } from "../theme-context";

const BOX = 24;

/**
 * The one checkbox: a 24 box inside a 48 touch target. Unchecked is a soft
 * outline; checked is the accent fill with a check, matching the custom
 * checkbox in the editor document.
 */
export function Checkbox({
  checked,
  onToggle,
  label,
}: {
  checked: boolean;
  onToggle: () => void;
  /** Spoken name, e.g. "Mark done". */
  label: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      hitSlop={hitSlop(BOX)}
      onPress={onToggle}
      style={[
        styles.box,
        checked
          ? { backgroundColor: colors.accent, borderColor: colors.accent }
          : { borderColor: colors.inkFaint },
      ]}
    >
      {checked ? <Feather name="check" size={16} color={colors.onAccent} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    width: BOX,
    height: BOX,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
