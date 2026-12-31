/**
 * The pieces of a page that more than one view draws: the tree row, the
 * in-document title, the "On this page" outline and the connection lifecycle.
 * Ordinary pages (App.tsx) and vault pages (vaults/) both use them.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ConnectionStatus, DocConnection, DropPlacement } from "@selfnote/core";
import type { Document } from "./api";
import { Icon } from "./Icon";
import { IconButton, Menu, MenuItem, cls, type PopoverAnchor } from "./ui";

/**
 * Private drag payload for a sidebar page. Deliberately not text/plain: the
 * editor accepts that natively, so a row dropped on the note body would insert
 * its contents into the document.
 */
export const PAGE_DRAG_TYPE = "application/x-selfnote-page";

/**
 * One page in the tree, 30 high: chevron (parents) or a spacer, the page's
 * icon, its title, and on hover two actions, add a sub-page and a "more" menu (Rename, Archive, Move to
 * trash). Right-click opens the same menu at the pointer.
 */
export function Row({
  doc,
  depth,
  active,
  hasChildren,
  expanded,
  onToggle,
  onOpen,
  onCreate,
  onRename,
  onArchive,
  onTrash,
  menuExtra,
  readOnly,
  dragId,
  dropHint,
  dragBlocked,
  onDragStart,
  onDragEnd,
  onDragOverRow,
  onDropRow,
  children,
}: {
  doc: Document;
  depth: number;
  active: boolean;
  hasChildren: boolean;
  expanded: boolean;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
  onCreate: (parentId: string | null) => void;
  onRename: (id: string, title: string) => void;
  /** Omitted where there is no archive (a vault page). */
  onArchive?: (id: string) => void;
  onTrash: (id: string) => void;
  /** Extra entries for the "more" menu, between Rename and Move to trash. */
  menuExtra?: (close: () => void) => ReactNode;
  /** No sub-page button and no rename (a page the viewer may only read). */
  readOnly?: boolean;
  /*
   * Drag wiring. Omitted by the label-filtered view, which is a flat list
   * rather than the tree: reordering it would not mean anything, so those rows
   * are simply not draggable.
   */
  dragId?: string | null;
  dropHint?: { id: string | null; at: DropPlacement } | null;
  /** The dragged page's subtree, which may not accept the drop. */
  dragBlocked?: Set<string> | null;
  onDragStart?: (id: string) => void;
  onDragEnd?: () => void;
  onDragOverRow?: (id: string, at: DropPlacement) => void;
  onDropRow?: (id: string, at: DropPlacement) => void;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(doc.title);
  const [menuAt, setMenuAt] = useState<PopoverAnchor | null>(null);

  const commit = () => {
    setEditing(false);
    if (draft !== doc.title) onRename(doc.id, draft);
  };
  const startRename = () => {
    setMenuAt(null);
    setDraft(doc.title);
    setEditing(true);
  };

  /*
   * A row refuses itself and anything inside the dragged page: dropping a
   * parent into its own subtree would strand that subtree. The server rejects
   * it too, but refusing here means the gesture visibly cannot be made.
   */
  const draggable = !!onDragStart && !editing && !readOnly;
  const dragging = !!dragId && dragId === doc.id;
  const canDrop =
    !!dragId && !!onDropRow && dragId !== doc.id && !dragBlocked?.has(doc.id);
  const hint = canDrop && dropHint?.id === doc.id ? dropHint.at : null;

  const rowClass = cls(
    "row",
    active && "active",
    dragging && "dragging",
    menuAt && "menu-open",
    hint === "inside" && "drop-target",
    hint === "before" && "drop-before",
    hint === "after" && "drop-after",
  );

  return (
    <>
      <div
        className={rowClass}
        data-depth={depth}
        // Focusable so a page can be opened from the keyboard: Enter opens it,
        // and the row's own buttons stay separate Tab stops.
        tabIndex={editing ? undefined : 0}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.target !== e.currentTarget || editing) return;
          e.preventDefault();
          onOpen(doc.id);
        }}
        draggable={draggable}
        aria-current={active ? "page" : undefined}
        onDragStart={(e) => {
          /*
           * The id goes in a private type, not text/plain: the editor accepts
           * external text/plain drops natively, so a near miss while dragging a
           * row used to insert a raw UUID into the note. text/plain still
           * carries the title, because some browsers cancel a drag with no
           * standard payload.
           */
          e.dataTransfer.setData(PAGE_DRAG_TYPE, doc.id);
          e.dataTransfer.setData("text/plain", doc.title || "Untitled");
          e.dataTransfer.effectAllowed = "move";
          onDragStart?.(doc.id);
        }}
        onDragEnd={onDragEnd}
        onDragOver={(e) => {
          if (!canDrop) return; // no preventDefault: the cursor shows "no drop"
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "move";
          const r = e.currentTarget.getBoundingClientRect();
          const y = (e.clientY - r.top) / r.height;
          onDragOverRow?.(doc.id, y < 0.25 ? "before" : y > 0.75 ? "after" : "inside");
        }}
        onDrop={(e) => {
          if (!canDrop || !hint) return;
          e.preventDefault();
          e.stopPropagation();
          onDropRow?.(doc.id, hint);
        }}
        onClick={() => !editing && onOpen(doc.id)}
        onContextMenu={(e) => {
          if (editing || readOnly) return;
          e.preventDefault();
          setMenuAt({ x: e.clientX, y: e.clientY });
        }}
      >
        {hasChildren ? (
          <button
            type="button"
            className="row-toggle"
            // On the button, not on the row: a bare div maps to role="generic",
            // where aria-expanded is not permitted and is dropped.
            aria-expanded={expanded}
            aria-label={expanded ? "Collapse" : "Expand"}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(doc.id);
            }}
          >
            <Icon name={expanded ? "chevron-down" : "chevron-right"} size={14} />
          </button>
        ) : (
          <span className="row-spacer" />
        )}
        <span className="row-icon">{doc.icon || <Icon name="file-text" size={16} />}</span>
        {editing ? (
          <input
            className="row-input"
            autoFocus
            value={draft}
            aria-label="Page name"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") {
                // Handled here: do not also close the drawer around the tree.
                e.preventDefault();
                setDraft(doc.title);
                setEditing(false);
              }
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span
            className="row-title"
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (!readOnly) startRename();
            }}
          >
            {doc.title || "Untitled"}
          </span>
        )}
        {!editing && !readOnly && (
          <span className="row-actions" onClick={(e) => e.stopPropagation()}>
            <IconButton icon="plus" label="Add sub-page" size={14} onClick={() => onCreate(doc.id)} />
            <IconButton
              icon="more-horizontal"
              label="More"
              size={14}
              aria-haspopup="menu"
              aria-expanded={!!menuAt}
              onClick={(e) => {
                const el = e.currentTarget;
                setMenuAt((cur) => (cur ? null : el));
              }}
            />
          </span>
        )}
      </div>
      {menuAt && (
      <Menu anchor={menuAt} onClose={() => setMenuAt(null)} label={`${doc.title || "Untitled"} actions`}>
        <MenuItem icon="edit-3" onClick={startRename}>
          Rename
        </MenuItem>
        {onArchive && (
          <MenuItem
            icon="archive"
            onClick={() => {
              setMenuAt(null);
              onArchive(doc.id);
            }}
          >
            Archive
          </MenuItem>
        )}
        {menuExtra?.(() => setMenuAt(null))}
        <MenuItem
          icon="trash-2"
          danger
          onClick={() => {
            setMenuAt(null);
            onTrash(doc.id);
          }}
        >
          Move to trash
        </MenuItem>
      </Menu>
      )}
      {/* Children sit in a block with the indent guide on its left (W2). */}
      {children && (!Array.isArray(children) || children.length > 0) ? (
        <div className="tree-children" role="group">
          {children}
        </div>
      ) : null}
    </>
  );
}

