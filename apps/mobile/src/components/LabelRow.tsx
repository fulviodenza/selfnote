/**
 * Page labels (mobile): the data and the sheet behind the label chips in the
 * page head. Mobile parity for web's LabelBar (apps/web/src/LabelBar.tsx):
 * add and remove over the workspace vocabulary, rename and delete a label,
 * and an AI "Suggest" flow whose suggestions are only saved when accepted.
 *
 * The chips themselves are drawn in the editor document (editorHtml.ts), so
 * they scroll with the title. This component loads the page's labels, reports
 * them up with `onLabels`, and shows the sheet while `open`. Each chip is in
 * its label's tint (labelTint in @selfnote/core, the same on web).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Feather } from "@expo/vector-icons";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { api, type BulkLabelStatus, type Label, type LabelSuggestion } from "../api";
import { labelColors, radius, sizing, spacing, type Palette, type TypeRoles } from "../theme";
import { Button, IconButton, Sheet, SheetItem, SheetSeparator } from "../ui";
import { useTheme } from "../theme-context";

/**
 * Entry point for the bulk "label everything" job (mobile parity for web's
 * BulkLabelButton), shown on the document list; polls progress while running.
 */
export function BulkLabelButton({
  workspaceId,
  onError,
}: {
  workspaceId: string;
  onError?: (message: string) => void;
}) {
  const { colors, type } = useTheme();
  const styles = useMemo(() => makeStyles(colors, type), [colors, type]);
  const [status, setStatus] = useState<BulkLabelStatus | null>(null);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const s = await api.bulkLabelStatus(workspaceId);
        if (!alive) return;
        setStatus(s);
        if (s.running) timer = setTimeout(tick, 2000);
      } catch {
        /* older server / offline: leave idle */
      }
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [workspaceId, status?.running]);

  const start = async () => {
    try {
      setStatus(await api.bulkLabelStart(workspaceId));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      onError?.(
        /no ai provider/i.test(msg)
          ? "No AI provider configured."
          : /already running/i.test(msg)
            ? "Bulk labeling is already running."
            : "Couldn't start bulk labeling.",
      );
    }
  };

  const label = status?.running
    ? `Labeling ${status.done}/${status.total}…`
    : status && status.total > 0 && status.done === status.total
      ? `Labeled ${status.labeled} notes`
      : "Label all notes with AI";

  return (
    <Pressable
      style={({ pressed }) => [styles.bulkBtn, pressed && { backgroundColor: colors.hover }]}
      onPress={() =>
        // It reads and tags the whole workspace, so ask before starting.
        Alert.alert(
          "Label all notes with AI?",
          "The AI reads every unlabeled page and adds labels to it. This can take a while.",
          [
            { text: "Cancel", style: "cancel" },
            { text: "Start", onPress: () => void start() },
          ],
        )
      }
      disabled={status?.running ?? false}
      hitSlop={{ top: 8, bottom: 8 }}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {status?.running ? (
        <ActivityIndicator size="small" color={colors.ink} />
      ) : (
        <Feather name="zap" size={14} color={colors.inkSoft} />
      )}
      <Text style={styles.bulkText}>{label}</Text>
    </Pressable>
  );
}

