import { Feather } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import * as Haptics from "expo-haptics";
import { radius, sizing, spacing } from "../theme";
import { useTheme } from "../theme-context";
import type { Palette } from "../theme";
import type { IconName } from "./IconButton";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "destructive";

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
  /** Optional leading Feather icon name (e.g. "plus"). */
  icon?: IconName;
}

/**
 * The one Button. Heights and press states come from the theme so every screen
 * gets the same touch targets (52 primary / 48 others) and real press feedback.
 * Primary is ink with on-accent text (there is no brand hue); secondary is the
 * surface with a hairline ring; ghost is text with the hover fill when pressed.
 */
export function Button({
  label,
  onPress,
  variant = "primary",
  disabled = false,
  loading = false,
  style,
  icon,
}: ButtonProps) {
  const { colors, type } = useTheme();
  const isPrimary = variant === "primary";
  const height = isPrimary ? sizing.buttonPrimary : sizing.buttonSecondary;

  const handlePress = () => {
    if (isPrimary || variant === "destructive") {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    }
    onPress();
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading }}
      disabled={disabled || loading}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.base,
        { height, borderRadius: radius.md },
        variantStyle(colors, variant, pressed, disabled),
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isPrimary ? colors.onAccent : colors.accent} />
      ) : (
        <View style={styles.content}>
          {icon ? (
            <Feather name={icon} size={18} color={textColor(colors, variant, disabled)} />
          ) : null}
          <Text style={[type.button, { color: textColor(colors, variant, disabled) }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

function variantStyle(colors: Palette, v: ButtonVariant, pressed: boolean, disabled: boolean): ViewStyle {
  if (disabled) return { backgroundColor: colors.surfaceSunken };
  switch (v) {
    case "primary":
      return { backgroundColor: pressed ? colors.accentPressed : colors.accent };
    case "secondary":
      return {
        backgroundColor: pressed ? colors.hover : colors.surface,
        borderWidth: 1,
        borderColor: colors.hairline,
      };
    case "destructive":
      return { backgroundColor: pressed ? colors.dangerWash : "transparent" };
    case "ghost":
    default:
      return { backgroundColor: pressed ? colors.hover : "transparent" };
  }
}

function textColor(colors: Palette, v: ButtonVariant, disabled: boolean): string {
  if (disabled) return colors.inkFaint;
  if (v === "primary") return colors.onAccent;
  if (v === "destructive") return colors.danger;
  if (v === "ghost") return colors.ink;
  return colors.ink;
}

const styles = StyleSheet.create({
  base: { alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg },
  content: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
});
