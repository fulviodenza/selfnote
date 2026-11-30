/*
 * Small app-wide UI plumbing: toasts, Escape-to-close, and media queries.
 *
 * Kept free of app state on purpose so any component (sidebar, modals, the
 * editor pane) can raise a toast or register a dismissible layer without
 * threading callbacks through AppRoot.
 */
import { useEffect, useRef, useState } from "react";

/* ============================== toasts ============================== */

export interface ToastAction {
  label: string;
  run: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  action?: ToastAction;
}

type Listener = (t: ToastItem | null) => void;
const listeners = new Set<Listener>();
let nextId = 1;

/**
 * Show a short confirmation or error at the bottom of the window. One at a
 * time: a new toast replaces the current one, which is what you want after
 * two quick actions (the Undo on screen belongs to the latest).
 */
export function toast(message: string, opts: { action?: ToastAction } = {}): void {
  const item: ToastItem = { id: nextId++, message, action: opts.action };
  for (const l of listeners) l(item);
}

/** Mount once near the root. */
export function ToastHost() {
  const [item, setItem] = useState<ToastItem | null>(null);
  useEffect(() => {
    const l: Listener = (t) => setItem(t);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  useEffect(() => {
    if (!item) return;
    // An action gets a little longer: it has to be read and then reached.
    const t = setTimeout(() => setItem(null), item.action ? 6000 : 4000);
    return () => clearTimeout(t);
  }, [item]);
  // The live region is always in the DOM: screen readers announce changes to
  // an existing region, and often ignore one that appears with its message.
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {item && (
        <span className="toast" key={item.id}>
          {item.message}
          {item.action && (
            <button
              className="toast-action"
              onClick={() => {
                setItem(null);
                item.action!.run();
              }}
            >
              {item.action.label}
            </button>
          )}
        </span>
      )}
    </div>
  );
}

/** Best-effort human message for a failed request. */
export function errorMessage(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/* ============================ Escape stack ============================ */

/*
 * Every open layer (modal, popover, side panel) registers here; Escape closes
 * only the topmost one. A single window listener in the bubble phase means
 * anything that handled Escape itself first (the editor's slash menu, an
 * input that cancels its own edit) can opt out with preventDefault.
 */
const escapeStack: Array<{ current: () => void }> = [];
let escapeListening = false;

function onEscapeKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
  const top = escapeStack[escapeStack.length - 1];
  if (!top) return;
  e.preventDefault();
  top.current();
}

export function useEscape(onClose: () => void, active = true): void {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    if (!active) return;
    escapeStack.push(ref);
    if (!escapeListening) {
      window.addEventListener("keydown", onEscapeKey);
      escapeListening = true;
    }
    return () => {
      const i = escapeStack.lastIndexOf(ref);
      if (i >= 0) escapeStack.splice(i, 1);
    };
  }, [active]);
}

/* ============================ media queries ============================ */

export function useMediaQuery(query: string): boolean {
  const get = () =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : false;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(query);
    const on = () => setMatches(mql.matches);
    on();
    mql.addEventListener("change", on);
    return () => mql.removeEventListener("change", on);
  }, [query]);
  return matches;
}

/* ============================ platform hints ============================ */

const isApple =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

/** "⌘" on Apple platforms, "Ctrl+" elsewhere, for shortcut hints. */
export const MOD = isApple ? "⌘" : "Ctrl+";
