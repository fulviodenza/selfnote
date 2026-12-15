/**
 * Global Ctrl/Cmd+Z (undo), Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y (redo).
 *
 * BlockNote binds Mod-Z itself, but only through TipTap keyboard shortcuts,
 * which fire ONLY while the ProseMirror editor has focus. Click a toolbar
 * button, the label bar, or any panel first and Ctrl+Z silently does nothing.
 * This window-level capture handler routes the shortcut to undo/redo no matter
 * where focus sits, except inside another editable field (chat composer, rename
 * input, …) where the field's own native undo must win.
 *
 * Under collaboration this drives the Yjs UndoManager, so only LOCAL changes
 * are undone: a collaborator's edits are never rolled back.
 *
 * Returns a disposer; the host unregisters it when the editor unmounts.
 * Ported to the mobile WebView as setupUndoShortcut in editorHtml.ts; keep
 * the two in sync.
 */
/**
 * Structural view of ProseMirror's EditorView. Declared here rather than
 * imported: `prosemirror-view` is a transitive dependency, not a direct one,
 * and these two fields are all this needs.
 */
interface PmView {
  dom?: HTMLElement;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  state: { plugins?: any[] } & Record<string, any>;
}

/** The Yjs UndoManager, as much of it as this needs. */
interface UndoManagerLike {
  undo: () => unknown;
  redo: () => unknown;
}

/**
 * Find the collaboration UndoManager by scanning the plugin states.
 *
 * Deliberately not `yUndoPluginKey.getState(state)`: a PluginKey matches by
 * identity, so that call silently returns undefined whenever the y-prosemirror
 * instance we imported is not the one that created the plugin. That is a real
 * possibility here (BlockNote bundles its own, and on mobile the WebView pulls
 * both from a CDN), and the failure mode is exactly the silent no-op this whole
 * change exists to remove. Duck-typing the plugin state cannot miss that way.
 */
function undoManagerOf(view: PmView | undefined): UndoManagerLike | null {
  const plugins = view?.state?.plugins;
  if (!Array.isArray(plugins)) return null;
  for (const plugin of plugins) {
    try {
      const st = plugin?.getState?.(view!.state);
      if (st?.undoManager && typeof st.undoManager.undo === "function") {
        return st.undoManager as UndoManagerLike;
      }
    } catch {
      /* a plugin that dislikes being probed is not the one we want */
    }
  }
  return null;
}

/** The Yjs UndoManager internals that `destroy()` tears down. */
interface UndoManagerInternals {
  trackedOrigins: Set<unknown>;
  afterTransactionHandler: unknown;
  destroy: unknown;
  doc: { on: (event: string, handler: unknown) => void; isDestroyed?: boolean };
}

/** A ProseMirror plugin, as much of it as the revival patch touches. */
interface PmPluginLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getState?: (state: any) => any;
  spec: { view?: (view: PmView) => unknown };
}

const REVIVAL_PATCHED = Symbol.for("selfnote.undoRevival");

/**
 * Undo the teardown `UndoManager.destroy()` did, if it did one. The manager
 * puts itself in its own tracked origins on construction and only `destroy()`
 * takes it out, so its absence is the "dead" signal. Idempotent.
 *
 * These are yjs internals (13.6), so every field is checked first: attaching
 * an undefined listener would make every later doc transaction throw, which
 * is far worse than a dead undo. A manager whose doc was itself destroyed
 * (the note was closed) stays dead.
 */
function reviveUndoManager(manager: UndoManagerInternals): void {
  if (!(manager.trackedOrigins instanceof Set)) return;
  if (manager.trackedOrigins.has(manager)) return;
  if (
    typeof manager.afterTransactionHandler !== "function" ||
    typeof manager.destroy !== "function" ||
    typeof manager.doc?.on !== "function" ||
    manager.doc.isDestroyed
  ) {
    return;
  }
  manager.trackedOrigins.add(manager);
  manager.doc.on("afterTransaction", manager.afterTransactionHandler);
  manager.doc.on("destroy", manager.destroy);
}

