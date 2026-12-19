/*
 * Small app-wide UI plumbing: toasts, Escape-to-close, and media queries.
 *
 * Kept free of app state on purpose so any component (sidebar, modals, the
 * editor pane) can raise a toast or register a dismissible layer without
 * threading callbacks through AppRoot.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import type { TintName } from "@selfnote/core";
import { Icon, type IconName } from "./Icon";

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

/* ============================ component set ============================ */

/*
 * The one component set (docs/DESIGN.md F7). Every screen composes these;
 * their look lives in the shared classes in styles.css (.btn, .icon-btn,
 * .input, .checkbox, .chip, .seg, .popover, .menu, .dialog, .side-panel,
 * .list-row, .empty-state, .toast) and all of them are on /showcase.html.
 */

/** Join class names, skipping the falsy ones. */
export const cls = (...names: Array<string | false | null | undefined>) =>
  names.filter(Boolean).join(" ");

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

/**
 * A text button. 32 tall; `size="sm"` is the 30 of the sheet toolbar (Share),
 * `size="lg"` the 36 primary of a dialog or card.
 * `pressed` marks a toggle that is on (a panel open): a quiet wash, never the
 * selection style (F5).
 */
export function Button({
  variant = "secondary",
  size = "md",
  icon,
  pressed,
  className,
  children,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  pressed?: boolean;
}) {
  return (
    <button
      type={type}
      className={cls("btn", `btn-${variant}`, size === "lg" && "btn-lg", size === "sm" && "btn-sm", className)}
      aria-pressed={pressed}
      {...rest}
    >
      {icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  );
}

/** A square icon-only button: 28 visual, 32 hit. `label` is required. */
export function IconButton({
  icon,
  label,
  size = 16,
  pressed,
  className,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName;
  label: string;
  size?: number;
  pressed?: boolean;
}) {
  return (
    <button
      type={type}
      className={cls("icon-btn", className)}
      aria-label={label}
      title={rest.title ?? label}
      aria-pressed={pressed}
      {...rest}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input className={cls("input", className)} {...rest} />;
}

/** A labelled form field: label above, its own error under it. */
export function Field({
  label,
  error,
  htmlFor,
  children,
}: {
  label: string;
  error?: string | null;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error && (
        <div className="field-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

/** The custom 16px checkbox; with `label`, the whole line toggles it. */
export function Checkbox({
  label,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label?: ReactNode }) {
  const box = <input type="checkbox" className={cls("checkbox", className)} {...rest} />;
  if (!label) return box;
  return (
    <label className="checkbox-label">
      {box}
      <span>{label}</span>
    </label>
  );
}

/** Filters, labels, quick choices. `on` takes the accent wash. */
export function Chip({
  on,
  className,
  children,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return (
    <button
      type={type}
      className={cls("chip", on && "on", className)}
      aria-pressed={on}
      {...rest}
    >
      {children}
    </button>
  );
}

/** One choice out of a few, shown side by side. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? "seg-btn on" : "seg-btn"}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------ popover ------------------------------ */

/** What a popover hangs off: an element, or a point (a right-click). */
export type PopoverAnchor = HTMLElement | { x: number; y: number };

/*
 * React events bubble through portals to the component that rendered them, so
 * a click inside a row's menu would also reach the row. Everything a popover
 * renders stops here.
 */
const stop = (e: SyntheticEvent) => e.stopPropagation();
const STOP_PROPS = {
  onClick: stop,
  onDoubleClick: stop,
  onContextMenu: stop,
  onMouseDown: stop,
  onPointerDown: stop,
  onDragStart: stop,
};

/**
 * A floating surface anchored to an element or a point: surface, radius 12,
 * hairline, the one floating shadow. Rendered into <body> with fixed
 * positioning, so a scrolling sidebar or a transformed drawer cannot clip it.
 * Flips above the anchor when there is no room below; Escape and a click
 * outside close it.
 */
export function Popover({
  anchor,
  onClose,
  align = "start",
  className,
  role,
  label,
  children,
  width,
}: {
  anchor: PopoverAnchor | null;
  onClose: () => void;
  align?: "start" | "end";
  className?: string;
  role?: string;
  label?: string;
  children: ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const open = anchor !== null;
  useEscape(onClose, open);

  /*
   * Focus moves into the popover while it is open and goes back to where it
   * was when it closes. Without the first half the caret stays in the editor
   * behind the scrim, and typing edits the page; without the second, the
   * focused item unmounts and focus drops to <body>, so the next Tab starts
   * from the top of the document. Content that focuses itself (an autofocus
   * input, a Menu's first item) is left alone, and so is whatever took focus
   * as the popover closed (a rename input, a dialog).
   */
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const now = document.activeElement;
      if (before && before.isConnected && (!now || now === document.body)) {
        before.focus({ preventScroll: true });
      }
    };
  }, [open]);
  // Taking focus waits for the first placement: until then the popover is
  // visibility: hidden, and a hidden element cannot be focused.
  const placed = pos !== null;
  useEffect(() => {
    const el = ref.current;
    if (!open || !placed || !el) return;
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
  }, [open, placed]);

  /*
   * A shell shortcut (Ctrl/Cmd+K, Ctrl/Cmd+\, ...) acts on what is under the
   * popover, so the popover closes first: otherwise a row menu outlives the
   * sidebar it belongs to, or Search opens beneath it. Clipboard, select-all
   * and undo keys are for the popover's own content and leave it open.
   */
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === "Control" || e.key === "Meta" || e.key === "Shift" || e.key === "Alt") return;
      if ("cxvaz".includes(e.key.toLowerCase())) return;
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const place = () => {
      const r =
        anchor instanceof HTMLElement
          ? anchor.getBoundingClientRect()
          : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const gap = 4;
      const margin = 8;
      let left = align === "end" ? r.right - w : r.left;
      left = Math.max(margin, Math.min(left, vw - w - margin));
      let top = r.bottom + gap;
      if (top + h > vh - margin && r.top - gap - h >= margin) top = r.top - gap - h;
      top = Math.max(margin, Math.min(top, vh - h - margin));
      setPos({ top, left });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    window.addEventListener("resize", place);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [anchor, align]);

  if (!anchor) return null;
  return createPortal(
    <div {...STOP_PROPS}>
      <div
        className="popover-scrim"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={ref}
        className={cls("popover", className)}
        tabIndex={-1}
        role={role}
        aria-label={label}
        style={{
          top: pos?.top ?? 0,
          left: pos?.left ?? 0,
          width,
          visibility: pos ? undefined : "hidden",
        }}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

/**
 * A Popover of MenuItems. Arrow keys move between items, the first one takes
 * focus on open, and choosing an item is up to the item's onClick (which
 * usually closes the menu first).
 */
export function Menu({
  anchor,
  onClose,
  align = "start",
  label,
  className,
  children,
}: {
  anchor: PopoverAnchor | null;
  onClose: () => void;
  align?: "start" | "end";
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!anchor) return;
    const raf = requestAnimationFrame(() => {
      ref.current?.querySelector<HTMLElement>(".menu-item:not(:disabled)")?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [anchor]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [
      ...(ref.current?.querySelectorAll<HTMLElement>(".menu-item:not(:disabled)") ?? []),
    ];
    if (items.length === 0) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
    items[next].focus();
  };
  return (
    <Popover anchor={anchor} onClose={onClose} align={align} role="menu" label={label} className={cls("menu", className)}>
      <div ref={ref} onKeyDown={onKeyDown}>
        {children}
      </div>
    </Popover>
  );
}

export function MenuItem({
  icon,
  danger,
  hint,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: IconName;
  danger?: boolean;
  hint?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={cls("menu-item", danger && "danger", className)}
      {...rest}
    >
      {icon && <Icon name={icon} size={16} />}
      <span className="menu-item-label">{children}</span>
      {hint && <span className="menu-item-hint">{hint}</span>}
    </button>
  );
}

export const MenuSeparator = () => <div className="menu-sep" role="separator" />;

/** Remembers the element a popover hangs off; `toggle` opens and closes it. */
export function useAnchor() {
  const [anchor, setAnchor] = useState<PopoverAnchor | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const toggle = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      const el = e.currentTarget;
      setAnchor((cur) => (cur ? null : el));
    },
    [],
  );
  return { anchor, setAnchor, open: anchor !== null, close, toggle };
}

/* ------------------------------ dialog ------------------------------ */

/**
 * A modal card over the scrim. Rendered into <body>, so opening one from the
 * narrow-window drawer (a transformed, fixed ancestor) still centres it.
 */
export function Dialog({
  title,
  label,
  onClose,
  width = 480,
  top,
  className,
  children,
}: {
  /** Shown in the dialog's head bar; omit for a dialog with no head. */
  title?: string;
  /** Accessible name when there is no visible title. */
  label?: string;
  onClose: () => void;
  width?: number;
  /** Sit high on the screen, like a command palette, instead of centred. */
  top?: boolean;
  className?: string;
  children: ReactNode;
}) {
  useEscape(onClose);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Take focus unless something inside already asked for it (autoFocus).
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) el.focus();
  }, []);
  return createPortal(
    <div
      className={top ? "scrim top" : "scrim"}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={cls("dialog", className)}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? label}
        tabIndex={-1}
        style={{ width: `min(${width}px, calc(100vw - 32px))` }}
      >
        {title !== undefined && (
          <div className="dialog-head">
            <h2 className="dialog-title">{title}</h2>
            <IconButton icon="x" label="Close" onClick={onClose} />
          </div>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}

/* ----------------------------- side panel ----------------------------- */

/** The one right-hand panel slot (History, Assist): 360 wide, under the bar. */
export function SidePanel({
  title,
  icon,
  actions,
  onClose,
  hidden,
  className,
  children,
}: {
  title: string;
  icon?: IconName;
  actions?: ReactNode;
  onClose: () => void;
  hidden?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <aside className={cls("side-panel", className)} hidden={hidden} aria-label={title}>
      <div className="side-panel-head">
        <span className="side-panel-title">
          {icon && <Icon name={icon} size={16} />}
          {title}
        </span>
        <div className="side-panel-actions">
          {actions}
          <IconButton icon="x" label="Close" onClick={onClose} />
        </div>
      </div>
      {children}
    </aside>
  );
}

/* ------------------------------ list rows ------------------------------ */

/**
 * A 40px row of a list view: optional leading control, icon, title, right
 * aligned metadata, and trailing actions. Clickable when `onClick` is set.
 */
export function ListRow({
  leading,
  icon,
  title,
  titleClassName,
  meta,
  actions,
  onClick,
  className,
}: {
  leading?: ReactNode;
  icon?: ReactNode;
  title: ReactNode;
  titleClassName?: string;
  meta?: ReactNode;
  actions?: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <div
      className={cls("list-row", onClick && "clickable", className)}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      {leading}
      {icon && <span className="list-row-icon">{icon}</span>}
      <span className={cls("list-row-title", titleClassName)}>{title}</span>
      {meta && <span className="list-row-meta">{meta}</span>}
      {actions && (
        <span className="list-row-actions" onClick={stop}>
          {actions}
        </span>
      )}
    </div>
  );
}

/** Placeholder rows while a list loads: the layout holds, nothing jumps. */
export function SkeletonRows({ count = 5 }: { count?: number }) {
  return (
    <div className="skeleton" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton-row">
          <span className="skeleton-dot" />
          <span className="skeleton-bar" style={{ width: `${40 + ((i * 23) % 40)}%` }} />
        </div>
      ))}
    </div>
  );
}

