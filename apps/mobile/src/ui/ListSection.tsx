import type { ReactNode } from "react";
import { Feather } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { sizing, spacing } from "../theme";
import { useTheme } from "../theme-context";
import type { IconName } from "./IconButton";

/**
 * A titled group of rows on a list screen (More, Settings): the title in the
 * label style, sentence case, then the rows edge to edge between hairlines.
 * No card around them; the hairlines are the structure (DESIGN.md §5).
 *
 * `padded` is for a group that holds a form rather than rows: the children
 * then sit inside the screen gutter with the form's vertical rhythm.
 */
export function ListSection({
  title,
  children,
  padded = false,
}: {
  title: string;
  children: ReactNode;
  padded?: boolean;
}) {
  const { colors, type } = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[type.label, styles.title]} accessibilityRole="header">
        {title}
      </Text>
      <View
        style={[
          styles.body,
          { borderTopColor: colors.hairlineSoft, backgroundColor: colors.surface },
          padded && [styles.padded, { borderBottomColor: colors.hairlineSoft }],
        ]}
      >
        {children}
      </View>
    </View>
  );
}

export interface ListRowProps {
  label: string;
  /** A Feather glyph at 20, before the label. */
  icon?: IconName;
  /** Quiet text after the label (a count, a value). */
  detail?: string;
  /** Omit for a row that only shows something (the signed-in email). */
  onPress?: () => void;
  /** "danger" for destructive actions. */
  tone?: "default" | "danger";
  /** A chevron at the end: the row opens another screen. */
  chevron?: boolean;
  accessibilityLabel?: string;
}

/** One row of a ListSection: 52 high, icon 20, label 16, a hairline below. */
export function ListRow({
  label,
  icon,
  detail,
  onPress,
  tone = "default",
  chevron = false,
  accessibilityLabel,
}: ListRowProps) {
  const { colors, type } = useTheme();
  const color = tone === "danger" ? colors.danger : colors.ink;
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          borderBottomColor: colors.hairlineSoft,
          backgroundColor: pressed ? colors.hover : colors.surface,
        },
      ]}
    >
      {icon ? (
        <View style={styles.icon}>
          <Feather name={icon} size={20} color={tone === "danger" ? colors.danger : colors.inkSoft} />
        </View>
      ) : null}
      <Text style={[type.body, styles.label, { color }]} numberOfLines={1}>
        {label}
      </Text>
      {detail ? <Text style={type.meta}>{detail}</Text> : null}
      {chevron ? <Feather name="chevron-right" size={20} color={colors.inkFaint} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: spacing.xxl },
  title: { paddingHorizontal: spacing.gutter, paddingBottom: spacing.sm },
  body: { borderTopWidth: 1 },
  padded: {
    paddingHorizontal: spacing.gutter,
    paddingVertical: spacing.lg,
    gap: spacing.md,
    borderBottomWidth: 1,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: sizing.row,
    paddingHorizontal: spacing.gutter,
    borderBottomWidth: 1,
  },
  icon: { width: 24, alignItems: "center" },
  label: { flex: 1 },
});