/**
 * Own a DocConnection's lifecycle from an effect, surviving StrictMode's dev
 * double-invoke: destroying the memoized connection in the first cleanup would
 * leave the re-run effect subscribed to a dead socket (status stuck on
 * "connecting", no sync). Deferring destroy by a tick lets the immediate
 * re-run cancel the teardown; a real unmount still destroys it.
 */
const pendingDestroys = new Map<DocConnection, ReturnType<typeof setTimeout>>();
export function useConnectionLifecycle(
  connection: DocConnection,
  onStatus?: (s: ConnectionStatus) => void,
) {
  useEffect(() => {
    const timer = pendingDestroys.get(connection);
    if (timer) {
      clearTimeout(timer);
      pendingDestroys.delete(connection);
    }
    const off = onStatus ? connection.onStatus(onStatus) : null;
    return () => {
      off?.();
      pendingDestroys.set(
        connection,
        setTimeout(() => {
          pendingDestroys.delete(connection);
          connection.destroy();
        }, 0),
      );
    };
  }, [connection, onStatus]);
}

/**
 * The page title, in the document (W5): a 46px serif heading that is also the
 * page's name. Typing renames the page (debounced, and again on blur), using
 * the same call as renaming from the tree. Enter moves the caret into the body.
 * A page still called "Untitled" shows an empty title with that placeholder.
 */
