import { StyleSheet, Text, View } from "react-native";
import { radius, spacing } from "../theme";
import { useTheme } from "../theme-context";

export type SyncState = "connecting" | "connected" | "disconnected" | "offline";

/**
 * A labelled sync indicator (a bare dot is a puzzle, so the state is named):
 * a 6 dot in the state's colour and the word in ink soft at 13. The editor
 * says "Saved" when the room is connected; the page list says "Synced"
 * (`connectedWord`).
 */
export function StatusDot({
  state,
  showLabel = true,
  connectedWord = "Saved",
}: {
  state: SyncState;
  showLabel?: boolean;
  connectedWord?: string;
}) {
  const { colors, type } = useTheme();
  const map: Record<SyncState, { color: string; word: string }> = {
    connecting: { color: colors.warn, word: "Syncing" },
    connected: { color: colors.live, word: connectedWord },
    disconnected: { color: colors.danger, word: "Offline" },
    offline: { color: colors.inkFaint, word: "Offline" },
  };
  const { color, word } = map[state];
  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityLabel={`Sync status: ${word}`}
    >
      <View style={[styles.dot, { backgroundColor: color }]} />
      {showLabel ? <Text style={type.meta}>{word}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", alignItems: "center", gap: 6, marginHorizontal: spacing.xs },
  dot: { width: 6, height: 6, borderRadius: radius.full },
});
