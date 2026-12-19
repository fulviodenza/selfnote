/**
 * Component showcase: every ui/ primitive and the feature pieces built on them,
 * in the current theme, with a switch to flip light and dark. Opened from
 * Settings. Keep it in step with the web showcase (apps/web/showcase.html).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Feather } from "@expo/vector-icons";
import { Modal, ScrollView, StyleSheet, Text, View } from "react-native";
import { fonts, radius, sizing, spacing, tint, type Palette, type TintName, type TypeRoles } from "../theme";
import { useTheme } from "../theme-context";
import {
  Button,
  Checkbox,
  Chip,
  EmptyState,
  ErrorState,
  Fab,
  IconButton,
  Input,
  ListRow,
  ListSection,
  Row,
  ScreenHeader,
  SearchField,
  SegmentedControl,
  SheetItem,
  SheetSeparator,
  SkeletonRows,
  StatusDot,
  TabBar,
  ToastProvider,
  useToast,
} from "../ui";
import { CALLOUT_ICON, CALLOUT_KINDS, calloutColors } from "../editor/AssistDrawer";
import { PriorityMark } from "./PriorityMark";

const SWATCHES: Array<keyof Palette> = [
  "paper",
  "surface",
  "surfaceSunken",
  "raised",
  "hover",
  "ink",
  "inkBody",
  "inkSoft",
  "inkFaint",
  "hairline",
  "hairlineSoft",
  "accentWash",
  "marker",
  "live",
  "warn",
  "danger",
];

const TINTS: TintName[] = ["violet", "amber", "blue", "green", "rose"];

export function ShowcaseScreen({ onClose }: { onClose: () => void }) {
  const { mode, setMode } = useTheme();
  // The light/dark switch here is a preview: put the user's own setting back
  // on the way out, however the screen closes.
  const saved = useRef(mode);
  useEffect(() => () => setMode(saved.current), [setMode]);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      {/* Its own toast host: the app's sits under this modal's window. */}
      <ToastProvider>
        <ShowcaseBody onClose={onClose} />
      </ToastProvider>
    </Modal>
  );
}

