import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { layout, sizing, spacing } from "../theme";
import { useTheme } from "../theme-context";

/**
 * The header of a top-level screen (Pages, Tasks, Graph, More): the title in
 * the serif at 28 on the left and at most two actions on the right, on the
 * desk plane (DESIGN.md §5). No bottom border: the screen draws the hairline
 * where its content (the page plane) begins, which may be below a search
 * field or a filter row that also belongs to the desk.
 *
 * Pushed screens (editor, shelves, settings, history) use the 56 bar with a
 * back button instead.
 */
export function ScreenHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  const { colors, type } = useTheme();
  return (
    <View style={{ backgroundColor: colors.paper }}>
      <View style={styles.inner}>
        <Text style={[type.title, styles.title]} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {actions ? <View style={styles.actions}>{actions}</View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  inner: {
    ...layout.column,
    flexDirection: "row",
    alignItems: "center",
    minHeight: sizing.bar,
    paddingLeft: spacing.gutter,
    paddingRight: spacing.md,
    paddingTop: spacing.sm,
  },
  title: { flex: 1 },
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
});