export function PageTitle({
  doc,
  canRename,
  onRename,
  onEnter,
  inputRef,
}: {
  doc: Document;
  canRename: boolean;
  onRename: (id: string, title: string) => void;
  onEnter: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const stored = doc.title === "Untitled" ? "" : doc.title;
  const [draft, setDraft] = useState(stored);
  const editing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Typed since the last rename was sent. Focusing and leaving the field must
  // not rename (a stored title may be untrimmed), and Enter followed by blur
  // must send one rename, not two.
  const dirty = useRef(false);
  const latest = useRef(stored);
  // A rename from elsewhere (the tree, another device) shows up here, but never
  // over what is being typed.
  useEffect(() => {
    if (!editing.current) setDraft(stored);
  }, [stored]);
  const commit = (value: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    const next = value.trim();
    if ((next || "Untitled") !== doc.title) onRename(doc.id, next);
  };
  // Closing the tab inside the debounce gives no blur: send what was typed.
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(
    () => () => {
      if (timer.current) commitRef.current(latest.current);
    },
    [],
  );
  // The heading wraps, so the field grows with it.
  const fit = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [inputRef]);
  useLayoutEffect(fit, [draft, fit]);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const ro = new ResizeObserver(fit);
    ro.observe(el.parentElement ?? el);
    return () => ro.disconnect();
  }, [fit, inputRef]);

  return (
    <h1 className="page-title-h">
      <textarea
        ref={inputRef}
        className="page-title"
        rows={1}
        value={draft}
        placeholder="Untitled"
        aria-label="Page title"
        readOnly={!canRename}
        spellCheck
        onFocus={() => {
          editing.current = true;
        }}
        onBlur={() => {
          editing.current = false;
          if (canRename) commit(draft);
        }}
        onChange={(e) => {
          const v = e.target.value.replace(/\s*\n\s*/g, " ");
          setDraft(v);
          latest.current = v;
          dirty.current = true;
          if (timer.current) clearTimeout(timer.current);
          timer.current = null;
          // Not mid-composition: the page would briefly take the unconfirmed text.
          if ((e.nativeEvent as InputEvent).isComposing) return;
          timer.current = setTimeout(() => commit(v), 800);
        }}
        onCompositionEnd={(e) => {
          const v = e.currentTarget.value.replace(/\s*\n\s*/g, " ");
          latest.current = v;
          dirty.current = true;
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => commit(v), 800);
        }}
        onKeyDown={(e) => {
          // 229: WebKit reports the Enter that confirms an IME candidate after
          // compositionend, with isComposing already false.
          if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            if (canRename) commit(draft);
            onEnter();
          }
        }}
      />
    </h1>
  );
}

