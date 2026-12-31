/**
 * More: the fourth tab. Everything that is not a main place in the app, as
 * grouped rows (DESIGN.md §6): Library (the System shelves the web sidebar
 * keeps in its "System" group), App (Settings) and Account.
 *
 * It used to be a sheet off the Documents bar mixing all of this as a stack of
 * bordered buttons. As a screen it reads as a list of places, and Back from
 * any of them returns here.
 */
import { useMemo, useState } from "react";
import { VaultScreen } from "./VaultScreen";
import { ScrollView, StyleSheet, View } from "react-native";
import { layout, spacing } from "../theme";
import type { Palette } from "../theme";
import { useTheme } from "../theme-context";
import { ListRow, ListSection, ScreenHeader } from "../ui";
import type { Shelf } from "./ShelfScreen";

export function MoreScreen({
  email,
  onSystem,
  onSettings,
  onLogout,
}: {
  /** The signed-in address, when known. */
  email: string | null;
  onSystem: (view: "assets" | Shelf) => void;
  onSettings: () => void;
  onLogout: () => void;
}) {
  const [vaults, setVaults] = useState(false);
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.flex}>
      <ScreenHeader title="More" />
      {vaults && <VaultScreen onClose={() => setVaults(false)} />}
      <ScrollView style={styles.page} contentContainerStyle={styles.content}>
        <ListSection title="Library">
          <ListRow icon="lock" label="Vaults" chevron onPress={() => setVaults(true)} />
          <ListRow icon="paperclip" label="Assets" chevron onPress={() => onSystem("assets")} />
          <ListRow icon="archive" label="Archive" chevron onPress={() => onSystem("archive")} />
          <ListRow icon="trash-2" label="Trash" chevron onPress={() => onSystem("trash")} />
        </ListSection>
        <ListSection title="App">
          <ListRow icon="settings" label="Settings" chevron onPress={onSettings} />
        </ListSection>
        <ListSection title="Account">
          <ListRow
            icon="user"
            label={email ?? "Signed in"}
            accessibilityLabel={email ? `Signed in as ${email}` : "Signed in"}
          />
          <ListRow icon="log-out" label="Log out" onPress={onLogout} />
        </ListSection>
      </ScrollView>
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    flex: { flex: 1 },
    // The sections sit on the desk; each group of rows is a strip of page.
    page: { flex: 1, backgroundColor: colors.paper },
    content: { ...layout.column, paddingBottom: spacing.xxxl },
  });
