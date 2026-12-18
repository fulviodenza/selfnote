import type { ReactNode } from "react";
import { Feather } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { radius, sizing, spacing } from "../theme";
import { useTheme } from "../theme-context";
import type { IconName } from "./IconButton";

export interface SheetItemProps {
  label: string;
  onPress: () => void;
  /** A Feather glyph at 20, before the label. */
  icon?: IconName;
  /** Something other than a glyph in the icon slot (a priority mark, an emoji). */
  leading?: ReactNode;
  /** "danger" for destructive actions: the label and icon in the danger hue. */
  tone?: "default" | "danger";
  disabled?: boolean;
  /** Working: a spinner replaces the trailing slot and presses are ignored. */
  loading?: boolean;
  /** The current choice in a pick-one list: a check at the end. */
  selected?: boolean;
  /** Anything after the label (a secondary icon button). */
  trailing?: ReactNode;
  accessibilityLabel?: string;
}

/**
 * One action in an action sheet (DESIGN.md §5): 52 high, a 20 icon, the label
 * at 16, no border, a pressed tint. Action sheets are lists of these in groups
 * split by SheetSeparator, the destructive group last. A Button is kept only
 * for the one committing action of a form sheet (Save, Create link).
 *
 * It bleeds into the sheet's side padding by `spacing.md` so the icon lines up
 * with the sheet title while the pressed tint still has room around the text.
 */
export function SheetItem({
  label,
  onPress,
  icon,
  leading,
  tone = "default",
  disabled = false,
  loading = false,
  selected = false,
  trailing,
  accessibilityLabel,
}: SheetItemProps) {
  const { colors, type } = useTheme();
  const color = disabled ? colors.inkFaint : tone === "danger" ? colors.danger : colors.ink;
  const iconColor = disabled ? colors.inkFaint : tone === "danger" ? colors.danger : colors.inkSoft;
  const main = (
    <>
      {leading ? (
        <View style={styles.icon}>{leading}</View>
      ) : icon ? (
        <View style={styles.icon}>
          <Feather name={icon} size={20} color={iconColor} />
        </View>
      ) : null}
      <Text style={[type.body, styles.label, { color }]} numberOfLines={1}>
        {label}
      </Text>
      {loading ? <ActivityIndicator color={colors.accent} /> : null}
      {!loading && selected ? <Feather name="check" size={20} color={colors.accent} /> : null}
    </>
  );
  const a11y = {
    accessibilityRole: "button" as const,
    accessibilityLabel: accessibilityLabel ?? label,
    accessibilityState: { disabled: disabled || loading, selected },
    disabled: disabled || loading,
    onPress,
  };
  if (!trailing) {
    return (
      <Pressable
        {...a11y}
        style={({ pressed }) => [
          styles.item,
          { backgroundColor: pressed ? colors.surfaceSunken : "transparent" },
        ]}
      >
        {main}
      </Pressable>
    );
  }
  /*
   * With a trailing control the row is a plain View and the two pressables are
   * siblings: nested inside one accessible Pressable, VoiceOver reads the row
   * as a single button and the trailing control cannot be reached.
   */
  return (
    <View style={styles.item}>
      <Pressable
        {...a11y}
        style={({ pressed }) => [
          styles.main,
          { backgroundColor: pressed ? colors.surfaceSunken : "transparent" },
        ]}
      >
        {main}
      </Pressable>
      {trailing}
    </View>
  );
}

/** The hairline between groups of SheetItems. */
export function SheetSeparator() {
  const { colors } = useTheme();
  return <View style={[styles.separator, { backgroundColor: colors.hairline }]} />;
}

const styles = StyleSheet.create({
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: sizing.row,
    marginHorizontal: -spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
  },
  main: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: sizing.row,
    borderRadius: radius.sm,
  },
  icon: { width: 24, alignItems: "center", justifyContent: "center" },
  label: { flex: 1 },
  separator: { height: 1, marginVertical: spacing.sm },
});
