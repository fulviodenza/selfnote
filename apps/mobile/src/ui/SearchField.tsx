import { useRef } from "react";
import { Feather } from "@expo/vector-icons";
import { Pressable, StyleSheet, TextInput, View, type ViewStyle } from "react-native";
import { radius, shadow, sizing, spacing } from "../theme";
import { useTheme } from "../theme-context";

/**
 * The search field on the desk (DESIGN.md, Pages): 46 high, radius 12,
 * `raised` with a hairline ring and a faint lift, a search glyph and Inter 16.
 * A clear button appears once there is text.
 */
export function SearchField({
  value,
  onChangeText,
  placeholder,
  style,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  style?: ViewStyle;
}) {
  const { colors, type } = useTheme();
  const input = useRef<TextInput>(null);
  return (
    <Pressable
      onPress={() => input.current?.focus()}
      accessible={false}
      style={[
        styles.field,
        { backgroundColor: colors.raised, borderColor: colors.hairline },
        shadow.raised,
        style,
      ]}
    >
      <Feather name="search" size={18} color={colors.inkSoft} />
      <TextInput
        ref={input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.inkSoft}
        accessibilityLabel={placeholder}
        autoCorrect={false}
        returnKeyType="search"
        style={[styles.input, { color: colors.ink, fontFamily: type.body.fontFamily }]}
      />
      {value ? (
        <Pressable
          onPress={() => onChangeText("")}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={12}
          style={styles.clear}
        >
          <Feather name="x" size={16} color={colors.inkSoft} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: sizing.search,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  input: { flex: 1, height: "100%", fontSize: 16, paddingVertical: 0 },
  clear: { width: 24, height: 24, alignItems: "center", justifyContent: "center", marginRight: -spacing.xs },
});
