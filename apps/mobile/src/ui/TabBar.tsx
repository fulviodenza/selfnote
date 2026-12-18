import { Feather } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { fonts, layout, sizing, spacing } from "../theme";
import { useTheme } from "../theme-context";
import type { IconName } from "./IconButton";

export interface TabBarItem<K extends string> {
  key: K;
  label: string;
  icon: IconName;
}

/**
 * The bottom tab bar: the app's top-level places, each an icon over a label
 * (DESIGN.md §5). 56 high on the desk plane with a hairline above. The caller
 * renders it inside the root Screen, whose safe-area padding and paper
 * background give it the bottom inset on iOS. The current place is the one
 * thing in accent; the rest are inkSoft.
 *
 * Shown only on the top-level screens: the caller hides it in the editor, in
 * a pushed screen and while the keyboard is up.
 */
export function TabBar<K extends string>({
  items,
  current,
  onSelect,
}: {
  items: TabBarItem<K>[];
  current: K;
  onSelect: (key: K) => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.bar, { backgroundColor: colors.paper, borderTopColor: colors.hairline }]}
    >
      <View style={styles.inner}>
        {items.map((it) => {
          const on = it.key === current;
          const color = on ? colors.accent : colors.inkSoft;
          return (
            <Pressable
              key={it.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={it.label}
              onPress={() => onSelect(it.key)}
              style={({ pressed }) => [
                styles.item,
                pressed && { backgroundColor: colors.surfaceSunken },
              ]}
            >
              <Feather name={it.icon} size={22} color={color} />
              <Text style={[styles.label, { color }]} numberOfLines={1}>
                {it.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: sizing.tabBar, borderTopWidth: 1 },
  inner: { ...layout.column, flex: 1, flexDirection: "row" },
  item: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.xs },
  label: { fontFamily: fonts.sansMedium, fontSize: 13, lineHeight: 16 },
});
