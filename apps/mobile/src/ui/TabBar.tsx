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
 * (DESIGN.md, Tab bar). 56 high on `surface` with a `hairlineSoft` line above,
 * so the Pages list sheet runs down behind it. The current place is ink at
 * 600; the rest are ink soft at 500. Labels 12. The root Screen paints the
 * iOS bottom inset `surface` too, so the bar reaches the edge.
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
      style={[styles.bar, { backgroundColor: colors.surface, borderTopColor: colors.hairlineSoft }]}
    >
      <View style={styles.inner}>
        {items.map((it) => {
          const on = it.key === current;
          const color = on ? colors.ink : colors.inkSoft;
          return (
            <Pressable
              key={it.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={it.label}
              onPress={() => onSelect(it.key)}
              style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.hover }]}
            >
              <Feather name={it.icon} size={22} color={color} />
              <Text
                style={[styles.label, { color, fontFamily: on ? fonts.sansSemiBold : fonts.sansMedium }]}
                numberOfLines={1}
              >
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
  inner: { ...layout.column, flex: 1, flexDirection: "row", paddingHorizontal: spacing.sm },
  item: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3, borderRadius: 12 },
  label: { fontSize: 12, lineHeight: 15 },
});
