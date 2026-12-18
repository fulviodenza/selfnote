import { StyleSheet, Text, View } from "react-native";
import { layout, radius, sizing, spacing } from "../theme";
import { useTheme } from "../theme-context";
import { Button } from "./Button";

/*
 * The three states every list has (docs/DESIGN.md F9): loading keeps the
 * shape of the list with skeleton rows instead of a bare spinner over a blank
 * page; empty is one line plus at most one action; error says what happened
 * and offers Retry.
 */

/** Placeholder rows while a list loads. Static: no shimmer to turn off. */
export function SkeletonRows({ count = 6 }: { count?: number }) {
  const { colors } = useTheme();
  return (
    <View style={layout.column} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.row, { borderBottomColor: colors.hairline }]}>
          <View style={[styles.dot, { backgroundColor: colors.surfaceSunken }]} />
          {/* Varied widths so it reads as a list of names, not a grid. */}
          <View
            style={[
              styles.bar,
              { backgroundColor: colors.surfaceSunken, width: `${45 + ((i * 23) % 40)}%` },
            ]}
          />
        </View>
      ))}
    </View>
  );
}

/** One serif line and, optionally, the one action that fixes it. */
export function EmptyState({
  line,
  hint,
  actionLabel,
  onAction,
  loading,
}: {
  line: string;
  /** A quieter second line, when the first needs explaining. */
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
  loading?: boolean;
}) {
  const { colors, type } = useTheme();
  return (
    <View style={styles.center}>
      <Text style={[type.docTitle, styles.text, { color: colors.inkSoft }]}>{line}</Text>
      {hint ? <Text style={[type.meta, styles.text]}>{hint}</Text> : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} loading={loading} style={styles.action} />
      ) : null}
    </View>
  );
}

/** What went wrong, and Retry. */
export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { colors, type } = useTheme();
  return (
    <View style={styles.center}>
      <Text style={[type.body, styles.text, { color: colors.danger }]}>{message}</Text>
      <Button variant="secondary" icon="refresh-cw" label="Retry" onPress={onRetry} style={styles.action} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: sizing.row,
    paddingHorizontal: spacing.gutter,
    borderBottomWidth: 1,
  },
  dot: { width: 20, height: 20, borderRadius: radius.sm },
  bar: { height: 12, borderRadius: radius.sm },
  center: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    padding: spacing.xxl,
  },
  text: { textAlign: "center" },
  action: { marginTop: spacing.lg, alignSelf: "center" },
});
