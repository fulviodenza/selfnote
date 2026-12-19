/**
 * Agenda / task view. Lists a workspace's tasks grouped client-side into
 * Overdue / Today / Upcoming / Later / No date, with a collapsed Done section.
 * A status SegmentedControl in the header bar scopes the query; a leading checkbox toggles a task to
 * `done`; clicking a row opens the underlying document.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Task, type TaskStatus } from "./api";
import {
  GROUP_LABEL,
  OPEN_GROUPS,
  PRIORITY_LABEL,
  PRIORITY_MARK,
  STATUS_LABEL,
  groupTasks,
  relativeDue,
} from "./tasks";
import { Icon } from "./Icon";
import {
  Checkbox,
  EmptyState,
  ErrorState,
  HeaderBar,
  ListRow,
  SegmentedControl,
  SkeletonRows,
  ViewHeading,
  ViewTitle,
  toast,
} from "./ui";

type Filter = "all" | TaskStatus;
const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: "all", label: "All" },
  { value: "todo", label: STATUS_LABEL.todo },
  { value: "in_progress", label: STATUS_LABEL.in_progress },
  { value: "done", label: STATUS_LABEL.done },
];

export function TaskView({
  workspaceId,
  onOpen,
  onNewPage,
}: {
  workspaceId: string;
  /** Open the document behind a task row. */
  onOpen: (docId: string) => void;
  /** The empty state's one action. */
  onNewPage: () => void;
}) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The status filter lives in the header bar (W3).
  const [filter, setFilter] = useState<Filter>("all");
  const [doneOpen, setDoneOpen] = useState(false);

  /*
   * Every task is loaded once and the status filter is applied here. A filter
   * change then needs no request: it cannot fail, cannot race an earlier one,
   * and the open count in the header stays the count of all open tasks.
   */
  const load = useCallback(async () => {
    setError(null);
    try {
      setTasks(await api.listTasks({ workspace_id: workspaceId, sort: "due_at" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(
    () => (tasks && filter !== "all" ? tasks.filter((t) => t.status === filter) : tasks),
    [tasks, filter],
  );
  const grouped = useMemo(() => (visible ? groupTasks(visible) : null), [visible]);
  // Filtering to Done means wanting to see them: the group is open and its
  // header is a plain label, since there is nothing else to fold it for.
  const doneOnly = filter === "done";
  const showDone = doneOpen || doneOnly;
  const openCount = tasks ? tasks.filter((t) => t.status !== "done").length : null;

  const toggleDone = async (task: Task) => {
    const next: TaskStatus = task.status === "done" ? "todo" : "done";
    try {
      const updated = await api.updateTask(task.doc_id, { status: next });
      setTasks((prev) => prev?.map((t) => (t.doc_id === task.doc_id ? updated : t)) ?? prev);
    } catch {
      toast("Couldn’t update that task.");
    }
  };

  return (
    <div className="view">
      <HeaderBar
        actions={
          <SegmentedControl label="Show tasks" options={FILTERS} value={filter} onChange={setFilter} />
        }
      >
        <ViewTitle>Tasks</ViewTitle>
      </HeaderBar>
      <div className="view-body">
        <div className="view-scroll">
          <div className="column">
            <ViewHeading meta={openCount !== null ? `${openCount} open` : undefined}>Tasks</ViewHeading>
            {error && !tasks ? (
              <ErrorState message={`Couldn’t load tasks. ${error}`} onRetry={() => void load()} />
            ) : tasks == null || visible == null ? (
              <SkeletonRows count={6} />
            ) : visible.length === 0 ? (
              filter === "all" ? (
                <EmptyState
                  title="No tasks yet. Any page can become one from its page menu."
                  action={{ label: "New page", icon: "plus", onClick: onNewPage }}
                />
              ) : (
                <EmptyState title="No tasks with this status." />
              )
            ) : (
              <>
                {OPEN_GROUPS.map((key) => {
                  const items = grouped!.get(key)!;
                  if (items.length === 0) return null;
                  return (
                    <section key={key} className="list-group">
                      <div className="list-group-head">
                        {GROUP_LABEL[key]}
                        <span className="list-group-count">{items.length}</span>
                      </div>
                      {items.map((t) => (
                        <TaskRow key={t.doc_id} task={t} onOpen={onOpen} onToggle={toggleDone} />
                      ))}
                    </section>
                  );
                })}

                {grouped!.get("done")!.length > 0 && (
                  <section className="list-group">
                    {doneOnly ? (
                      <div className="list-group-head">
                        {GROUP_LABEL.done}
                        <span className="list-group-count">{grouped!.get("done")!.length}</span>
                      </div>
                    ) : (
                      <button
                        className="list-group-head"
                        aria-expanded={showDone}
                        onClick={() => setDoneOpen((v) => !v)}
                      >
                        <Icon name={showDone ? "chevron-down" : "chevron-right"} size={12} />
                        {GROUP_LABEL.done}
                        <span className="list-group-count">{grouped!.get("done")!.length}</span>
                      </button>
                    )}
                    {showDone &&
                      grouped!
                        .get("done")!
                        .map((t) => (
                          <TaskRow key={t.doc_id} task={t} onOpen={onOpen} onToggle={toggleDone} />
                        ))}
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function TaskRow({
  task,
  onOpen,
  onToggle,
}: {
  task: Task;
  onOpen: (docId: string) => void;
  onToggle: (task: Task) => void;
}) {
  return (
    <ListRow
      onClick={() => onOpen(task.doc_id)}
      leading={
        <Checkbox
          checked={task.status === "done"}
          aria-label={task.status === "done" ? "Mark as not done" : "Mark as done"}
          onClick={(e) => e.stopPropagation()}
          onChange={() => onToggle(task)}
        />
      }
      icon={task.icon || <Icon name="file-text" size={16} />}
      title={task.title || "Untitled"}
      titleClassName={task.status === "done" ? "done" : undefined}
      meta={
        task.priority !== "none" || task.due_at ? (
          <>
            {task.priority !== "none" && (
              <span className={`task-prio prio-${task.priority}`} title={PRIORITY_LABEL[task.priority]}>
                {PRIORITY_MARK[task.priority]}
              </span>
            )}
            {task.due_at && <span>{relativeDue(task)}</span>}
          </>
        ) : undefined
      }
    />
  );
}
