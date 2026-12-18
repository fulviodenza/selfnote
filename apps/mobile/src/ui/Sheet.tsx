import { useEffect, useRef, type ReactNode } from "react";
import {
  Animated,
  BackHandler,
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { radius, scrim, shadow, spacing } from "../theme";
import { useTheme } from "../theme-context";
import { IconButton } from "./IconButton";

/**
 * Bottom sheet: a scrim + a surface panel with a grabber and a close button.
 * Mount/unmount is controlled by the caller. Slides in on mount; dragging the
 * grabber/header (or tapping the scrim / X) slides it out, and a downward
 * fling anywhere on the handle dismisses. Content scrolls when taller than
 * the height cap.
 *
 * Android back closes the sheet (not the screen behind it), and the panel
 * rides above the keyboard on iOS. Pass `modal` when the sheet is rendered
 * inside a small container (a row, a toolbar): it then lifts into a
 * transparent Modal so its scrim covers the whole screen.
 */
export function Sheet({
  title,
  onClose,
  children,
  scroll = true,
  modal = false,
  list = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Wrap children in a ScrollView (default). Pass false for self-scrolling content. */
  scroll?: boolean;
  /** Render in a transparent Modal, for sheets mounted inside a small container. */
  modal?: boolean;
  /**
   * An action sheet built from SheetItems: no gap between the children, so the
   * 52 rows sit flush and only SheetSeparator splits them into groups.
   */
  list?: boolean;
}) {
  const { colors, type } = useTheme();
  const screenH = Dimensions.get("window").height;
  const translateY = useRef(new Animated.Value(screenH)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const close = useRef(() => {
    Animated.timing(translateY, {
      toValue: Dimensions.get("window").height,
      duration: 180,
      useNativeDriver: true,
    }).start(() => onCloseRef.current());
  }).current;

  // Back closes the sheet first. Handlers run last-registered first, so this
  // beats the screen-level handler behind it. A Modal gets back through
  // onRequestClose instead, so it does not register here.
  useEffect(() => {
    if (modal) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [modal, close]);

  useEffect(() => {
    Animated.spring(translateY, {
      toValue: 0,
      useNativeDriver: true,
      damping: 24,
      stiffness: 260,
      mass: 0.9,
    }).start();
  }, [translateY]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 4 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_e, g) => {
        if (g.dy > 0) translateY.setValue(g.dy);
      },
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 120 || g.vy > 0.8) close();
        else
          Animated.spring(translateY, {
            toValue: 0,
            useNativeDriver: true,
            damping: 24,
            stiffness: 260,
            mass: 0.9,
          }).start();
      },
      onPanResponderTerminate: () => {
        Animated.spring(translateY, { toValue: 0, useNativeDriver: true }).start();
      },
    }),
  ).current;

  const body = scroll ? (
    <ScrollView
      style={list ? styles.listBleed : undefined}
      contentContainerStyle={[styles.content, list && styles.listContent]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.content, list && [styles.listBleed, styles.listContent]]}>{children}</View>
  );

  const sheet = (
    <KeyboardAvoidingView
      style={styles.overlay}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Pressable style={styles.scrim} onPress={close} accessibilityLabel="Close" />
      <Animated.View
        style={[
          styles.panel,
          { backgroundColor: colors.surface, maxHeight: screenH * 0.88, transform: [{ translateY }] },
        ]}
      >
        <View {...pan.panHandlers}>
          <View style={[styles.grabber, { backgroundColor: colors.hairline }]} />
          <View style={styles.header}>
            <Text style={type.title}>{title}</Text>
            <IconButton icon="x" label="Close" onPress={close} />
          </View>
        </View>
        {body}
      </Animated.View>
    </KeyboardAvoidingView>
  );

  if (!modal) return sheet;
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      {sheet}
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, justifyContent: "flex-end" },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: scrim },
  panel: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.xxl,
    paddingTop: spacing.xxl,
    ...shadow.floating,
  },
  content: { gap: spacing.lg, paddingBottom: spacing.xxxl, paddingTop: spacing.lg },
  // SheetItems bleed by spacing.md into the side padding (see SheetItem).
  // The scroller widens by the same amount so it does not clip them.
  listBleed: { marginHorizontal: -spacing.md },
  listContent: { gap: 0, paddingTop: spacing.sm, paddingHorizontal: spacing.md },
  grabber: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: radius.full,
    marginBottom: spacing.sm,
  },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});
