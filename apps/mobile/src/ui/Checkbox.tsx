import { Feather } from "@expo/vector-icons";
import { Pressable, StyleSheet } from "react-native";
import { hitSlop } from "../theme";
import { useTheme } from "../theme-context";

const BOX = 22;

/**
 * The one checkbox: a 22 box, radius 6, inside a 48 touch target. Unchecked
 * is a 1.5 ink faint outline; checked is an ink fill with an on-accent check,
 * matching the to-do box in the editor document.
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
      {checked ? <Feather name="check" size={15} color={colors.onAccent} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: {
    width: BOX,
    height: BOX,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