/** Never a bare blank: one line and, at most, one action. */
export function EmptyState({
  title,
  action,
}: {
  title: ReactNode;
  action?: { label: string; onClick: () => void; icon?: IconName };
}) {
  return (
    <div className="empty-state">
      <p className="empty-state-title">{title}</p>
      {action && (
        <Button variant="primary" icon={action.icon} onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}

/** What went wrong, and a way to try again. */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="empty-state error-state" role="alert">
      <p className="empty-state-title">{message}</p>
      {onRetry && (
        <Button variant="secondary" icon="rotate-ccw" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

/* ------------------------------ shell bars ------------------------------ */

/**
 * The sheet's toolbar (docs/DESIGN.md W3), 48 high with no line under it:
 * where you are on the left, actions on the right.
 */
export function HeaderBar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <header className="bar">
      <div className="bar-identity">{children}</div>
      {actions && <div className="bar-actions">{actions}</div>}
    </header>
  );
}

/**
 * A view's name in the toolbar: the last (and only) breadcrumb item. The big
 * serif name sits in the column (ViewHeading); this one says where you are.
 */
export function ViewTitle({ children }: { children: ReactNode }) {
  return <span className="crumb-current">{children}</span>;
}

/** A view's title at the top of its column: serif 34, with quiet meta beside it. */
export function ViewHeading({ children, meta }: { children: ReactNode; meta?: ReactNode }) {
  return (
    <div className="view-heading">
      <h1 className="view-heading-title">{children}</h1>
      {meta !== undefined && meta !== null && <span className="view-heading-meta">{meta}</span>}
    </div>
  );
}

/* ------------------------------ tints ------------------------------ */

/**
 * A chip in one of the five content tints (labels, due dates): `bg` fill with
 * `ink` text, 22 high. Colour is for the user's things only (DESIGN.md F8).
 */
export function TintChip({
  tint,
  children,
  className,
  onRemove,
  removeLabel,
}: {
  tint: TintName;
  children: ReactNode;
  className?: string;
  /** Shows a small x that calls this. */
  onRemove?: () => void;
  removeLabel?: string;
}) {
  return (
    <span className={cls("tint-chip", `tint-${tint}`, className)}>
      {children}
      {onRemove && (
        <button type="button" className="tint-chip-x" aria-label={removeLabel ?? "Remove"} onClick={onRemove}>
          <Icon name="x" size={11} />
        </button>
      )}
    </span>
  );
}

/** A collaborator: a 24 circle in their tint with an initial. */
export function Avatar({ name, tint, title }: { name: string; tint: TintName | null; title?: string }) {
  return (
    <span className={cls("avatar", tint && `tint-${tint}`)} title={title ?? name} aria-label={title ?? name}>
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/** The sync state as words with a 6px dot: "Saved" while all is well. */
export function SyncDot({ tone, children }: { tone: "live" | "warn" | "danger" | "idle"; children: ReactNode }) {
  return (
    <span className={cls("sync", `sync-${tone}`)} role="status">
      <span className="sync-dot" aria-hidden />
      {children}
    </span>
  );
}