/** A page's labels plus the sheet to change them. Renders only the sheet. */
export function PageLabels({
  docId,
  workspaceId,
  aiAvailable,
  getText,
  open,
  onClose,
  onLabels,
  onError,
}: {
  docId: string;
  workspaceId: string;
  aiAvailable: boolean;
  /** The note's current text/Markdown (for the AI suggester). */
  getText: () => Promise<string>;
  /** The sheet is showing. */
  open: boolean;
  onClose: () => void;
  /** The page's labels, reported on load and after every change. */
  onLabels: (labels: Label[]) => void;
  onError?: (message: string) => void;
}) {
  const { colors, type } = useTheme();
  const styles = useMemo(() => makeStyles(colors, type), [colors, type]);

  const [labels, setLabels] = useState<Label[]>([]);
  const [all, setAll] = useState<Label[]>([]);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<LabelSuggestion[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  // What just happened, said inside the sheet: the app's toast is drawn under
  // this Modal and would not be seen.
  const [note, setNote] = useState<string | null>(null);
  const report = (message: string) => (open ? setNote(message) : onError?.(message));
  // Manage mode: the label being renamed/deleted in the sheet.
  const [editing, setEditing] = useState<Label | null>(null);
  // Delete needs a second tap; any change of the label being edited disarms it.
  const [deleteArmed, setDeleteArmed] = useState(false);
  useEffect(() => setDeleteArmed(false), [editing?.id]);

  useEffect(() => {
    onLabels(labels);
  }, [labels, onLabels]);

  const reload = useCallback(async () => {
    try {
      const [mine, vocab] = await Promise.all([
        api.getDocLabels(docId),
        api.listLabels(workspaceId),
      ]);
      setLabels(mine);
      setAll(vocab);
    } catch {
      /* offline / older server: hide quietly */
    }
  }, [docId, workspaceId]);

  useEffect(() => {
    setSuggestions([]);
    void reload();
  }, [reload]);

  const save = async (ids: string[]) => {
    try {
      setLabels(await api.setDocLabels(docId, ids));
    } catch {
      report("Couldn't update labels.");
      void reload();
    }
  };

  const toggle = (label: Label) => {
    const has = labels.some((l) => l.id === label.id);
    const ids = has
      ? labels.filter((l) => l.id !== label.id).map((l) => l.id)
      : [...labels.map((l) => l.id), label.id];
    void save(ids);
  };

  const saveEdit = async () => {
    if (!editing) return;
    try {
      const updated = await api.updateLabel(editing.id, { name: editing.name.trim() });
      setAll((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      setLabels((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      setEditing(null);
    } catch {
      report("Couldn't update the label.");
    }
  };

  /** Delete the label from the workspace, detaching it from every note. */
  const removeLabel = async () => {
    if (!editing) return;
    try {
      await api.deleteLabel(editing.id);
      setAll((prev) => prev.filter((l) => l.id !== editing.id));
      setLabels((prev) => prev.filter((l) => l.id !== editing.id));
      setEditing(null);
    } catch {
      report("Couldn't delete the label.");
    }
  };

  const closeSheet = () => {
    setNote(null);
    setEditing(null);
    onClose();
  };

  const createFromQuery = async () => {
    const name = query.trim();
    if (!name) return;
    try {
      const label = await api.createLabel(workspaceId, name);
      setAll((prev) => (prev.some((l) => l.id === label.id) ? prev : [...prev, label]));
      await save([...labels.map((l) => l.id), label.id]);
      setQuery("");
    } catch {
      report("Couldn't create the label.");
    }
  };

  const suggest = async () => {
    if (suggesting) return;
    setNote(null);
    setSuggesting(true);
    try {
      const text = await getText();
      const got = await api.suggestLabels(docId, text);
      const attached = new Set(labels.map((l) => l.name.toLowerCase()));
      const fresh = got.filter((s) => !attached.has(s.name.toLowerCase()));
      setSuggestions(fresh);
      if (fresh.length === 0) report("No new label suggestions.");
    } catch {
      report("Couldn't get label suggestions.");
    } finally {
      setSuggesting(false);
    }
  };

  const accept = async (s: LabelSuggestion) => {
    try {
      const label = s.existing_id
        ? { id: s.existing_id }
        : await api.createLabel(workspaceId, s.name);
      await save([...labels.map((l) => l.id), label.id]);
      setSuggestions((prev) => prev.filter((x) => x.name !== s.name));
      void reload();
    } catch {
      report("Couldn't add the label.");
    }
  };

  const q = query.trim().toLowerCase();
  const filtered = all.filter((l) => !q || l.name.toLowerCase().includes(q));
  const exactExists = all.some((l) => l.name.toLowerCase() === q);

  return (
    // The Modal lifts the sheet over the whole screen, WebView included.
    <Modal visible={open} transparent animationType="none" onRequestClose={closeSheet}>
      {open ? (
        <Sheet title="Labels" onClose={closeSheet} scroll={false}>
          <TextInput
            style={styles.input}
            value={query}
            placeholder="Filter or create…"
            placeholderTextColor={colors.inkSoft}
            onChangeText={setQuery}
            onSubmitEditing={() => {
              if (q && !exactExists) void createFromQuery();
            }}
          />
          {editing ? (
            <View style={styles.edit}>
              <TextInput
                style={styles.input}
                value={editing.name}
                placeholder="Label name"
                placeholderTextColor={colors.inkSoft}
                onChangeText={(name) => setEditing({ ...editing, name })}
                onSubmitEditing={() => void saveEdit()}
              />
              <Button label="Save" onPress={() => void saveEdit()} />
              <SheetItem icon="x" label="Cancel" onPress={() => setEditing(null)} />
              <SheetSeparator />
              {/* Two taps: deleting a label untags every page that has it. */}
              <SheetItem
                icon="trash-2"
                tone="danger"
                label={deleteArmed ? "Delete from all pages?" : "Delete label"}
                accessibilityLabel={
                  deleteArmed ? `Confirm deleting label ${editing.name}` : `Delete label ${editing.name}`
                }
                onPress={() => (deleteArmed ? void removeLabel() : setDeleteArmed(true))}
              />
            </View>
          ) : null}
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {note ? (
              <Text style={styles.empty} accessibilityLiveRegion="polite">
                {note}
              </Text>
            ) : null}
            {!editing && aiAvailable ? (
              <>
                <SheetItem
                  icon="zap"
                  label="Suggest labels"
                  loading={suggesting}
                  onPress={() => void suggest()}
                />
                {suggestions.map((s) => (
                  <SheetItem
                    key={s.name}
                    icon="plus"
                    label={`Add “${s.name}”`}
                    accessibilityLabel={`Add suggested label ${s.name}`}
                    onPress={() => void accept(s)}
                  />
                ))}
                <SheetSeparator />
              </>
            ) : null}
            {!editing &&
              filtered.map((l) => {
                const on = labels.some((x) => x.id === l.id);
                return (
                  <SheetItem
                    key={l.id}
                    leading={<LabelSwatch color={labelColors(colors, l).solid} />}
                    label={l.name}
                    selected={on}
                    accessibilityLabel={`Label ${l.name}`}
                    onPress={() => toggle(l)}
                    trailing={
                      <IconButton icon="edit-3" label={`Edit label ${l.name}`} onPress={() => setEditing(l)} />
                    }
                  />
                );
              })}
            {!editing && q && !exactExists ? (
              <SheetItem icon="plus" label={`Create “${query.trim()}”`} onPress={() => void createFromQuery()} />
            ) : null}
            {!editing && filtered.length === 0 && !q ? (
              <Text style={styles.empty}>No labels yet. Type to create one.</Text>
            ) : null}
          </ScrollView>
        </Sheet>
      ) : null}
    </Modal>
  );
}

/** A label's swatch: a 10 rounded square in its tint's solid (web: .label-swatch). */
export function LabelSwatch({ color }: { color: string }) {
  return <View style={[swatchStyles.swatch, { backgroundColor: color }]} />;
}

const swatchStyles = StyleSheet.create({
  swatch: { width: 10, height: 10, borderRadius: 3 },
});

const makeStyles = (colors: Palette, type: TypeRoles) =>
  StyleSheet.create({
    input: {
      borderWidth: 1,
      borderColor: colors.hairline,
      borderRadius: radius.md,
      paddingHorizontal: spacing.lg,
      minHeight: sizing.minTarget,
      color: colors.ink,
      backgroundColor: colors.raised,
      fontFamily: type.body.fontFamily,
      fontSize: 16,
    },
    // Bounded so a long label list scrolls inside the sheet instead of
    // pushing past it (the sheet does not scroll this content itself).
    // Widened by the SheetItems' bleed so their pressed tint is not clipped.
    list: { marginTop: spacing.sm, maxHeight: 360, marginHorizontal: -spacing.md },
    listContent: { paddingHorizontal: spacing.md },
    edit: { gap: spacing.sm, marginTop: spacing.sm },
    empty: { ...type.meta, padding: spacing.sm },
    bulkBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      alignSelf: "flex-start",
      height: sizing.chip,
      paddingHorizontal: 10,
      borderRadius: 9,
      marginHorizontal: spacing.gutter,
      marginBottom: spacing.sm,
    },
    bulkText: { ...type.label, color: colors.inkSoft },
  });
