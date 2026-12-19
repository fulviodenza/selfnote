import type { ReactNode } from "react";
import { Platform, SafeAreaView, StatusBar, StyleSheet, View } from "react-native";
import { useTheme } from "../theme-context";

/**
 * Root screen wrapper: the desk (`paper`) or, for a screen that is all sheet
 * (the editor), `surface`; plus the Android status-bar inset.
 *
 * `bottomColor` paints the iOS home-indicator inset under the content, so a
 * tab bar on `surface` runs to the bottom edge instead of stopping above a
 * strip of desk. The two halves behind the safe area are what show in the
 * insets; the body itself is painted the screen colour.
 */
export function Screen({
  children,
  surface = false,
  bottomColor,
}: {
  children: ReactNode;
  surface?: boolean;
  bottomColor?: string;
}) {
  const { colors } = useTheme();
  const bg = surface ? colors.surface : colors.paper;
  return (
    <View style={[styles.root, { backgroundColor: bg }]}>
      {bottomColor ? (
        <View
          pointerEvents="none"
          style={[styles.bottomHalf, { backgroundColor: bottomColor }]}
        />
      ) : null}
      <SafeAreaView
        style={[
          styles.root,
          { paddingTop: Platform.OS === "android" ? StatusBar.currentHeight ?? 0 : 0 },
        ]}
      >
        <View style={[styles.body, { backgroundColor: bg }]}>{children}</View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { flex: 1 },
  bottomHalf: { position: "absolute", left: 0, right: 0, bottom: 0, height: "50%" },
});