/**
 * Keep the collaboration UndoManager alive across ProseMirror plugin-view
 * rebuilds.
 *
 * y-prosemirror's `yUndoPlugin` keeps its UndoManager in plugin STATE but
 * calls `undoManager.destroy()` from its plugin VIEW's `destroy`. ProseMirror
 * tears down and rebuilds every plugin view whenever the plugin set changes
 * (TipTap's `registerPlugin`, which our callout and math input rules use) and
 * whenever the editor view is remounted (React StrictMode, BlockNote's
 * `editable` toggle). The plugin state survives those, so the editor ends up
 * holding a destroyed manager that records nothing: undo has an empty stack
 * and Ctrl/Cmd+Z silently does nothing. The callout input rule registers its
 * plugin right after mount, so without this undo was dead from the start.
 *
 * TipTap's own Collaboration extension works around the same y-prosemirror
 * behaviour by wrapping the plugin's `spec.view`; this does the same: every
 * new plugin view first revives the manager it is about to bind to. Must run
 * before anything registers a plugin. Returns false when no UndoManager is
 * found (no collaboration), so the caller can tell.
 */
export function keepUndoManagerAlive(editor: UndoApi): boolean {
  const view = editor.prosemirrorView ?? editor._tiptapEditor?.view;
  const plugins = view?.state?.plugins as PmPluginLike[] | undefined;
  if (!view || !Array.isArray(plugins)) return false;
  for (const plugin of plugins) {
    let manager: UndoManagerInternals | undefined;
    try {
      manager = plugin?.getState?.(view.state)?.undoManager;
    } catch {
      continue;
    }
    if (!manager || typeof (manager as { undo?: unknown }).undo !== "function") continue;
    // A StrictMode double mount can already have killed it. Never let the
    // revival throw into the host's effect.
    try {
      reviveUndoManager(manager);
    } catch {
      /* the spec.view patch below still gets its chance */
    }
    const spec = plugin.spec as PmPluginLike["spec"] & { [REVIVAL_PATCHED]?: true };
    const original = spec.view;
    if (original && !spec[REVIVAL_PATCHED]) {
      spec.view = (v: PmView) => {
        try {
          const m = plugin.getState?.(v.state)?.undoManager as UndoManagerInternals | undefined;
          if (m) reviveUndoManager(m);
        } catch {
          /* fall through to the original view */
        }
        return original(v);
      };
      spec[REVIVAL_PATCHED] = true;
    }
    return true;
  }
  return false;
}

/** The slice of the BlockNote editor this shortcut needs. */
interface UndoApi {
  undo?: () => boolean;
  redo?: () => boolean;
  /** Public in BlockNote 0.54; preferred over the `_tiptapEditor` private. */
  prosemirrorView?: PmView;
  _tiptapEditor?: { view?: PmView };
}

export function registerUndoShortcut(
  editor: UndoApi,
  /**
   * Reported instead of swallowed. A silent catch on a user-facing shortcut is
   * how "Ctrl+Z does nothing" stayed undiagnosable: the one piece of
   * information needed to explain it was being thrown away on every keypress.
   */
  onError?: (message: string) => void,
): () => void {
  const viewOf = (): PmView | undefined =>
    editor.prosemirrorView ?? editor._tiptapEditor?.view;

  const handler = (e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    const isUndo = key === "z" && !e.shiftKey;
    const isRedo = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
    if (!isUndo && !isRedo) return;

    /*
     * Bail only when the focused field is positively known to be something
     * else. The previous form bailed whenever the editor's own DOM could not be
     * resolved, which is indistinguishable from "focus is in another field" and
     * meant an unknown editor DOM disabled the shortcut everywhere, silently.
     */
    const target = e.target as HTMLElement | null;
    const field = target?.closest?.("input, textarea, [contenteditable]");
    const editorDom = viewOf()?.dom;
    if (field && editorDom && !editorDom.contains(field)) return;

    e.preventDefault();
    try {
      // Driving the UndoManager directly means nothing depends on BlockNote's
      // extension registry, which looks up `yUndo` then `history` and throws
      // when neither is found; `withCollaboration` deliberately disables
      // `history`, so that path has one point of failure and no fallback.
      const manager = undoManagerOf(viewOf());
      if (manager) {
        if (isUndo) manager.undo();
        else manager.redo();
        return;
      }
      if (isUndo) editor.undo?.();
      else editor.redo?.();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : String(err));
    }
  };
  window.addEventListener("keydown", handler, true);
  return () => window.removeEventListener("keydown", handler, true);
}