/** One entry of the "On this page" outline. */
interface OutlineItem {
  key: string;
  text: string;
  level: number;
  el: HTMLElement;
}

/**
 * "On this page" (W5): the document's H1 to H3, read from the editor's DOM
 * and kept current as it changes, with the section in view in ink. Click
 * scrolls to the heading. Absent below two headings; CSS hides it on a narrow
 * sheet, and the caller while a side panel is open.
 */
export function Outline({
  scrollRef,
  refsCount,
}: {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  /** Linked references below the document; listed last when there are any. */
  refsCount: number;
}) {
  const [items, setItems] = useState<OutlineItem[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  // A clicked entry stays current while its smooth scroll runs, and after it
  // when the page cannot scroll that far (a heading near the end).
  const pinnedUntil = useRef(0);
  // Room for it beside the column: hidden on a sheet narrower than about 1100.
  const [roomy, setRoomy] = useState(true);
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const measure = () => setRoomy(root.clientWidth >= 1100);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, [scrollRef]);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const read = () => {
      const heads = [
        ...root.querySelectorAll<HTMLElement>('.bn-editor .bn-block-content[data-content-type="heading"]'),
      ];
      const next = heads
        .map((el, i) => ({
          key: el.closest("[data-id]")?.getAttribute("data-id") ?? String(i),
          text: (el.textContent ?? "").trim(),
          level: Number(el.getAttribute("data-level") ?? "1") || 1,
          el,
        }))
        .filter((h) => h.text && h.level <= 3);
      setItems((cur) =>
        cur.length === next.length &&
        cur.every((c, i) => c.key === next[i].key && c.text === next[i].text && c.level === next[i].level && c.el === next[i].el)
          ? cur
          : next,
      );
    };
    const mo = new MutationObserver(() => {
      if (t) clearTimeout(t);
      t = setTimeout(read, 250);
    });
    mo.observe(root, { subtree: true, childList: true, characterData: true });
    read();
    return () => {
      mo.disconnect();
      if (t) clearTimeout(t);
    };
  }, [scrollRef]);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root || items.length === 0) return;
    const onScroll = () => {
      if (Date.now() < pinnedUntil.current) return;
      const top = root.getBoundingClientRect().top + 96;
      let at: string | null = items[0].key;
      for (const h of items) {
        if (h.el.getBoundingClientRect().top <= top) at = h.key;
        else break;
      }
      const refs = root.querySelector<HTMLElement>(".backlinks");
      if (refsCount > 0 && refs && refs.getBoundingClientRect().top <= top) at = "__refs";
      setCurrent(at);
    };
    onScroll();
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => root.removeEventListener("scroll", onScroll);
  }, [items, scrollRef, refsCount]);

  if (items.length < 2 || !roomy) return null;
  const go = (el: Element | null, key: string) => {
    const root = scrollRef.current;
    if (!root || !el) return;
    pinnedUntil.current = Date.now() + 1000;
    setCurrent(key);
    // Scroll the page's own scroller. scrollIntoView would also scroll the
    // sheet (overflow: hidden is still scrollable by script) and push the
    // toolbar out of reach.
    const top = el.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 24;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.scrollTo({ top, behavior: calm ? "auto" : "smooth" });
  };
  return (
    <nav className="outline" aria-label="On this page">
      <span className="outline-title">On this page</span>
      {items.map((h) => (
        <button
          key={h.key}
          className={cls("outline-item", h.level === 3 && "deep", current === h.key && "current")}
          aria-current={current === h.key ? "location" : undefined}
          onClick={() => go(h.el, h.key)}
        >
          {h.text}
        </button>
      ))}
      {refsCount > 0 && (
        <button
          className={cls("outline-item", current === "__refs" && "current")}
          aria-current={current === "__refs" ? "location" : undefined}
          onClick={() => go(scrollRef.current?.querySelector(".backlinks") ?? null, "__refs")}
        >
          Linked references
        </button>
      )}
    </nav>
  );
}
