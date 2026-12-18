import { Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { fonts, radius, sizing, spacing } from "../theme";
import { useTheme } from "../theme-context";

export interface SegmentOption<V extends string> {
  value: V;
  label: string;
}

/**
 * Pick one of a few options in place (theme, task status, 2D or 3D). A hairline
 * track 48 high; the chosen segment gets the selection wash with accent text,
 * the same as a selected chip. By default the segments share the width; `fit`
 * sizes each to its label instead, for a control that sits beside others.
 */
export function SegmentedControl<V extends string>({
  options,
  value,
  onChange,
  fit = false,
  accessibilityLabel,
  style,
}: {
  options: SegmentOption<V>[];
  value: V;
  onChange: (value: V) => void;
  fit?: boolean;
  accessibilityLabel?: string;
  style?: ViewStyle;
}) {
  const { colors, type } = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      style={[styles.track, { borderColor: colors.hairline }, fit && styles.fitTrack, style]}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={o.label}
            onPress={() => onChange(o.value)}
            // The segment is drawn 38 high inside the 48 track; the slop makes
            // the whole height of the track its target.
            hitSlop={{ top: SEGMENT_SLOP, bottom: SEGMENT_SLOP }}
            style={({ pressed }) => [
              styles.segment,
              fit ? styles.fitSegment : styles.fillSegment,
              {
                backgroundColor: on
                  ? colors.accentWash
                  : pressed
                    ? colors.surfaceSunken
                    : "transparent",
              },
            ]}
          >
            <Text
              style={[
                type.label,
                { color: on ? colors.accent : colors.inkSoft },
                on && { fontFamily: fonts.sansSemiBold },
              ]}
              numberOfLines={1}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const SEGMENT_H = sizing.minTarget - 2 * spacing.xs - 2; // 48 overall with the padding and border
const SEGMENT_SLOP = (sizing.minTarget - SEGMENT_H) / 2;

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    minHeight: sizing.minTarget,
    padding: spacing.xs,
    gap: spacing.xs,
    borderWidth: 1,
    borderRadius: radius.sm,
  },
  fitTrack: { alignSelf: "flex-start" },
  segment: {
    minHeight: SEGMENT_H,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: spacing.xs,
  },
  fillSegment: { flex: 1 },
  fitSegment: { paddingHorizontal: spacing.md, minWidth: sizing.minTarget },
});
