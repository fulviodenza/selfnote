/**
 * Agenda / Task screen. A SectionList grouped Overdue / Today / Upcoming /
 * Later / No date / Done (boundaries computed client-side from due_at), a
 * horizontal status filter chip row, pull-to-refresh, a leading checkbox that
 * toggles a task to `done`, and row tap to open the underlying note.
 *
 * Strict parity with apps/web TaskView, against docs/features/calendar-task-sync.md.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { api, type Task, type TaskStatus } from "../api";
import { PRIORITY_LABEL, STATUS_LABEL, dueLabel, groupFor, groupTasks } from "../tasks";
import { layout, sizing, spacing } from "../theme";
import type { Palette, TypeRoles } from "../theme";
import { useTheme } from "../theme-context";
import {
  Checkbox,
  Chip,
  EmptyState,
  ErrorState,
  IconButton,
  ScreenHeader,
  SkeletonRows,
  useToast,
} from "../ui";
import { PriorityMark } from "./PriorityMark";

const FILTERS: { key: TaskStatus | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "todo", label: STATUS_LABEL.todo },
  { key: "in_progress", label: STATUS_LABEL.in_progress },
  { key: "done", label: STATUS_LABEL.done },
];

export function TasksScreen({
  workspaceId,
  onOpenTask,
  onGoToPages,
}: {
  workspaceId: string;
  onOpenTask: (docId: string) => void;
  /** The empty state's one action: tasks are made from pages. */
  onGoToPages: () => void;
}) {
  const { colors, type } = useTheme();
  const styles = useMemo(() => makeStyles(colors, type), [colors, type]);
  const toast = useToast();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<TaskStatus | "all">("all");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        const list = await api.listTasks({ workspace_id: workspaceId, limit: 500 });
        // Cleared on success only, so a retry never flashes the empty state.
        setError(null);
        setTasks(list);
      } catch (e) {
        setError(e instanceof Error ? e.message.slice(0, 160) : String(e));
        if (!isRefresh) setTasks([]);
      } finally {
        if (isRefresh) setRefreshing(false);
      }
    },
    [workspaceId],
  );

  useEffect(() => {
    load();
  }, [load]);

  const toggleDone = async (task: Task) => {
    Haptics.selectionAsync().catch(() => undefined);
    const nextStatus: TaskStatus = task.status === "done" ? "todo" : "done";
    // Optimistic; reconcile with the server (it sets completed_at).
    setTasks((prev) => prev?.map((t) => (t.doc_id === task.doc_id ? { ...t, status: nextStatus } : t)) ?? null);
    try {
      const updated = await api.updateTask(task.doc_id, { status: nextStatus });
      setTasks((prev) => prev?.map((t) => (t.doc_id === task.doc_id ? updated : t)) ?? null);
    } catch (e) {
      setTasks((prev) => prev?.map((t) => (t.doc_id === task.doc_id ? task : t)) ?? null);
      toast(e instanceof Error ? e.message.slice(0, 120) : "Couldn't update the task.");
    }
  };

  // Filter client-side (the chip mirrors web); groups are computed from due_at.
  const filtered = useMemo(
    () => (tasks ?? []).filter((t) => filter === "all" || t.status === filter),
    [tasks, filter],
  );
  // SectionList requires a `data` key; map the shared group shape onto it.
  const sections = useMemo(
    () => groupTasks(filtered).map((s) => ({ title: s.title, data: s.tasks })),
    [filtered],
  );

  return (
    <View style={styles.flex}>
      <ScreenHeader
        title="Tasks"
        actions={<IconButton icon="refresh-cw" label="Refresh" onPress={() => load(true)} />}
      />

      <View style={styles.filterRow}>
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <Chip
              key={f.key}
              label={f.label}
              selected={active}
              accessibilityLabel={`Filter: ${f.label}`}
              onPress={() => setFilter(f.key)}
            />
          );
        })}
      </View>

      <View style={styles.page}>
      {error && tasks && tasks.length > 0 ? <Text style={[styles.error, styles.pad]}>{error}</Text> : null}

      {tasks === null ? (
        <SkeletonRows />
      ) : error && tasks.length === 0 ? (
        <ErrorState
          message={error}
          onRetry={() => {
            setTasks(null); // skeleton, not a flash of the empty state
            void load();
          }}
        />
      ) : sections.length === 0 ? (
        filter === "all" ? (
          <EmptyState
            line="No tasks yet."
            hint="Open a page and tap “Make task” to add one."
            actionLabel="Go to pages"
            onAction={onGoToPages}
          />
        ) : (
          <EmptyState line="Nothing here." actionLabel="Show all tasks" onAction={() => setFilter("all")} />
        )
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(t) => t.doc_id}
          onRefresh={() => load(true)}
          refreshing={refreshing}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={styles.listPad}
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHeader}>
              <Text style={[type.label, { color: colors.inkSoft }]}>
                {section.title} · {section.data.length}
              </Text>
            </View>
          )}
          renderItem={({ item }) => (
            <TaskRow task={item} styles={styles} colors={colors} onToggle={toggleDone} onOpen={onOpenTask} />
          )}
        />
      )}
      </View>
    </View>
  );
}