function ShowcaseBody({ onClose }: { onClose: () => void }) {
  const { colors, type, isDark, setMode } = useTheme();
  const styles = useMemo(() => makeStyles(colors, type), [colors, type]);
  const toast = useToast();
  const [filter, setFilter] = useState("all");
  const [tab, setTab] = useState<"pages" | "tasks" | "graph" | "more">("pages");
  const [segment, setSegment] = useState<"system" | "light" | "dark">("system");
  const [checked, setChecked] = useState(true);
  const [query, setQuery] = useState("");

  return (
      <View style={styles.screen}>
        <View style={styles.topbar}>
          <IconButton icon="x" label="Close showcase" onPress={onClose} />
          <Text style={[type.barTitle, styles.grow]}>Components</Text>
          <IconButton
            icon={isDark ? "sun" : "moon"}
            label={isDark ? "Show light theme" : "Show dark theme"}
            onPress={() => setMode(isDark ? "light" : "dark")}
          />
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          <Text style={[type.meta, styles.lead]}>
            Desk and sheet: a quiet desk, content on one sheet, everything the app says or does in
            ink. Hue belongs to content (labels, callouts, highlights) and to status.
          </Text>

          <Section title="Colour" styles={styles}>
            <View style={styles.swatches}>
              {SWATCHES.map((k) => (
                <View key={k} style={styles.swatch}>
                  <View style={[styles.swatchColor, { backgroundColor: colors[k] }]} />
                  <Text style={type.meta}>{k}</Text>
                </View>
              ))}
            </View>
            <View style={styles.swatches}>
              {TINTS.map((n) => {
                const t = tint(colors, n);
                return (
                  <View key={n} style={styles.swatch}>
                    <View style={[styles.swatchColor, { backgroundColor: t.bg, alignItems: "center", justifyContent: "center" }]}>
                      <Text style={[type.label, { color: t.ink }]}>{n}</Text>
                    </View>
                    <View style={[styles.tintSolid, { backgroundColor: t.solid }]} />
                  </View>
                );
              })}
            </View>
          </Section>

          <Section title="Type" styles={styles}>
            <Text style={type.screenTitle}>Screen title</Text>
            <Text style={type.pageTitle}>Page title</Text>
            <Text style={type.title}>Sheet title</Text>
            <Text style={type.rowTitle}>A page name in a row</Text>
            <Text style={type.emptyLine}>Nothing here yet.</Text>
            <Text style={type.body}>Body text for controls and inputs.</Text>
            <Text style={type.label}>Label</Text>
            <Text style={type.meta}>Meta, timestamps and counts</Text>
          </Section>

          <Section title="Buttons" styles={styles}>
            <Button label="Create page" icon="plus" onPress={() => toast("Primary pressed")} />
            <Button variant="secondary" label="Cancel" onPress={() => undefined} />
            <Button variant="ghost" label="Need an account? Register" onPress={() => undefined} />
            <Button variant="destructive" label="Delete" onPress={() => undefined} />
            <Button label="Disabled" disabled onPress={() => undefined} />
            <View style={styles.inline}>
              <IconButton icon="settings" label="Settings" onPress={() => undefined} />
              <IconButton icon="star" label="Active" active onPress={() => undefined} />
              <IconButton icon="trash-2" label="Delete" tone="danger" onPress={() => undefined} />
            </View>
          </Section>

          <Section title="Chips" styles={styles}>
            <View style={styles.wrap}>
              {["all", "todo", "in progress", "done"].map((f) => (
                <Chip key={f} label={f === "all" ? "All" : f[0].toUpperCase() + f.slice(1)} selected={filter === f} onPress={() => setFilter(f)} />
              ))}
            </View>
            <View style={styles.wrap}>
              <Chip label="All" selected={filter === "label-all"} onPress={() => setFilter("label-all")} />
              {(["Project", "Q4", "Reading"] as const).map((l, i) => (
                <Chip
                  key={l}
                  label={l}
                  tint={(["violet", "amber", "green"] as const)[i]}
                  selected={filter === l}
                  onPress={() => setFilter(l)}
                />
              ))}
            </View>
          </Section>

          <Section title="Search field" styles={styles}>
            <SearchField value={query} onChangeText={setQuery} placeholder="Search pages" />
          </Section>

          <Section title="Page head (drawn in the editor document)" styles={styles}>
            <View style={[styles.card, styles.pageHead]}>
              <View style={styles.iconTile}>
                <Text style={styles.iconEmoji}>📝</Text>
              </View>
              <Text style={type.pageTitle}>Website relaunch</Text>
              <View style={styles.inline}>
                {(["violet", "amber"] as const).map((n, i) => {
                  const t = tint(colors, n);
                  return (
                    <View key={n} style={[styles.smallChip, { backgroundColor: t.bg }]}>
                      <Text style={[type.meta, { color: t.ink, fontFamily: fonts.sansMedium }]}>
                        {i === 0 ? "Project" : "Q4"}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          </Section>

          <Section title="Tasks" styles={styles}>
            {(["high", "medium", "low"] as const).map((p) => (
              <View key={p} style={styles.inline}>
                <PriorityMark priority={p} />
                <Text style={type.body}>{p[0].toUpperCase() + p.slice(1)} priority</Text>
              </View>
            ))}
          </Section>

          <Section title="Segmented control" styles={styles}>
            <SegmentedControl
              options={[
                { value: "system", label: "System" },
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
              ]}
              value={segment}
              onChange={setSegment}
            />
          </Section>

          <Section title="Checkbox" styles={styles}>
            <View style={styles.inline}>
              <Checkbox checked={checked} onToggle={() => setChecked((c) => !c)} label="Toggle" />
              <Text style={type.body}>{checked ? "Done" : "To do"}</Text>
            </View>
          </Section>

          <Section title="Inputs" styles={styles}>
            <Input label="Server URL" placeholder="https://notes.example.com" />
            <Input label="Email" value="not an email" error="Enter a valid email" />
          </Section>

          <Section title="Rows" styles={styles}>
            <View style={styles.card}>
              <Row onPress={() => undefined}>
                <Text style={type.rowTitle}>Projects</Text>
              </Row>
              <Row onPress={() => undefined} selected indent={1}>
                <Text style={type.rowTitle}>Writing</Text>
              </Row>
              <Row onPress={() => undefined}>
                <Text style={type.rowTitle}>Reading list</Text>
              </Row>
            </View>
          </Section>

          <Section title="Screen header and tab bar" styles={styles}>
            <View style={styles.card}>
              <ScreenHeader
                title="Pages"
                actions={
                  <>
                    <StatusDot state="connected" connectedWord="Synced" />
                    <IconButton icon="more-horizontal" label="More" onPress={() => undefined} />
                  </>
                }
              />
              <View style={styles.fabStage}>
                <Fab label="New page" onPress={() => toast("New page")} style={styles.fabDemo} />
              </View>
              <TabBar
                items={[
                  { key: "pages", label: "Pages", icon: "file-text" },
                  { key: "tasks", label: "Tasks", icon: "check-square" },
                  { key: "graph", label: "Graph", icon: "share-2" },
                  { key: "more", label: "More", icon: "menu" },
                ]}
                current={tab}
                onSelect={setTab}
              />
            </View>
          </Section>

          <Section title="Sheet items" styles={styles}>
            <View style={[styles.card, styles.sheetDemo]}>
              <SheetItem icon="edit-2" label="Rename" onPress={() => undefined} />
              <SheetItem icon="arrow-up" label="Move up" onPress={() => undefined} />
              <SheetItem icon="check" label="Selected choice" selected onPress={() => undefined} />
              <SheetItem icon="slash" label="Disabled" disabled onPress={() => undefined} />
              <SheetSeparator />
              <SheetItem icon="trash-2" label="Move to trash" tone="danger" onPress={() => undefined} />
            </View>
          </Section>

          <Section title="List sections" styles={styles}>
            <View style={[styles.card, styles.listDemo]}>
              <ListSection title="Library">
                <ListRow icon="paperclip" label="Assets" chevron onPress={() => undefined} />
                <ListRow icon="user" label="you@example.com" />
                <ListRow icon="trash-2" label="Delete all data" tone="danger" onPress={() => undefined} />
              </ListSection>
            </View>
          </Section>

          <Section title="Loading, empty and error" styles={styles}>
            <View style={styles.card}>
              <SkeletonRows count={3} />
            </View>
            <View style={styles.card}>
              <ErrorState message="Can't reach the server." onRetry={() => toast("Retry")} />
            </View>
          </Section>

          <Section title="Callouts" styles={styles}>
            {CALLOUT_KINDS.map((k) => {
              const c = calloutColors(colors, k);
              return (
                <View key={k} style={[styles.callout, { backgroundColor: c.bg }]}>
                  <Feather name={CALLOUT_ICON[k]} size={18} color={c.solid} />
                  <Text style={[type.body, styles.grow, { color: c.ink }]}>
                    <Text style={{ fontFamily: fonts.sansSemiBold }}>{k[0].toUpperCase() + k.slice(1)}.</Text> Callout body text.
                  </Text>
                </View>
              );
            })}
          </Section>

          <Section title="Sync status" styles={styles}>
            <StatusDot state="connected" />
            <StatusDot state="connecting" />
            <StatusDot state="disconnected" />
            <StatusDot state="offline" />
          </Section>

          <Section title="Feedback" styles={styles}>
            <Button
              variant="secondary"
              label="Show a toast"
              onPress={() => toast("Link copied", { actionLabel: "Undo", onAction: () => undefined })}
            />
          </Section>

          <Section title="Empty state" styles={styles}>
            <View style={styles.card}>
              <EmptyState line="Nothing here yet." actionLabel="Create your first page" onAction={() => undefined} />
            </View>
          </Section>
        </ScrollView>
      </View>
  );
}

function Section({
  title,
  styles,
  children,
}: {
  title: string;
  styles: ReturnType<typeof makeStyles>;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

const makeStyles = (colors: Palette, type: TypeRoles) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.paper },
    topbar: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      minHeight: sizing.bar,
      paddingHorizontal: spacing.md,
    },
    grow: { flex: 1 },
    content: { padding: spacing.gutter, paddingBottom: spacing.huge, gap: spacing.xxl },
    lead: { color: colors.inkSoft },
    section: { gap: spacing.md },
    sectionTitle: { ...type.label, color: colors.inkSoft },
    swatches: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
    swatch: { width: 96, gap: spacing.xs },
    swatchColor: {
      height: 40,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.hairline,
    },
    inline: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.hairline,
      overflow: "hidden",
    },
    // Room for the FAB, which floats over the list it belongs to.
    fabStage: { height: 96, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.hairlineSoft },
    fabDemo: { position: "absolute", right: spacing.lg, bottom: spacing.lg },
    sheetDemo: { paddingHorizontal: spacing.xxl, paddingVertical: spacing.sm },
    listDemo: { backgroundColor: colors.paper, paddingBottom: spacing.lg },
    callout: {
      flexDirection: "row",
      gap: spacing.md,
      paddingVertical: 13,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.md,
    },
    tintSolid: { height: 8, width: 8, borderRadius: 2 },
    pageHead: { padding: spacing.gutter, gap: spacing.md },
    iconTile: {
      width: 44,
      height: 44,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceSunken,
      alignItems: "center",
      justifyContent: "center",
    },
    iconEmoji: { fontSize: 24 },
    smallChip: {
      height: sizing.chipSmall,
      paddingHorizontal: 9,
      borderRadius: 7,
      justifyContent: "center",
    },
  });
