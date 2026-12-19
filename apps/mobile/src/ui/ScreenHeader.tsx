import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { layout, sizing, spacing } from "../theme";
import { useTheme } from "../theme-context";

/**
 * The header of a top-level screen (Pages, Tasks, Graph, More): the title in
 * Newsreader 34 on the left and at most a sync state and two actions on the
 * right, on the desk (DESIGN.md, Pages). No border: the screen's content
 * (the sheet) starts below it, after any search field or filter row that
 * also belongs to the desk.
 *
 * Pushed screens (editor, shelves, settings, history) use the 56 bar with a
 * back button instead.
 */
export function ScreenHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  const { colors, type } = useTheme();
  return (
    <View style={{ backgroundColor: colors.paper }}>
      <View style={styles.inner}>
        <Text style={[type.screenTitle, styles.title]} numberOfLines={1} accessibilityRole="header">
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
    paddingTop: spacing.md,
  },
  title: { flex: 1 },
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
});