function TaskRow({
  task,
  styles,
  colors,
  onToggle,
  onOpen,
}: {
  task: Task;
  styles: ReturnType<typeof makeStyles>;
  colors: Palette;
  onToggle: (t: Task) => void;
  onOpen: (docId: string) => void;
}) {
  const { type } = useTheme();
  const done = task.status === "done";
  const overdue = groupFor(task) === "overdue";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={task.title || "Untitled"}
      onPress={() => onOpen(task.doc_id)}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? colors.surfaceSunken : colors.surface },
      ]}
    >
      <Checkbox
        checked={done}
        label={done ? "Mark not done" : "Mark done"}
        onToggle={() => onToggle(task)}
      />

      <View style={styles.rowBody}>
        <View style={styles.rowTitleLine}>
          {task.icon ? <Text style={styles.rowIcon}>{task.icon}</Text> : null}
          <Text
            style={[
              type.body,
              styles.flex,
              done && { color: colors.inkFaint, textDecorationLine: "line-through" },
            ]}
            numberOfLines={1}
          >
            {task.title || "Untitled"}
          </Text>
          {task.priority !== "none" ? (
            <View accessibilityLabel={`Priority ${PRIORITY_LABEL[task.priority]}`}>
              <PriorityMark priority={task.priority} />
            </View>
          ) : null}
        </View>
        {task.due_at ? (
          <Text style={[type.meta, { color: overdue && !done ? colors.danger : colors.inkSoft }]}>
            {dueLabel(task)}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const makeStyles = (colors: Palette, type: TypeRoles) =>
  StyleSheet.create({
    flex: { flex: 1 },
    center: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: spacing.xxl },
    pad: { paddingHorizontal: spacing.gutter, paddingTop: spacing.md },
    error: { ...type.body, color: colors.danger },
    // The page plane, below the desk's header and filter chips.
    page: {
      flex: 1,
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderTopColor: colors.hairline,
    },
    filterRow: {
      ...layout.column,
      flexDirection: "row",
      gap: spacing.sm,
      paddingHorizontal: spacing.gutter,
      paddingVertical: spacing.md,
    },
    listPad: { ...layout.column, paddingBottom: spacing.xxxl },
    sectionHeader: {
      paddingHorizontal: spacing.gutter,
      paddingTop: spacing.lg,
      paddingBottom: spacing.sm,
      backgroundColor: colors.surface,
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      minHeight: sizing.row,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.gutter,
      borderBottomWidth: 1,
      borderBottomColor: colors.hairline,
    },
    rowBody: { flex: 1, gap: 2 },
    rowTitleLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    rowIcon: { fontSize: 16 },
  });
