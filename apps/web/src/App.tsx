import { VaultDialog } from "./VaultDialog";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  activeUsedLabels,
  applyUpdateBase64,
  labelTint,
  createDocConnection,
  type ConnectionStatus,
  type DocConnection,
} from "@selfnote/core";
import {
  CollaborativeEditor,
  createImporter,
  type EditorUser,
  type ExtractedAttachment,
  type ExtractedLink,
  type LinkNoteDoc,
  type LinkNoteProvider,
} from "@selfnote/editor";
import {
  api,
  ensureWorkspace,
  isAuthed,
  type Document,
  type FileAsset,
  type ResolvedShare,
  type ShareAnalytics,
  type AiStatus,
  type AiProposal,
} from "./api";
import { AssistPanel, type AiEditor } from "./AssistPanel";
import { HistoryPanel } from "./components/history/HistoryPanel";
import { NoteAiActions, type ActionEditor } from "./NoteAiActions";
import { LabelBar, LABELS_CHANGED_EVENT } from "./LabelBar";
import { SearchModal, FILTER_LABEL_EVENT } from "./SearchModal";
import type { Label } from "./api";

/** Label-filter chips shown in the sidebar before expanding. */
const LABEL_FILTER_PREVIEW = 8;
import { AiProposalBanner, AiDiffPreview } from "./AiProposals";
import { BacklinksPanel } from "./BacklinksPanel";
import { GraphView } from "./GraphView";
import { importObsidianVault, type ImportProgress } from "./obsidian";
import { TaskView } from "./TaskView";
import { countEditedMath, findLiteralMathEdits } from "@selfnote/editor";
import { TaskControls } from "./TaskControls";
import { PresenceChips } from "./Presence";
import { Icon, type IconName } from "./Icon";
import type { Task } from "./api";
import { groupFor } from "./tasks";
import { computeMove, descendantIds, type DropPlacement } from "@selfnote/core";
import tokens from "@selfnote/core/tokens.json";

/**
 * Private drag payload for a sidebar page. Deliberately not text/plain: the
 * editor accepts that natively, so a row dropped on the note body would insert
 * its contents into the document.
 */
const PAGE_DRAG_TYPE = "application/x-selfnote-page";
import {
  syncUrl,
  needsOnboarding,
  saveServer,
  deriveFromBase,
  chosenServer,
  forgetServer,
  shareLink,
} from "./server";
import { closeDesktopWindow, isDesktop, setDesktopTitle } from "./desktop";
import { SettingsDialog, type SettingsSection, type ThemeChoice } from "./Settings";
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  HeaderBar,
  IconButton,
  Input,
  ListRow,
  MOD,
  Menu,
  MenuItem,
  Popover,
  SkeletonRows,
  ToastHost,
  ViewHeading,
  ViewTitle,
  SyncDot,
  cls,
  errorMessage,
  toast,
  useAnchor,
  useEscape,
  useMediaQuery,
  type PopoverAnchor,
} from "./ui";

// Derived from the page origin in the browser; absolute when a server is configured.
const SYNC_URL = syncUrl();

const NAMES = ["Ada", "Linus", "Grace", "Alan", "Margaret", "Dennis", "Barbara", "Ken"];
// Collaborator colours: the accent and ink tones from the shared tokens, not a
// rainbow. Mid tones, so a cursor reads on both the light and dark page.
const COLORS = tokens.presence;
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const randomUser = (): EditorUser => ({
  name: `${pick(NAMES)} ${Math.floor(Math.random() * 90 + 10)}`,
  color: pick(COLORS),
});

const THEME_CHOICE_KEY = "selfnote_theme_choice";

function useTheme() {
  // Until the user picks one, follow the system setting (and keep following it
  // if it changes). The first explicit toggle is remembered per device.
  const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
  /*
   * The explicit choice lives under its own key. The old "selfnote_theme" was
   * written on every launch, so a stored "light" says nothing; a stored "dark"
   * can only have come from the toggle, so that one is honoured.
   */
  const [chosen, setChosen] = useState<"light" | "dark" | null>(() => {
    try {
      const v = localStorage.getItem(THEME_CHOICE_KEY);
      if (v === "light" || v === "dark") return v;
      return localStorage.getItem("selfnote_theme") === "dark" ? "dark" : null;
    } catch {
      return null;
    }
  });
  const theme: "light" | "dark" = chosen ?? (systemDark ? "dark" : "light");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  // Settings > Appearance: System clears the stored choice.
  const setChoice = (c: ThemeChoice) => {
    setChosen(c === "system" ? null : c);
    try {
      if (c === "system") {
        localStorage.removeItem(THEME_CHOICE_KEY);
        localStorage.removeItem("selfnote_theme");
      } else {
        localStorage.setItem(THEME_CHOICE_KEY, c);
      }
    } catch {
      /* storage unavailable: keep in-memory only */
    }
  };
  const toggle = () => setChoice(theme === "light" ? "dark" : "light");
  const choice: ThemeChoice = chosen ?? "system";
  return { theme, toggle, choice, setChoice };
}

export function App() {
  const shared = window.location.pathname.match(/^\/shared\/([\w-]+)/);
  // Native (desktop) builds have no serving origin — ask which instance to use.
  if (needsOnboarding() && !shared) return <WebOnboarding />;
  return shared ? <SharedView shareId={shared[1]} /> : <AppRoot />;
}

function WebOnboarding() {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${deriveFromBase(url).api}/healthz`);
      if (!res.ok) throw new Error();
      saveServer(url);
      window.location.reload();
    } catch {
      setError("Couldn’t reach that server. Check the address.");
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <form className="auth-card" onSubmit={connect}>
        <div className="auth-head">
          <div className="auth-brand">selfnote</div>
          <div className="auth-sub">Connect to your Selfnote server to get started.</div>
        </div>
        <Field label="Server address" htmlFor="onboard-url" error={error}>
          <Input
            id="onboard-url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="selfnote.example.com"
            aria-invalid={!!error}
            autoFocus
          />
        </Field>
        <Button variant="primary" size="lg" type="submit" className="auth-submit" disabled={busy}>
          {busy ? "Connecting…" : "Connect"}
        </Button>
        <div className="auth-server">We add /api and /ws automatically, and default to https.</div>
      </form>
    </div>
  );
}

/* ============================= authenticated app ============================= */

function AppRoot() {
  const user = useMemo(randomUser, []);
  const { theme, toggle: toggleTheme, choice: themeChoice, setChoice: setThemeChoice } = useTheme();

  const [booting, setBooting] = useState(true);
  const [authed, setAuthed] = useState(false);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [docs, setDocs] = useState<Document[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  // Browser-style tabs: the ordered set of open page ids. Every "open a page"
  // path goes through openDoc so the page joins the strip; persisted so the
  // open set survives reloads.
  const [tabs, setTabs] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("selfnote_tabs");
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("selfnote_tabs", JSON.stringify(tabs));
    } catch {
      /* storage unavailable — keep in-memory only */
    }
  }, [tabs]);
  // Which surface fills the main pane: the editor for a page, the agenda, the
  // workspace graph, or one of the System shelves (assets / archive / trash).
  const [view, setView] = useState<
    "editor" | "tasks" | "graph" | "assets" | "archive" | "trash"
  >("editor");
  const [error, setError] = useState<string | null>(null);
  // The Settings dialog and the section it opens on.
  const [vaultOpen, setVaultOpen] = useState(false);
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  // Labels are shown unless switched off (the sidebar's Labels toggle). In v2
  // colour belongs to the user's things, labels among them, so they are on by
  // default. The key is new: the old one ("selfnote_labels_shown") held "0" on
  // every device that had never chosen, so it cannot tell a choice from a default.
  const [labelsShown, setLabelsShown] = useState<boolean>(
    () => localStorage.getItem("selfnote_labels") !== "off",
  );
  // The open page's sync state, mirrored to the sidebar footer.
  const [syncStatus, setSyncStatus] = useState<ConnectionStatus | null>(null);
  useEffect(() => {
    localStorage.setItem("selfnote_labels", labelsShown ? "on" : "off");
  }, [labelsShown]);

  /*
   * The sidebar is docked on a wide window (and can be hidden there, per
   * device), and is a drawer over the content on a narrow one, closed until
   * asked for. Opening a page or a view closes the drawer: on a phone-sized
   * screen the point of picking something is to look at it.
   */
  const narrow = useMediaQuery("(max-width: 900px)");
  const [sidebarHidden, setSidebarHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem("selfnote_sidebar_hidden") === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("selfnote_sidebar_hidden", sidebarHidden ? "1" : "0");
    } catch {
      /* storage unavailable: keep in-memory only */
    }
  }, [sidebarHidden]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sidebarShown = narrow ? drawerOpen : !sidebarHidden;
  const toggleSidebar = useCallback(() => {
    if (narrow) setDrawerOpen((v) => !v);
    else setSidebarHidden((v) => !v);
  }, [narrow]);
  useEscape(() => setDrawerOpen(false), narrow && drawerOpen);
  // Leaving the narrow layout closes the drawer, so it does not pop back open
  // on its own the next time the window gets narrow.
  useEffect(() => {
    if (!narrow) setDrawerOpen(false);
  }, [narrow]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.code === "Backslash") {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);

  // A page the user just created gets the caret as soon as its editor is up.
  const [focusDocId, setFocusDocId] = useState<string | null>(null);
  // Switching away before its editor was ready cancels the pending focus, so a
  // later visit to that page does not steal the caret.
  useEffect(() => {
    setFocusDocId((f) => (f && f !== activeId ? null : f));
  }, [activeId]);

  const openDoc = useCallback((id: string) => {
    setView("editor");
    setTabs((cur) => (cur.includes(id) ? cur : [...cur, id]));
    setActiveId(id);
    setDrawerOpen(false);
  }, []);
  const openView = useCallback((v: MainView) => {
    setView(v);
    setDrawerOpen(false);
  }, []);

  const closeTab = useCallback((id: string) => {
    setTabs((cur) => {
      const idx = cur.indexOf(id);
      const next = cur.filter((t) => t !== id);
      // Closing the active tab activates its right neighbor (or the new last).
      setActiveId((active) =>
        active === id ? next[Math.min(idx, next.length - 1)] ?? null : active,
      );
      return next;
    });
  }, []);

  /*
   * Only the latest reload may replace the list. createPage adds the new page
   * locally and reloads without waiting, so two quick New page clicks could
   * otherwise let an older reload (fetched before page 2 existed) land last
   * and drop page 2 out from under its open editor.
   */
  const reloadSeq = useRef(0);
  const reload = useCallback(async (wsId: string) => {
    const seq = ++reloadSeq.current;
    const list = await api.listDocuments(wsId);
    if (seq === reloadSeq.current) setDocs(list);
    return list;
  }, []);

  const boot = useCallback(async () => {
    setBooting(true);
    setError(null);
    try {
      const wsId = await ensureWorkspace();
      setWorkspaceId(wsId);
      const list = await reload(wsId);
      // Honor a #doc-<id> deep link (e.g. the location a saved conversation
      // reports), otherwise fall back to the current page, the restored tabs,
      // or the first page. Tabs pointing at deleted docs are pruned.
      const deepLink = window.location.hash.match(/#doc-([\w-]+)/)?.[1];
      const target = deepLink && list.some((d) => d.id === deepLink) ? deepLink : null;
      setTabs((cur) => {
        const kept = cur.filter((id) => list.some((d) => d.id === id));
        setActiveId((active) => {
          const fallback =
            (active && list.some((d) => d.id === active) ? active : null) ??
            kept[0] ??
            list[0]?.id ??
            null;
          const next = target ?? fallback;
          if (next && !kept.includes(next)) kept.push(next);
          return next;
        });
        return kept;
      });
      setAuthed(true);
    } catch (e) {
      if ((e as { status?: number }).status === 401) setAuthed(false);
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBooting(false);
    }
  }, [reload]);

  useEffect(() => {
    (async () => {
      if (isAuthed() || (await api.restore())) await boot();
      else setBooting(false);
    })();
  }, [boot]);

  const createPage = async (parentId: string | null) => {
    if (!workspaceId) return;
    let doc: Document;
    try {
      doc = await api.createDocument(workspaceId, parentId, "Untitled");
    } catch (e) {
      toast(errorMessage(e, "Couldn’t create the page."));
      return;
    }
    // Open it straight away; the full list catches up in the background.
    setDocs((cur) => (cur.some((d) => d.id === doc.id) ? cur : [...cur, doc]));
    setFocusDocId(doc.id);
    openDoc(doc.id);
    void reload(workspaceId).catch(() => undefined);
  };
  const rename = async (id: string, title: string) => {
    try {
      await api.updateDocument(id, { title: title.trim() || "Untitled" });
    } catch (e) {
      toast(errorMessage(e, "Couldn’t rename the page."));
    }
    if (workspaceId) await reload(workspaceId).catch(() => undefined);
  };
  /*
   * Reparent and/or reorder a page. Optimistic: the tree is reordered locally
   * so the row lands where it was dropped without waiting for a round trip,
   * then reconciled from the server. A refused move (into its own subtree, or
   * across workspaces) comes back 400 and the reload puts the row back.
   */
  const movePage = async (id: string, patch: { parent_id: string | null; position: number }) => {
    setDocs((cur) =>
      cur
        .map((d) => (d.id === id ? { ...d, ...patch } : d))
        .sort((a, b) => a.position - b.position),
    );
    try {
      await api.updateDocument(id, patch);
    } catch (e) {
      // Without this the rejection escapes as an unhandled promise rejection
      // and the row simply snaps back with no explanation. The server refuses
      // moves for real reasons (a loop, another workspace), so say which. A
      // toast, not the app-level error: that one replaces the whole UI.
      toast(errorMessage(e, "Couldn’t move that page."));
    } finally {
      // Reconcile either way, and never let a failing reload mask the original
      // error by throwing out of the finally.
      if (workspaceId) await reload(workspaceId).catch(() => undefined);
    }
  };
  /*
   * Archive or trash a page from the tree, with an Undo in the toast. Both
   * used to happen silently, so a stray click on the hover icons made a page
   * vanish with no hint of where it went.
   */
  const shelve = async (id: string, shelf: "archived" | "trashed") => {
    const title = docs.find((d) => d.id === id)?.title || "Untitled";
    const wasOpen = tabs.includes(id);
    try {
      await api.updateDocument(id, shelf === "archived" ? { archived: true } : { trashed: true });
    } catch (e) {
      toast(errorMessage(e, "That didn’t work. Try again."));
      return;
    }
    closeTab(id);
    if (workspaceId) await reload(workspaceId).catch(() => undefined);
    toast(shelf === "trashed" ? `Moved “${title}” to trash` : `Archived “${title}”`, {
      action: {
        label: "Undo",
        run: async () => {
          try {
            await api.updateDocument(id, shelf === "archived" ? { archived: false } : { trashed: false });
          } catch (e) {
            toast(errorMessage(e, "Couldn’t restore the page."));
            return;
          }
          if (workspaceId) await reload(workspaceId).catch(() => undefined);
          if (wasOpen) openDoc(id);
        },
      },
    });
  };
  const archive = (id: string) => shelve(id, "archived");
  const trash = (id: string) => shelve(id, "trashed");
  const logout = () => {
    setSettings(null);
    api.logout();
    setAuthed(false);
    setDocs([]);
    setActiveId(null);
    setTabs([]);
    setWorkspaceId(null);
  };

  const [importing, setImporting] = useState<ImportProgress | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const runImport = async (files: FileList | null) => {
    if (!files || files.length === 0 || !workspaceId) return;
    setImporting({ done: 0, total: 0, label: "Starting…" });
    try {
      await importObsidianVault(Array.from(files), workspaceId, setImporting);
      const list = await reload(workspaceId);
      setActiveId((cur) => cur ?? list[0]?.id ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Test hook (only when ?__e2e is present) so the import can be driven without
  // the native folder-picker dialog.
  useEffect(() => {
    if (window.location.search.includes("__e2e")) {
      const w = window as unknown as { __runImport?: typeof runImport; __createImporter?: typeof createImporter };
      w.__runImport = runImport;
      w.__createImporter = createImporter;
    }
  });

  const activeDoc = docs.find((d) => d.id === activeId) ?? null;
  const childPages = docs.filter((d) => d.parent_id === activeId);
  // The open page's parent chain, root first, for the header bar breadcrumb.
  const crumbs = useMemo(() => {
    const byId = new Map(docs.map((d) => [d.id, d]));
    const chain: Document[] = [];
    const seen = new Set<string>();
    let cur = activeDoc?.parent_id ? byId.get(activeDoc.parent_id) : undefined;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      chain.unshift(cur);
      cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
    }
    return chain;
  }, [docs, activeDoc]);

  // W12: the desktop window title follows the page or view ("Weekly plan -
  // Selfnote"). A no-op in the browser, whose tab title stays as it was.
  const windowTitle =
    view === "editor"
      ? activeDoc
        ? activeDoc.title || "Untitled"
        : null
      : VIEW_NAMES[view];
  useEffect(() => {
    setDesktopTitle(authed && windowTitle ? `${windowTitle} - Selfnote` : "Selfnote");
  }, [windowTitle, authed]);

  // Ctrl/Cmd+K search palette.
  const [showSearch, setShowSearch] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setShowSearch((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Tab / app shortcuts. In the desktop shell nothing is browser-reserved, so
  /*
   * Ctrl/Cmd+W closes the active page tab, and Ctrl/Cmd+Q closes the app (the
   * macOS menu also binds Quit natively).
   *
   * In a browser Ctrl/Cmd+W never reaches us: Chrome, Firefox and Safari
   * reserve it and ignore preventDefault, so the binding below only does
   * anything in the desktop shell, which owns its window. That is not a bug to
   * be fixed, it is the browser's rule. Alt+W is therefore the browser alias.
   *
   * `e.code` is the physical key, which matters because on macOS Option+W has
   * an `e.key` of "∑".
   */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const altOnly = e.altKey && !mod;
      if (e.code === "KeyW" && !e.shiftKey && ((mod && !e.altKey) || altOnly)) {
        /*
         * Alt+W fires while typing too. It used to be suppressed inside
         * editable fields so that Option+W could still type "∑" on macOS, but
         * that made the browser alias useless precisely where it is needed,
         * since the caret is almost always in the editor. preventDefault is
         * the precise tool for that: it closes the tab and swallows the
         * character, so the guard was solving with a hammer what this line
         * already solves exactly.
         */
        e.preventDefault();
        if (view === "editor" && activeId) closeTab(activeId);
      } else if (e.code === "KeyQ" && mod && !e.shiftKey && !e.altKey) {
        if (closeDesktopWindow()) e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, activeId, closeTab]);

  const handleAutoTitle = async (title: string) => {
    const d = docs.find((x) => x.id === activeId);
    if (!d || d.title !== "Untitled" || !title || title === d.title) return;
    await api.updateDocument(d.id, { title });
    if (workspaceId) await reload(workspaceId);
  };

  if (booting) return <div className="center-msg">Loading…</div>;
  if (!authed) return <LoginScreen onDone={boot} theme={theme} onToggleTheme={toggleTheme} />;
  if (error) {
    return (
      <div className="fatal">
        <b>Something went wrong.</b>
        <div>{error}</div>
      </div>
    );
  }

  const sidebarClass = narrow
    ? drawerOpen
      ? "drawer open"
      : "drawer"
    : sidebarHidden
      ? "hidden"
      : "";

  return (
    <div className={narrow ? "layout narrow" : "layout"}>
      <ToastHost />
      {narrow && drawerOpen && (
        <div className="drawer-scrim" onClick={() => setDrawerOpen(false)} aria-hidden />
      )}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        style={{ display: "none" }}
        onChange={(e) => runImport(e.target.files)}
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
      />
      {importing && (
        <div className="import-overlay">
          <div className="import-card">
            <div className="import-title">Importing your vault…</div>
            <div className="import-label">{importing.label}</div>
            <div className="import-bar">
              <div
                className="import-fill"
                style={{
                  width: `${importing.total ? (importing.done / importing.total) * 100 : 5}%`,
                }}
              />
            </div>
            <div className="import-count">
              {importing.done} / {importing.total || "…"}
            </div>
          </div>
        </div>
      )}
      <Sidebar
        className={sidebarClass}
        narrow={narrow}
        onHide={toggleSidebar}
        docs={docs}
        activeId={activeId}
        workspaceId={workspaceId}
        view={view}
        labelsShown={labelsShown}
        onToggleLabels={() => setLabelsShown((v) => !v)}
        onOpen={openDoc}
        onOpenView={openView}
        onCreate={createPage}
        onRename={rename}
        onArchive={archive}
        onTrash={trash}
        onMove={(id, patch) => void movePage(id, patch)}
        onOpenSearch={() => setShowSearch(true)}
        syncStatus={view === "editor" && activeDoc ? syncStatus : null}
        onOpenVaults={() => { setDrawerOpen(false); setVaultOpen(true); }}
        onOpenSettings={() => {
          // The dialog opens over the page, so the drawer gets out of the way.
          setDrawerOpen(false);
          setSettings("account");
        }}
      />
      {vaultOpen && <VaultDialog onClose={() => setVaultOpen(false)} />}
      {settings && (
        <SettingsDialog
          initial={settings}
          onClose={() => setSettings(null)}
          workspaceId={workspaceId}
          themeChoice={themeChoice}
          onThemeChoice={setThemeChoice}
          labelsShown={labelsShown}
          onLogout={logout}
          onPickVault={() => {
            setSettings(null);
            fileInputRef.current?.click();
          }}
        />
      )}
      {showSearch && workspaceId && (
        <SearchModal
          workspaceId={workspaceId}
          onOpenPage={openDoc}
          onClose={() => setShowSearch(false)}
        />
      )}
      <div className="desk-main">
        <TabStrip
          tabs={tabs}
          docs={docs}
          activeId={view === "editor" ? activeId : null}
          onSelect={openDoc}
          onClose={closeTab}
          onNew={() => createPage(null)}
          sidebarToggle={!sidebarShown || narrow ? toggleSidebar : undefined}
        />
        {/* The one sheet (DESIGN.md W1): every page and view renders inside it. */}
        <main className={cls("sheet", view === "graph" && "sheet-bleed")}>
        {view === "graph" && workspaceId ? (
          <GraphView workspaceId={workspaceId} activeId={activeId} onOpen={openDoc} />
        ) : view === "tasks" && workspaceId ? (
          <TaskView workspaceId={workspaceId} onOpen={openDoc} onNewPage={() => createPage(null)} />
        ) : view === "assets" && workspaceId ? (
          <AssetsView workspaceId={workspaceId} onOpenPage={openDoc} />
        ) : (view === "archive" || view === "trash") && workspaceId ? (
          <ShelfView
            key={view}
            shelf={view}
            workspaceId={workspaceId}
            onChanged={() => reload(workspaceId)}
          />
        ) : activeId && activeDoc ? (
          <EditorPane
            key={activeId}
            doc={activeDoc}
            crumbs={crumbs}
            onRename={rename}
            user={user}
            theme={theme}
            labelsShown={labelsShown}
            childPages={childPages}
            onOpenPage={openDoc}
            onAutoTitle={handleAutoTitle}
            autoFocus={focusDocId === activeId}
            onFocused={() => setFocusDocId(null)}
            onStatus={setSyncStatus}
          />
        ) : (
          <div className="view">
            <HeaderBar>
              <ViewTitle>Pages</ViewTitle>
            </HeaderBar>
            <div className="view-body">
              <div className="view-scroll">
                <div className="column doc">
                  <ViewHeading>Pages</ViewHeading>
                  <EmptyState
                    title={docs.length === 0 ? "Nothing here yet. Start with a page." : "No page open."}
                    action={{
                      label: docs.length === 0 ? "Create your first page" : "New page",
                      icon: "plus",
                      onClick: () => createPage(null),
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
        </main>
      </div>
    </div>
  );
}

/* ============================= login ============================= */

function LoginScreen({
  onDone,
  theme,
  onToggleTheme,
}: {
  onDone: () => Promise<void>;
  theme: "light" | "dark";
  onToggleTheme: () => void;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // Each error sits under the field it is about (W11).
  const [errs, setErrs] = useState<{ email?: string; password?: string }>({});
  const server = chosenServer();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // The form is noValidate so errors show under their own field, which also
    // switches off the browser's checks. They are made here instead.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrs({ email: "Enter a valid email address." });
      return;
    }
    if (!password) {
      setErrs({ password: "Enter your password." });
      return;
    }
    if (mode === "register" && password.length < 8) {
      setErrs({ password: "Use at least 8 characters." });
      return;
    }
    setBusy(true);
    setErrs({});
    try {
      if (mode === "register") await api.register(email.trim(), password);
      else await api.login(email.trim(), password);
      await onDone();
    } catch {
      setErrs(
        mode === "register"
          ? { email: "Couldn’t create the account. This email may already be in use." }
          : { password: "That email and password don’t match." },
      );
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <IconButton
        className="auth-theme"
        icon={theme === "light" ? "moon" : "sun"}
        label={theme === "light" ? "Switch to dark" : "Switch to light"}
        onClick={onToggleTheme}
      />
      <form className="auth-card" onSubmit={submit} noValidate>
        <div className="auth-head">
          <div className="auth-brand">selfnote</div>
          <div className="auth-sub">{mode === "login" ? "Welcome back" : "Create your account"}</div>
        </div>
        <Field label="Email" htmlFor="auth-email" error={errs.email}>
          <Input
            id="auth-email"
            type="email"
            placeholder="you@example.com"
            autoFocus
            value={email}
            autoComplete="email"
            aria-invalid={!!errs.email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <Field label="Password" htmlFor="auth-password" error={errs.password}>
          <Input
            id="auth-password"
            type="password"
            placeholder={mode === "register" ? "At least 8 characters" : undefined}
            value={password}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            aria-invalid={!!errs.password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <Button variant="primary" size="lg" type="submit" className="auth-submit" disabled={busy}>
          {busy
            ? mode === "login"
              ? "Logging in…"
              : "Creating account…"
            : mode === "login"
              ? "Log in"
              : "Create account"}
        </Button>
        <div className="auth-switch">
          {mode === "login" ? "No account?" : "Already have an account?"}{" "}
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setErrs({});
              setMode(mode === "login" ? "register" : "login");
            }}
          >
            {mode === "login" ? "Sign up" : "Log in"}
          </button>
        </div>
        {server && (
          // Desktop picked a server at onboarding; without this there is no way
          // to point the app somewhere else short of clearing its storage.
          <div className="auth-server">
            <span>{server.replace(/^https?:\/\//, "")}</span>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                forgetServer();
                window.location.reload();
              }}
            >
              Change server
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

/* ============================= tab strip ============================= */

/**
 * Browser-style tabs above the sheet, one per open page, on the desk: pills,
 * the one being shown raised off the desk. While a view (Tasks, Graph, ...)
 * is showing no tab is lit, since the view is where you are (F5).
 * Middle-click closes, like a browser.
 */
function TabStrip({
  tabs,
  docs,
  activeId,
  onSelect,
  onClose,
  onNew,
  sidebarToggle,
}: {
  tabs: string[];
  docs: Document[];
  /** null when a view fills the pane: no tab lit. */
  activeId: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
  /**
   * Set while the sidebar is not docked (hidden, or a closed drawer on a
   * narrow window). This button is then the way back to the page tree.
   */
  sidebarToggle?: () => void;
}) {
  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);
  const open = tabs.filter((id) => byId.has(id));

  return (
    <div className="tabstrip">
      {sidebarToggle && (
        <IconButton
          icon="panel-left"
          label="Show sidebar"
          title={`Show sidebar (${MOD}\\)`}
          onClick={sidebarToggle}
        />
      )}
      <div className="tabstrip-scroll" role="tablist" aria-label="Open pages">
        {open.map((id) => {
          const active = id === activeId;
          const d = byId.get(id);
          return (
            <div
              key={id}
              role="tab"
              tabIndex={0}
              aria-selected={active}
              className={active ? "tab active" : "tab"}
              title={d?.title || "Untitled"}
              onClick={() => onSelect(id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.target === e.currentTarget) onSelect(id);
              }}
              onAuxClick={(e) => {
                if (e.button === 1) onClose(id);
              }}
            >
              <span className="tab-icon">{d?.icon || <Icon name="file-text" size={14} />}</span>
              <span className="tab-title">{d?.title || "Untitled"}</span>
              <button
                className="tab-close"
                aria-label="Close tab"
                // The browser keeps Ctrl/Cmd+W, so the alias is worth surfacing
                // somewhere: it is not a shortcut anyone would guess.
                title={isDesktop() ? "Close tab (Ctrl+W)" : "Close tab (Alt+W)"}
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(id);
                }}
              >
                <Icon name="x" size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <IconButton icon="plus" label="New page" className="tab-new" onClick={onNew} />
    </div>
  );
}

/* ======================= files: preview + shelves ======================= */

type PreviewKind = "image" | "video" | "audio" | "pdf" | "other";

/** What an asset can be shown as, from its mime type and/or filename. */
function previewKind(mime: string | null, name: string): PreviewKind {
  if (mime) {
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("video/")) return "video";
    if (mime.startsWith("audio/")) return "audio";
    if (mime === "application/pdf") return "pdf";
  }
  if (/\.pdf$/i.test(name)) return "pdf";
  return "other";
}

/** Kind of an editor attachment block, refined by filename for `file` blocks. */
function attachmentPreviewKind(a: ExtractedAttachment): PreviewKind {
  if (a.kind === "image" || a.kind === "video" || a.kind === "audio") return a.kind;
  return /\.pdf($|\?)/i.test(a.url) || /\.pdf$/i.test(a.name) ? "pdf" : "other";
}

const ATTACH_ICON: Record<PreviewKind, Parameters<typeof Icon>[0]["name"]> = {
  image: "image",
  video: "film",
  audio: "music",
  pdf: "file-text",
  other: "paperclip",
};

function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Inline viewer for images, video, audio, and PDFs; a link for the rest. */
function FilePreviewModal({
  url,
  name,
  kind,
  onClose,
}: {
  url: string;
  name: string;
  kind: PreviewKind;
  onClose: () => void;
}) {
  useEscape(onClose);
  return (
    <div className="preview-overlay" onClick={onClose}>
      <div className="preview-card" onClick={(e) => e.stopPropagation()}>
        <div className="preview-head">
          <span className="preview-name" title={name}>
            <Icon name={ATTACH_ICON[kind]} size={16} /> {name}
          </span>
          <div className="preview-head-actions">
            <a className="preview-open" href={url} target="_blank" rel="noreferrer">
              Open
            </a>
            <button className="icon-btn" aria-label="Close preview" onClick={onClose}>
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>
        <div className="preview-body">
          {kind === "image" ? (
            <img src={url} alt={name} />
          ) : kind === "video" ? (
            <video src={url} controls />
          ) : kind === "audio" ? (
            <audio src={url} controls />
          ) : kind === "pdf" ? (
            <iframe src={url} title={name} />
          ) : (
            <div className="preview-none">
              No inline preview for this file type.{" "}
              <a href={url} target="_blank" rel="noreferrer">
                Open it in a new tab
              </a>
              .
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** The workspace's uploaded files (Library > Assets). Click to preview. */
function AssetsView({
  workspaceId,
  onOpenPage,
}: {
  workspaceId: string;
  onOpenPage: (id: string) => void;
}) {
  const [assets, setAssets] = useState<FileAsset[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<FileAsset | null>(null);
  // Two-step delete: first click arms the row, the second deletes for good.
  const [armed, setArmed] = useState<string | null>(null);

  const load = useCallback(() => {
    let alive = true;
    setErr(null);
    api
      .listFiles(workspaceId)
      .then((a) => alive && setAssets(a))
      .catch(() => alive && setErr("Couldn’t load the workspace files."));
    return () => {
      alive = false;
    };
  }, [workspaceId]);
  useEffect(load, [load]);

  const removeAsset = async (id: string) => {
    setArmed(null);
    try {
      await api.deleteFile(id);
      setAssets((cur) => (cur ? cur.filter((a) => a.id !== id) : cur));
    } catch (e) {
      toast(errorMessage(e, "Couldn’t delete that file."));
    }
  };

  const nameOf = (a: FileAsset) => a.name || `${a.mime.split("/")[1] ?? "file"}-${a.id.slice(0, 8)}`;

  return (
    <div className="view">
      <HeaderBar>
        <ViewTitle>Assets</ViewTitle>
      </HeaderBar>
      <div className="view-body">
        <div className="view-scroll">
          <div className="column">
            <ViewHeading
              meta={assets ? `${assets.length} file${assets.length === 1 ? "" : "s"}` : undefined}
            >
              Assets
            </ViewHeading>
            {err && !assets ? (
              <ErrorState message={err} onRetry={load} />
            ) : !assets ? (
              <SkeletonRows />
            ) : assets.length === 0 ? (
              <EmptyState title="No files yet. Drop an image or a file into a page and it shows up here." />
            ) : (
              assets.map((a) => {
                const kind = previewKind(a.mime, nameOf(a));
                return (
                  <ListRow
                    key={a.id}
                    icon={<Icon name={ATTACH_ICON[kind]} size={16} />}
                    title={<span title={nameOf(a)}>{nameOf(a)}</span>}
                    meta={`${humanSize(a.size)} · ${new Date(a.created_at).toLocaleDateString()}`}
                    onClick={() => setPreview(a)}
                    actions={
                      <>
                        {a.doc_id && (
                          <Button
                            variant="ghost"
                            icon="file-text"
                            title="Open the page this file lives in"
                            onClick={() => onOpenPage(a.doc_id!)}
                          >
                            Page
                          </Button>
                        )}
                        <Button
                          variant="danger"
                          icon="trash-2"
                          className={armed === a.id ? "armed" : undefined}
                          title="Delete this file permanently"
                          onClick={() => {
                            if (armed === a.id) void removeAsset(a.id);
                            else setArmed(a.id);
                          }}
                        >
                          {armed === a.id ? "Really delete?" : "Delete"}
                        </Button>
                      </>
                    }
                  />
                );
              })
            )}
          </div>
        </div>
      </div>
      {preview && (
        <FilePreviewModal
          url={api.fileUrl(preview.id)}
          name={nameOf(preview)}
          kind={previewKind(preview.mime, nameOf(preview))}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}

/** Archived or trashed pages (Library > Archive / Trash), with restore actions. */
function ShelfView({
  shelf,
  workspaceId,
  onChanged,
}: {
  shelf: "archive" | "trash";
  workspaceId: string;
  onChanged: () => void;
}) {
  const [docs, setDocs] = useState<Document[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Two-step "Delete forever": the first click arms the row, the second deletes.
  const [armed, setArmed] = useState<string | null>(null);

  // Whether a list is already on screen: a failed reload then keeps it and
  // says so in a toast, since the error state only replaces an empty view.
  const loaded = useRef(false);
  const load = useCallback(() => {
    setErr(null);
    api
      .listDocuments(workspaceId, shelf === "archive" ? "archived" : "trashed")
      .then((list) => {
        loaded.current = true;
        setDocs(list);
      })
      .catch(() => {
        setErr("Couldn’t load this list.");
        if (loaded.current) toast("Couldn’t refresh this list. It may be out of date.");
      });
  }, [workspaceId, shelf]);
  useEffect(load, [load]);

  const run = async (op: Promise<unknown>) => {
    await op.catch((e) => toast(errorMessage(e, "That didn’t work. Try again.")));
    load();
    onChanged();
  };

  return (
    <div className="view">
      <HeaderBar>
        <ViewTitle>{shelf === "archive" ? "Archive" : "Trash"}</ViewTitle>
      </HeaderBar>
      <div className="view-body">
        <div className="view-scroll">
          <div className="column">
            <ViewHeading meta={docs ? `${docs.length} page${docs.length === 1 ? "" : "s"}` : undefined}>
              {shelf === "archive" ? "Archive" : "Trash"}
            </ViewHeading>
            {err && !docs ? (
              <ErrorState message={err} onRetry={load} />
            ) : !docs ? (
              <SkeletonRows />
            ) : docs.length === 0 ? (
              <EmptyState
                title={
                  shelf === "archive"
                    ? "Nothing archived. Archived pages leave the tree but keep their links."
                    : "The trash is empty."
                }
              />
            ) : (
              docs.map((d) => (
                <ListRow
                  key={d.id}
                  icon={d.icon || <Icon name="file-text" size={16} />}
                  title={d.title || "Untitled"}
                  meta={new Date(d.updated_at).toLocaleDateString()}
                  actions={
                    <>
                      <Button
                        variant="ghost"
                        icon="rotate-ccw"
                        onClick={() =>
                          run(api.updateDocument(d.id, { archived: false, trashed: false }))
                        }
                      >
                        Restore
                      </Button>
                      {shelf === "archive" ? (
                        <Button
                          variant="ghost"
                          icon="trash-2"
                          onClick={() => run(api.updateDocument(d.id, { trashed: true }))}
                        >
                          Move to trash
                        </Button>
                      ) : (
                        <Button
                          variant="danger"
                          icon="trash-2"
                          className={armed === d.id ? "armed" : undefined}
                          onClick={() => {
                            if (armed === d.id) {
                              setArmed(null);
                              void run(api.deleteDocument(d.id));
                            } else {
                              setArmed(d.id);
                            }
                          }}
                        >
                          {armed === d.id ? "Really delete?" : "Delete forever"}
                        </Button>
                      )}
                    </>
                  }
                />
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================= sidebar ============================= */

type MainView = "editor" | "tasks" | "graph" | "assets" | "archive" | "trash";

const VIEW_NAMES: Record<Exclude<MainView, "editor">, string> = {
  tasks: "Tasks",
  graph: "Graph",
  assets: "Assets",
  archive: "Archive",
  trash: "Trash",
};

const LABELS_OPEN_HINT = "Labels: show label chips on pages and filter the tree";

/** The sync state in a few words, for the sidebar footer and the toolbar. */
const SYNC_SHORT: Record<ConnectionStatus, string> = {
  connecting: "Connecting",
  connected: "Synced",
  disconnected: "Reconnecting",
  offline: "Offline",
};
const SYNC_TONE: Record<ConnectionStatus, "live" | "warn" | "danger" | "idle"> = {
  connecting: "warn",
  connected: "live",
  disconnected: "danger",
  offline: "idle",
};

/**
 * The desk (docs/DESIGN.md W2), all sans, top to bottom: the wordmark with
 * Hide and New page; Search, Tasks and Graph; the Pages tree; the Labels
 * disclosure; then, pinned to the bottom, Assets, Archive, Trash and Settings
 * with the sync state.
 */
function Sidebar({
  className,
  narrow,
  onHide,
  docs,
  activeId,
  workspaceId,
  view,
  labelsShown,
  onToggleLabels,
  onOpen,
  onOpenView,
  onCreate,
  onRename,
  onArchive,
  onTrash,
  onMove,
  onOpenSearch,
  onOpenVaults,
  onOpenSettings,
  syncStatus,
}: {
  /** The open page's sync state, shown beside Settings; null with no page open. */
  syncStatus: ConnectionStatus | null;
  docs: Document[];
  activeId: string | null;
  workspaceId: string | null;
  view: MainView;
  /** Whether label chips (filter row, note meta row) are in view. */
  labelsShown: boolean;
  onToggleLabels: () => void;
  onOpen: (id: string) => void;
  onOpenView: (view: MainView) => void;
  onCreate: (parentId: string | null) => void;
  onRename: (id: string, title: string) => void;
  onArchive: (id: string) => void;
  onTrash: (id: string) => void;
  /** Reparent and/or reorder a page (sidebar drag and drop). */
  onMove: (id: string, patch: { parent_id: string | null; position: number }) => void;
  onOpenSearch: () => void;
  onOpenVaults: () => void;
  onOpenSettings: () => void;
  /** Layout state from AppRoot: "", "hidden", "drawer" or "drawer open". */
  className: string;
  /** Narrow window: the sidebar is a drawer, so its hide button reads "Close". */
  narrow: boolean;
  onHide: () => void;
}) {
  // User-resizable width: drag the right edge; persisted across reloads.
  const [width, setWidth] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem("selfnote_sidebar_width"));
      return Number.isFinite(raw) && raw >= 200 && raw <= 480 ? raw : 264;
    } catch {
      return 264;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("selfnote_sidebar_width", String(width));
    } catch {
      /* storage unavailable: keep in-memory only */
    }
  }, [width]);
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const onMove = (ev: MouseEvent) => {
      setWidth(Math.min(480, Math.max(200, startW + ev.clientX - startX)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  // Workspace labels + doc to labels assignments for the label filter.
  // Refetched when label data changes (LABELS_CHANGED_EVENT) and when the page
  // list changes (archive/trash/restore/delete), since those decide which
  // labels still tag an active page.
  const [wsLabels, setWsLabels] = useState<Label[]>([]);
  const [docLabelIds, setDocLabelIds] = useState<Map<string, string[]>>(new Map());
  const [filterLabel, setFilterLabel] = useState<string | null>(null);

  useEffect(() => {
    if (!workspaceId) return;
    let alive = true;
    const load = async () => {
      try {
        const [labels, assignments] = await Promise.all([
          api.listLabels(workspaceId),
          api.listDocumentLabels(workspaceId),
        ]);
        if (!alive) return;
        setWsLabels(labels);
        const map = new Map<string, string[]>();
        for (const a of assignments) {
          const list = map.get(a.document_id) ?? [];
          list.push(a.label_id);
          map.set(a.document_id, list);
        }
        setDocLabelIds(map);
      } catch {
        /* older server or offline: no labels UI */
      }
    };
    void load();
    window.addEventListener(LABELS_CHANGED_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(LABELS_CHANGED_EVENT, load);
    };
  }, [workspaceId, docs]);

  const activeIds = useMemo(() => new Set(docs.map((d) => d.id)), [docs]);

  // Only labels that still tag at least one active page are offered as
  // filters: archiving or trashing a label's last page makes the chip
  // disappear (the label survives, so restoring the page brings it back).
  const usedLabels = useMemo(
    () => activeUsedLabels(wsLabels, docLabelIds, activeIds),
    [wsLabels, docLabelIds, activeIds],
  );

  // If the active filter's label just vanished, drop the filter so the tree
  // doesn't stay stuck on an empty "no pages with this label" state.
  useEffect(() => {
    if (filterLabel && !usedLabels.some((l) => l.id === filterLabel)) {
      setFilterLabel(null);
    }
  }, [filterLabel, usedLabels]);

  // A search-palette "label" result asks us to show that label's pages.
  useEffect(() => {
    const onFilter = (e: Event) => {
      const labelId = (e as CustomEvent<{ labelId?: string }>).detail?.labelId;
      if (labelId) setFilterLabel(labelId);
    };
    window.addEventListener(FILTER_LABEL_EVENT, onFilter);
    return () => window.removeEventListener(FILTER_LABEL_EVENT, onFilter);
  }, []);

  // Chips are collapsed by default so a big vocabulary doesn't swallow the
  // sidebar: show the first few (keeping the active filter visible) and a
  // "+N more" toggle.
  const [labelsExpanded, setLabelsExpanded] = useState(false);
  const visibleLabels = useMemo(() => {
    if (labelsExpanded || usedLabels.length <= LABEL_FILTER_PREVIEW) return usedLabels;
    const head = usedLabels.slice(0, LABEL_FILTER_PREVIEW);
    const active = filterLabel && usedLabels.find((l) => l.id === filterLabel);
    if (active && !head.some((l) => l.id === active.id)) head[head.length - 1] = active;
    return head;
  }, [usedLabels, labelsExpanded, filterLabel]);

  const childrenOf = useMemo(() => {
    // A page whose parent isn't in the active list (the parent sits in a
    // shelf) renders at the root: never active-but-invisible.
    const map = new Map<string | null, Document[]>();
    for (const d of docs) {
      const key = d.parent_id && activeIds.has(d.parent_id) ? d.parent_id : null;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(d);
    }
    return map;
  }, [docs, activeIds]);

  /*
   * Drag state for the tree.
   *
   * `dragId` is the page being dragged and `dropHint` is where it would land.
   * Both live here rather than in Row because a drop target has to know what is
   * being dragged in order to refuse itself and its own descendants, and
   * dataTransfer cannot be read during dragover in every browser.
   */
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{ id: string | null; at: DropPlacement } | null>(null);

  /*
   * The dragged page's subtree, computed once per drag: dragover fires about
   * sixty times a second, and asking "is this row a descendant" per row per
   * frame is quadratic work that visibly stutters on a large workspace.
   */
  const dragBlocked = useMemo(
    () => (dragId ? descendantIds(docs, dragId) : null),
    [docs, dragId],
  );

  const endDrag = () => {
    setDragId(null);
    setDropHint(null);
  };

  const dropOn = (targetId: string | null, at: DropPlacement) => {
    const id = dragId;
    endDrag();
    if (!id) return;
    const patch = computeMove(docs, id, targetId, at);
    // null means the move is refused (into its own subtree) or changes nothing.
    if (patch) onMove(id, patch);
  };

  // Collapsed page ids (default: everything expanded), persisted so the tree
  // keeps its shape across reloads.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem("selfnote_tree_collapsed");
      return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set<string>();
    }
  });
  const saveCollapsed = (next: Set<string>) => {
    try {
      localStorage.setItem("selfnote_tree_collapsed", JSON.stringify([...next]));
    } catch {
      /* storage unavailable: keep in-memory only */
    }
  };
  const toggleCollapsed = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveCollapsed(next);
      return next;
    });

  // Collapse or expand the whole tree in one click, from the Pages label.
  const parentIds = useMemo(
    () => docs.filter((d) => (childrenOf.get(d.id) ?? []).length > 0).map((d) => d.id),
    [docs, childrenOf],
  );
  const allCollapsed = parentIds.length > 0 && parentIds.every((id) => collapsed.has(id));
  const toggleCollapseAll = () => {
    const next = allCollapsed ? new Set<string>() : new Set(parentIds);
    setCollapsed(next);
    saveCollapsed(next);
  };

  // F5: a tree row is "where I am" only while its page is showing.
  const selectedId = view === "editor" ? activeId : null;

  const rowProps = {
    onToggle: toggleCollapsed,
    onOpen,
    onCreate,
    onRename,
    onArchive,
    onTrash,
  };

  const renderTree = (parentId: string | null, depth: number): ReactNode =>
    (childrenOf.get(parentId) ?? []).map((d) => {
      const hasChildren = (childrenOf.get(d.id) ?? []).length > 0;
      const expanded = !collapsed.has(d.id);
      return (
        <Row
          key={d.id}
          doc={d}
          depth={depth}
          active={d.id === selectedId}
          hasChildren={hasChildren}
          expanded={expanded}
          {...rowProps}
          dragId={dragId}
          dropHint={dropHint}
          dragBlocked={dragBlocked}
          onDragStart={setDragId}
          onDragEnd={endDrag}
          onDragOverRow={(id, at) => setDropHint({ id, at })}
          onDropRow={dropOn}
        >
          {hasChildren && expanded ? renderTree(d.id, depth + 1) : null}
        </Row>
      );
    });

  // Label filter active: a flat list of the matching docs instead of the tree.
  const filteredDocs = filterLabel
    ? docs.filter((d) => (docLabelIds.get(d.id) ?? []).includes(filterLabel))
    : null;

  /** A Library row that also takes a dragged page (archive or trash it). */
  const shelfRow = (
    target: "archive" | "trash",
    label: string,
    icon: IconName,
    onDropPage: (id: string) => void,
  ) => (
    <button
      className={cls(
        "nav-row",
        view === target && "active",
        dropHint?.id === `__${target}` && "drop-target",
      )}
      aria-current={view === target ? "page" : undefined}
      onClick={() => onOpenView(target)}
      onDragOver={(e) => {
        if (!dragId) return;
        e.preventDefault();
        setDropHint({ id: `__${target}`, at: "inside" });
      }}
      onDragLeave={() => setDropHint(null)}
      onDrop={(e) => {
        e.preventDefault();
        const id = dragId;
        endDrag();
        if (id) onDropPage(id);
      }}
    >
      <Icon name={icon} size={16} />
      <span className="nav-row-text">{label}</span>
    </button>
  );

  const navRow = (target: MainView, label: string, icon: IconName) => (
    <button
      className={cls("nav-row", view === target && "active")}
      aria-current={view === target ? "page" : undefined}
      onClick={() => onOpenView(target)}
    >
      <Icon name={icon} size={16} />
      <span className="nav-row-text">{label}</span>
    </button>
  );

  // Pages per label, among active pages, for the count on each label row.
  const labelCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const [docId, ids] of docLabelIds) {
      if (!activeIds.has(docId)) continue;
      for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }, [docLabelIds, activeIds]);

  const labelRow = (l: Label) => (
    <button
      key={l.id}
      className="nav-row label-row"
      aria-pressed={filterLabel === l.id}
      title={filterLabel === l.id ? "Show every page" : `Show pages labelled ${l.name}`}
      onClick={() => setFilterLabel((cur) => (cur === l.id ? null : l.id))}
    >
      <span className={`label-swatch tint-${labelTint(l)}`} aria-hidden />
      <span className="nav-row-text">{l.name}</span>
      <span className="nav-count">{labelCounts.get(l.id) ?? 0}</span>
    </button>
  );

  const searchKey = MOD === "⌘" ? "⌘K" : "Ctrl K";

  return (
    <aside
      className={className ? `sidebar ${className}` : "sidebar"}
      style={narrow ? undefined : { width, minWidth: width }}
      aria-label="Sidebar"
    >
      <div className="sidebar-head">
        <span className="brand">selfnote</span>
        <span className="sidebar-head-actions">
          <IconButton
            icon={narrow ? "x" : "panel-left"}
            label={narrow ? "Close sidebar" : "Hide sidebar"}
            title={narrow ? "Close sidebar" : `Hide sidebar (${MOD}\\)`}
            onClick={onHide}
          />
          <IconButton icon="square-pen" label="New page" onClick={() => onCreate(null)} />
        </span>
      </div>

      <div
        className="sidebar-scroll"
        /*
         * Blank space under the sections is a drop target for "no parent" too:
         * the tree is only as tall as its rows, so its own blank strip is thin.
         */
        onDragOver={(e) => {
          if (!dragId || e.target !== e.currentTarget) return;
          e.preventDefault();
          setDropHint({ id: null, at: "inside" });
        }}
        onDrop={(e) => {
          if (!dragId || e.target !== e.currentTarget) return;
          e.preventDefault();
          dropOn(null, "inside");
        }}
      >
        <nav className="sidebar-section" aria-label="Navigation">
          <button className="search-field" onClick={onOpenSearch} title={`Search (${MOD}K)`}>
            <Icon name="search" size={15} />
            <span className="search-field-text">Search or jump to</span>
            <kbd className="kbd">{searchKey}</kbd>
          </button>
          {navRow("tasks", "Tasks", "check-square")}
          {navRow("graph", "Graph", "graph")}
          <button className="nav-row" onClick={onOpenVaults}>
            <Icon name="lock" size={16} /><span className="nav-row-text">Vaults</span>
          </button>
        </nav>

        <section className="sidebar-section" aria-label="Pages">
          <div className="section-label">
            <span className="section-label-text">
              {filterLabel
                ? `Pages labelled ${usedLabels.find((l) => l.id === filterLabel)?.name ?? ""}`
                : "Pages"}
            </span>
            {filterLabel ? (
              <IconButton icon="x" label="Clear the label filter" size={14} onClick={() => setFilterLabel(null)} />
            ) : (
              <IconButton
                icon="chevrons-down-up"
                label={allCollapsed ? "Expand all" : "Collapse all"}
                size={14}
                className="section-label-extra"
                onClick={toggleCollapseAll}
                disabled={parentIds.length === 0}
              />
            )}
            <IconButton icon="plus" label="New page" size={14} onClick={() => onCreate(null)} />
          </div>
          <div
            className="tree"
            /*
             * Empty space below the tree is the way back out to the top level: a
             * nested page otherwise has no drop target for "no parent", since
             * every row means "inside this one".
             */
            onDragOver={(e) => {
              if (!dragId || e.target !== e.currentTarget) return;
              e.preventDefault();
              setDropHint({ id: null, at: "inside" });
            }}
            onDrop={(e) => {
              if (!dragId || e.target !== e.currentTarget) return;
              e.preventDefault();
              dropOn(null, "inside");
            }}
          >
            {filteredDocs ? (
              filteredDocs.length === 0 ? (
                <div className="tree-empty">No pages with this label</div>
              ) : (
                filteredDocs.map((d) => (
                  <Row
                    key={d.id}
                    doc={d}
                    depth={0}
                    active={d.id === selectedId}
                    hasChildren={false}
                    expanded={false}
                    {...rowProps}
                  >
                    {null}
                  </Row>
                ))
              )
            ) : docs.length === 0 ? (
              <div className="tree-empty">No pages yet</div>
            ) : (
              renderTree(null, 0)
            )}
          </div>
        </section>

        <section className="sidebar-section" aria-label="Labels">
          {/* A disclosure, not a place: open or closed, never the selection style. */}
          <div className="section-label">
            <button
              className="section-label-toggle"
              aria-expanded={labelsShown}
              title={LABELS_OPEN_HINT}
              onClick={onToggleLabels}
            >
              Labels
              <Icon name={labelsShown ? "chevron-down" : "chevron-right"} size={12} />
            </button>
          </div>
          {/* An active filter keeps its row in view even while closed, so a
              filtered tree is never a mystery. */}
          {(labelsShown || filterLabel) &&
            (usedLabels.length === 0 ? (
              labelsShown && <div className="tree-empty">No labels yet.</div>
            ) : (
              <>
                {(labelsShown ? visibleLabels : usedLabels.filter((l) => l.id === filterLabel)).map(labelRow)}
                {labelsShown && usedLabels.length > LABEL_FILTER_PREVIEW && (
                  <button className="nav-row nav-row-quiet" onClick={() => setLabelsExpanded((v) => !v)}>
                    <span className="label-swatch" aria-hidden />
                    <span className="nav-row-text">
                      {labelsExpanded ? "Fewer" : `${usedLabels.length - visibleLabels.length} more`}
                    </span>
                  </button>
                )}
              </>
            ))}
        </section>
      </div>

      <nav className="sidebar-foot" aria-label="Library">
        {navRow("assets", "Assets", "paperclip")}
        {shelfRow("archive", "Archive", "archive", onArchive)}
        {shelfRow("trash", "Trash", "trash-2", onTrash)}
        <div className="sidebar-divider" role="separator" />
        <button className="nav-row" onClick={onOpenSettings}>
          <Icon name="sliders" size={16} />
          <span className="nav-row-text">Settings</span>
          {syncStatus && <SyncDot tone={SYNC_TONE[syncStatus]}>{SYNC_SHORT[syncStatus]}</SyncDot>}
        </button>
      </nav>
      <div className="sidebar-resize" onMouseDown={startResize} aria-hidden />
    </aside>
  );
}

/**
 * One page in the tree, 30 high: chevron (parents) or a spacer, the page's
 * icon, its title, and on hover two actions, add a sub-page and a "more" menu (Rename, Archive, Move to
 * trash). Right-click opens the same menu at the pointer.
 */
function Row({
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
  onArchive: (id: string) => void;
  onTrash: (id: string) => void;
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
  const draggable = !!onDragStart && !editing;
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
          if (editing) return;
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
              startRename();
            }}
          >
            {doc.title || "Untitled"}
          </span>
        )}
        {!editing && (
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
        <MenuItem
          icon="archive"
          onClick={() => {
            setMenuAt(null);
            onArchive(doc.id);
          }}
        >
          Archive
        </MenuItem>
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

/* ======================= share link analytics ======================= */

/** Human-friendly "N units ago" for an ISO timestamp; "Never" when null. */
function relativeTime(iso: string | null): string {
  if (!iso) return "Never";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "Never";
  const secs = Math.max(0, Math.round((Date.now() - then) / 1000));
  const units: [number, string][] = [
    [60, "second"],
    [60, "minute"],
    [24, "hour"],
    [7, "day"],
    [4.34524, "week"],
    [12, "month"],
    [Number.POSITIVE_INFINITY, "year"],
  ];
  let value = secs;
  let unit = "second";
  for (const [size, name] of units) {
    if (value < size) {
      unit = name;
      break;
    }
    value = value / size;
    unit = name;
  }
  const rounded = Math.floor(value);
  if (unit === "second" && rounded < 5) return "just now";
  return `${rounded} ${unit}${rounded === 1 ? "" : "s"} ago`;
}

/**
 * The Share popover's content (W6): a document's share links with view count
 * and last-viewed time, Copy per link, and Create link. Counts are fetched
 * each time the popover opens; no live polling.
 */
function ShareContent({ docId }: { docId: string }) {
  const [shares, setShares] = useState<ShareAnalytics[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(() => {
    let cancelled = false;
    setShares(null);
    setErr(null);
    api
      .listShares(docId)
      .then((r) => !cancelled && setShares(r.shares))
      .catch(() => !cancelled && setErr("Couldn’t load share links."));
    return () => {
      cancelled = true;
    };
  }, [docId]);
  useEffect(load, [load]);

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const revoke = async (id: string) => {
    setRevoking(true);
    try {
      if (id === "all") await api.revokeAllShares(docId);
      else await api.revokeShare(id);
      setShares((prev) => prev?.filter((s) => id !== "all" && s.id !== id) ?? []);
    } catch {
      setErr("Couldn’t revoke access. Reload to check the links.");
    } finally {
      setRevoking(false);
      setConfirmId(null);
    }
  };

  const urlFor = (s: { url: string }) => shareLink(s.url);

  const copy = async (s: ShareAnalytics) => {
    await navigator.clipboard?.writeText(urlFor(s)).catch(() => undefined);
    setCopiedId(s.id);
  };

  const create = async () => {
    setCreating(true);
    setErr(null);
    try {
      const s = await api.createShare(docId, "rw");
      const created: ShareAnalytics = {
        id: s.id,
        doc_id: s.doc_id,
        mode: s.mode,
        url: s.url,
        view_count: s.view_count ?? 0,
        last_viewed_at: s.last_viewed_at ?? null,
        expires_at: null,
        created_at: new Date().toISOString(),
      };
      setShares((prev) => [created, ...(prev ?? [])]);
      await navigator.clipboard?.writeText(urlFor(created)).catch(() => undefined);
      setCopiedId(created.id);
    } catch {
      setErr("Couldn’t create a share link.");
    } finally {
      setCreating(false);
    }
  };

  const confirmation = (id: string) => (
    <div role="group" aria-label="Confirm revocation">
      <p>Disable {id === "all" ? "all links to this page" : "this link"} and delete the associated view history?</p>
      <Button disabled={revoking} onClick={() => setConfirmId(null)}>Cancel</Button>
      <Button variant="danger" disabled={revoking} onClick={() => revoke(id)}>
        {revoking ? "Revoking…" : "Confirm revocation"}
      </Button>
    </div>
  );

  return (
    <div className="share-pop">
      <div className="share-pop-head">
        <span className="share-pop-title">Share links</span>
        <Button variant="primary" icon="link" onClick={create} disabled={creating || !!confirmId || !shares || !!err}>
          {creating ? "Creating…" : "Create link"}
        </Button>
      </div>
      {err ? (
        <div className="share-empty">
          {err}{" "}
          <button className="link-btn" onClick={load}>
            Retry
          </button>
        </div>
      ) : shares == null ? (
        <div className="share-empty">Loading…</div>
      ) : shares.length === 0 ? (
        <div className="share-empty">
          No links yet. Anyone with a link can open and edit this page.
        </div>
      ) : (
        <div className="share-list">
          {shares.length > 1 && (confirmId === "all" ? confirmation("all") : (
            <Button variant="danger" disabled={creating || revoking} onClick={() => setConfirmId("all")}>
              Revoke all links
            </Button>
          ))}
          {shares.map((s) => (
            <div className="share-row" key={s.id}>
              <div className="share-row-main">
                <Input
                  readOnly
                  value={urlFor(s)}
                  aria-label="Share link"
                  onFocus={(e) => e.target.select()}
                />
                <Button onClick={() => copy(s)}>{copiedId === s.id ? "Copied" : "Copy"}</Button>
                <Button variant="danger" disabled={creating || revoking} onClick={() => setConfirmId(s.id)}>
                  Revoke
                </Button>
              </div>
              {confirmId === s.id && confirmation(s.id)}
              <div className="share-stats">
                <span className="share-mode">{s.mode === "rw" ? "Can edit" : "Can view"}</span>
                <span title="Total views">
                  {s.view_count} view{s.view_count === 1 ? "" : "s"}
                </span>
                <span title="Last viewed">
                  {s.last_viewed_at ? `Last viewed ${relativeTime(s.last_viewed_at)}` : "Not opened yet"}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ============================= editor pane ============================= */

/**
 * Own a DocConnection's lifecycle from an effect, surviving StrictMode's dev
 * double-invoke: destroying the memoized connection in the first cleanup would
 * leave the re-run effect subscribed to a dead socket (status stuck on
 * "connecting", no sync). Deferring destroy by a tick lets the immediate
 * re-run cancel the teardown; a real unmount still destroys it.
 */
const pendingDestroys = new Map<DocConnection, ReturnType<typeof setTimeout>>();
function useConnectionLifecycle(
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

const STATUS_LABEL: Record<ConnectionStatus, string> = {
  connecting: "Connecting…",
  connected: "Synced",
  disconnected: "Reconnecting…",
  offline: "Offline, edits saved on this device",
};

interface EditorPaneProps {
  doc: Document;
  /** The parent chain, root first, for the breadcrumb. */
  crumbs: Document[];
  user: EditorUser;
  theme: "light" | "dark";
  labelsShown: boolean;
  childPages: Document[];
  onOpenPage: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onAutoTitle: (title: string) => void;
  /** Put the caret in the title once the editor is ready (a page just created). */
  autoFocus?: boolean;
  onFocused?: () => void;
  /** The connection's state, mirrored to the sidebar footer. */
  onStatus?: (s: ConnectionStatus | null) => void;
}

/**
 * Where the page sits, in the toolbar (W3): its ancestors in ink soft (each
 * one opens that page), a faint slash, then the page itself in ink. The title
 * is edited in the document, not here.
 */
function PageCrumbs({
  doc,
  crumbs,
  onOpenPage,
}: {
  doc: Document;
  crumbs: Document[];
  onOpenPage: (id: string) => void;
}) {
  return (
    <nav className="crumbs" aria-label="Breadcrumb">
      {crumbs.map((c) => (
        <span key={c.id} className="crumb-item">
          <button className="crumb" title={c.title || "Untitled"} onClick={() => onOpenPage(c.id)}>
            {c.title || "Untitled"}
          </button>
          <span className="crumb-sep" aria-hidden>
            /
          </span>
        </span>
      ))}
      <span className="crumb-current" aria-current="page" title={doc.title || "Untitled"}>
        {doc.title || "Untitled"}
      </span>
    </nav>
  );
}

/**
 * The page title, in the document (W5): a 46px serif heading that is also the
 * page's name. Typing renames the page (debounced, and again on blur), using
 * the same call as renaming from the tree. Enter moves the caret into the body.
 * A page still called "Untitled" shows an empty title with that placeholder.
 */
function PageTitle({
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
function Outline({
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

/** "Today", "Tomorrow", a weekday within the week, else "26 Jan". */
function dueLabel(due: Date, now: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(due) - day(now)) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days > 1 && days < 7) return due.toLocaleDateString(undefined, { weekday: "short" });
  return due.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/**
 * Due dates on the page's to-dos (W7): a chip at the right end of each line
 * that is an open inline task with a due date, an accent wash chip, or rose
 * "Overdue" once it is past due. Read from the page's tasks (GET
 * /documents/:id/tasks); drawn over the editor, never inside its DOM.
 */
function DueChips({
  docId,
  columnRef,
  onAny,
}: {
  docId: string;
  columnRef: React.RefObject<HTMLDivElement | null>;
  /** Whether any chip is showing, so the column can keep their lines clear. */
  onAny: (any: boolean) => void;
}) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [chips, setChips] = useState<Array<{ id: string; top: number; right: number; label: string; overdue: boolean }>>([]);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .listDocTasks(docId)
        .then((ts) => alive && setTasks(ts.filter((t) => t.block_id && t.due_at && t.status !== "done")))
        .catch(() => undefined);
    void load();
    // A date set in Tasks shows up when you come back to the page.
    window.addEventListener("focus", load);
    return () => {
      alive = false;
      window.removeEventListener("focus", load);
    };
  }, [docId]);

  useEffect(() => {
    const col = columnRef.current;
    if (!col || tasks.length === 0) {
      setChips([]);
      return;
    }
    let raf = 0;
    const place = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const c = col.getBoundingClientRect();
        const now = new Date();
        const next = [];
        for (const t of tasks) {
          const el = col.querySelector<HTMLElement>(
            `.bn-block-outer[data-id="${CSS.escape(t.block_id!)}"] > .bn-block > .bn-block-content[data-content-type="checkListItem"]`,
          );
          if (!el || el.getAttribute("data-checked") === "true") continue;
          const r = el.getBoundingClientRect();
          const line = parseFloat(getComputedStyle(el).lineHeight) || 31;
          const pad = parseFloat(getComputedStyle(el).paddingTop) || 0;
          const due = new Date(t.due_at!);
          // The same rule as the Tasks view: due earlier today is still "Today".
          const overdue = groupFor(t, now) === "overdue";
          next.push({
            id: t.id,
            top: r.top - c.top + pad + (line - 22) / 2,
            right: c.right - r.right,
            label: overdue ? "Overdue" : dueLabel(due, now),
            overdue,
          });
        }
        setChips(next);
      });
    };
    place();
    const mo = new MutationObserver(place);
    mo.observe(col, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["data-checked"] });
    const ro = new ResizeObserver(place);
    ro.observe(col);
    return () => {
      cancelAnimationFrame(raf);
      mo.disconnect();
      ro.disconnect();
    };
  }, [tasks, columnRef]);

  useEffect(() => onAny(chips.length > 0), [chips.length, onAny]);

  return (
    <>
      {chips.map((c) => (
        <span
          key={c.id}
          className={cls("due-chip", c.overdue && "tint-rose overdue")}
          style={{ top: c.top, right: c.right }}
        >
          {c.label}
        </span>
      ))}
    </>
  );
}

function EditorPane(props: EditorPaneProps) {
  const { doc } = props;
  const [token, setToken] = useState<string | null>(null);
  // The caller's access to this room: `ro` (viewer) hides history write actions.
  const [mode, setMode] = useState<"rw" | "ro">("rw");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setToken(null);
    setErr(null);
    api
      .roomToken(doc.id)
      .then((r) => {
        if (cancelled) return;
        setMode(r.mode);
        setToken(r.token);
      })
      .catch(() => !cancelled && setErr("You don’t have access to this page."));
    // Record the view for recently-viewed suggestions (fire-and-forget).
    void api.markViewed(doc.id).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [doc.id]);

  if (err || !token) {
    // The bar stays put while the page opens, so nothing jumps.
    return (
      <div className="view">
        <HeaderBar>
          <PageCrumbs doc={doc} crumbs={props.crumbs} onOpenPage={props.onOpenPage} />
        </HeaderBar>
        <div className="view-body">
          <div className="view-scroll">
            <div className="column doc">
              {doc.icon && <div className="page-icon-tile">{doc.icon}</div>}
              <h1 className="page-title-h">
                <span className="page-title page-title-static">{doc.title === "Untitled" ? "" : doc.title}</span>
              </h1>
              {err ? <ErrorState message={err} /> : <SkeletonRows count={6} />}
            </div>
          </div>
        </div>
      </div>
    );
  }
  return <EditorPaneInner {...props} token={token} mode={mode} />;
}

type PanelSlot = "history" | "assist" | null;

function EditorPaneInner({
  doc,
  crumbs,
  token,
  mode,
  user,
  theme,
  labelsShown,
  childPages,
  onOpenPage,
  onRename,
  onAutoTitle,
  autoFocus,
  onFocused,
  onStatus,
}: EditorPaneProps & { token: string; mode: "rw" | "ro" }) {
  const connection = useMemo(
    () => createDocConnection(doc.id, { serverUrl: SYNC_URL, token }),
    [doc.id, token],
  );
  const [status, setStatus] = useState<ConnectionStatus>(connection.status());
  const [ai, setAi] = useState<AiStatus | null>(null);
  // W6: History and Assist share one side panel slot; opening one closes the
  // other.
  const [panel, setPanel] = useState<PanelSlot>(null);
  const togglePanel = (p: Exclude<PanelSlot, null>) => setPanel((cur) => (cur === p ? null : p));
  // Once opened, Assist stays mounted (hidden when closed) to keep its thread.
  const [assistMounted, setAssistMounted] = useState(false);
  useEffect(() => {
    if (panel === "assist") setAssistMounted(true);
  }, [panel]);
  // Composer prefill for "Ask AI about selection" from the formatting toolbar.
  const [assistPrefill, setAssistPrefill] = useState("");
  const share = useAnchor();
  const more = useAnchor();
  const attach = useAnchor();
  const [editor, setEditor] = useState<AiEditor | null>(null);
  const titleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Staged AI edits: a monotonic key re-polls the banner; `reviewing` holds the
  // proposals shown in the diff drawer.
  const [proposalRefresh, setProposalRefresh] = useState(0);
  const [reviewing, setReviewing] = useState<AiProposal[] | null>(null);
  const bumpProposals = () => setProposalRefresh((n) => n + 1);
  // The page's media/file blocks, reported by the editor on change; drives the
  // paperclip menu in the header bar.
  const [attachments, setAttachments] = useState<ExtractedAttachment[]>([]);
  const [attachPreview, setAttachPreview] = useState<ExtractedAttachment | null>(null);
  // Task metadata for this document: `undefined` while loading, `null` if the
  // document is not a task, otherwise the Task.
  const [task, setTask] = useState<Task | null | undefined>(undefined);

  // Outgoing note references: the editor reports the current `selfnote:<id>`
  // set on change; we debounce (about 1s, the content persistence cadence) and
  // PUT the authoritative set to `/documents/:id/links`. Bumping
  // `backlinksRefresh` refetches the panel so "Outgoing links" stays current.
  const [backlinksRefresh, setBacklinksRefresh] = useState(0);
  const linksTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLinks = useRef<ExtractedLink[] | null>(null);
  const flushLinks = useCallback(() => {
    const links = pendingLinks.current;
    if (links === null) return;
    pendingLinks.current = null;
    api
      .putDocLinks(doc.id, links)
      .then(() => setBacklinksRefresh((n) => n + 1))
      .catch(() => undefined);
  }, [doc.id]);
  const onLinksChange = useCallback(
    (links: ExtractedLink[]) => {
      pendingLinks.current = links;
      if (linksTimer.current) clearTimeout(linksTimer.current);
      linksTimer.current = setTimeout(flushLinks, 1000);
    },
    [flushLinks],
  );
  // Flush any pending link update when leaving the document.
  useEffect(
    () => () => {
      if (linksTimer.current) {
        clearTimeout(linksTimer.current);
        flushLinks();
      }
    },
    [flushLinks],
  );

  // Note-picker data source for `/link-note` and the `[[` / `@` triggers:
  // recents (GET /documents) and title search via the link-search endpoint,
  // scoped to this workspace and excluding the doc being edited.
  const linkNoteProvider = useMemo<LinkNoteProvider>(() => {
    const toLinkDoc = (d: Document): LinkNoteDoc => ({
      id: d.id,
      title: d.title,
      icon: d.icon,
      updated_at: d.updated_at,
    });
    return {
      recents: () =>
        api
          .listDocuments(doc.workspace_id)
          .then((ds) => ds.filter((d) => d.id !== doc.id).map(toLinkDoc)),
      search: (q) =>
        api.linkSearch(doc.workspace_id, q, doc.id).then((rs) =>
          // link-search returns DocumentRef (no updated_at); recents ordering
          // is server-side, so a placeholder timestamp is fine here.
          rs.map((r) => ({ id: r.id, title: r.title, icon: r.icon, updated_at: "" })),
        ),
    };
  }, [doc.workspace_id, doc.id]);

  // `/ai-summarize` runner: POST /ai/complete with intent "summarize".
  const summarize = useCallback(
    (context: string) =>
      api
        .aiComplete({ doc_id: doc.id, intent: "summarize", context })
        .then((r) => r.text),
    [doc.id],
  );

  useConnectionLifecycle(connection, setStatus);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  useEffect(() => {
    onStatusRef.current?.(status);
  }, [status]);
  useEffect(() => () => onStatusRef.current?.(null), []);

  // The title field and the scroller the outline watches.
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const columnRef = useRef<HTMLDivElement | null>(null);
  const [refsCount, setRefsCount] = useState(0);
  const [hasDue, setHasDue] = useState(false);
  // Enter in the title: the caret goes to the start of the body.
  const enterBody = () => {
    const ed = editor as unknown as {
      document: Array<{ id: string }>;
      focus: () => void;
      setTextCursorPosition: (block: { id: string }, placement: "start" | "end") => void;
    } | null;
    if (!ed) return;
    try {
      if (ed.document[0]) ed.setTextCursorPosition(ed.document[0], "start");
      ed.focus();
    } catch {
      /* nothing to focus yet; a click still works */
    }
  };

  // A page just created takes the caret, so New page means "start typing".
  const onFocusedRef = useRef(onFocused);
  onFocusedRef.current = onFocused;
  useEffect(() => {
    if (!autoFocus || !editor) return;
    if (mode !== "rw") {
      onFocusedRef.current?.();
      return;
    }
    // Next frame: the editor view is mounted but may still be laying out. A
    // new page starts at its title, which is where its name gets written.
    const raf = requestAnimationFrame(() => {
      titleRef.current?.focus();
      onFocusedRef.current?.();
    });
    return () => cancelAnimationFrame(raf);
  }, [autoFocus, editor, mode]);

  // Escape closes the side panel (popovers and menus handle their own).
  useEscape(() => setPanel(null), panel !== null);

  // One-shot: does this server have an AI backend? (Silently false if not.)
  useEffect(() => {
    let alive = true;
    api.aiStatus().then((s) => alive && setAi(s));
    return () => {
      alive = false;
    };
  }, []);

  // Load this document's task metadata (404 = not a task).
  useEffect(() => {
    let alive = true;
    setTask(undefined);
    api
      .getTask(doc.id)
      .then((t) => alive && setTask(t))
      .catch(() => alive && setTask(null));
    return () => {
      alive = false;
    };
  }, [doc.id]);

  /*
   * Convert literal math in a page written before the feature existed. Those
   * notes hold their `$$` as ordinary paragraph text in the CRDT, and nothing
   * migrates them, so they stay literal forever.
   *
   * Only the blocks that actually hold literal math are replaced; every other
   * block is never touched. See findLiteralMathEdits for why this is not the
   * obvious Markdown round-trip, which would silently drop the page's
   * attachments, colours and highlights.
   *
   * Manual rather than automatic on open: even a targeted rewrite is an edit
   * the user did not ask for.
   */
  const renderMath = () => {
    more.close();
    if (!editor || mode !== "rw") return;
    try {
      const edits = findLiteralMathEdits(editor.document);
      const found = countEditedMath(edits);
      if (found === 0) {
        toast("No literal math found in this page.");
        return;
      }
      // Reverse document order, so each replace leaves later targets valid.
      for (const edit of edits) editor.replaceBlocks(edit.target, edit.replacement);
      toast(`Rendered ${found} formula${found === 1 ? "" : "s"}.`);
    } catch {
      toast("Couldn’t convert this page.");
    }
  };

  // W5: "Make task" lives in the page menu now, not in a strip of its own.
  const makeTask = async () => {
    more.close();
    try {
      setTask(await api.setTask(doc.id, {}));
    } catch {
      toast("Couldn’t make this page a task.");
    }
  };
  const removeTask = async () => {
    more.close();
    await api.deleteTask(doc.id).catch(() => undefined);
    setTask(null);
  };

  const userTitled = useRef(false);
  const renameFromTitle = (id: string, title: string) => {
    userTitled.current = title.trim() !== "";
    if (titleTimer.current) clearTimeout(titleTimer.current);
    onRename(id, title);
  };
  const onFirstHeadingChange = (text: string) => {
    if (doc.title !== "Untitled" || userTitled.current) return;
    if (titleTimer.current) clearTimeout(titleTimer.current);
    titleTimer.current = setTimeout(() => onAutoTitle(text), 600);
  };

  // Apply a version-history restore update to the live doc so this client
  // converges immediately; every other client receives it over the sync socket.
  const applyRestore = useCallback(
    (update: string) => {
      try {
        applyUpdateBase64(connection.doc, update);
      } catch {
        /* the server also broadcasts the update over sync; ignore local decode */
      }
    },
    [connection],
  );

  // Keyboard shortcut: Ctrl/Cmd+Shift+H toggles Version history.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "h" || e.key === "H")) {
        e.preventDefault();
        setPanel((cur) => (cur === "history" ? null : "history"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const actions = (
    <>
      <SyncDot tone={SYNC_TONE[status]}>
        <span title={STATUS_LABEL[status]}>{status === "connected" ? "Saved" : STATUS_LABEL[status]}</span>
      </SyncDot>
      {/*
        Only *other* editors get an avatar: one for the local user answered a
        question nobody asks. `user` still carries a generated name and colour
        because Yjs awareness needs them to paint remote cursors.
      */}
      <PresenceChips connection={connection} />
      {attachments.length > 0 && (
        <Button
          variant="ghost"
          icon="paperclip"
          pressed={attach.open}
          title="Files attached to this page"
          aria-label={`${attachments.length} attached files`}
          aria-haspopup="menu"
          onClick={attach.toggle}
        >
          {attachments.length}
        </Button>
      )}
      {ai?.available && (
        <NoteAiActions editor={editor as unknown as ActionEditor | null} docId={doc.id} />
      )}
      {ai?.available && (
        <IconButton
          icon="sparkles"
          label="Assist"
          pressed={panel === "assist"}
          onClick={() => togglePanel("assist")}
        />
      )}
      <IconButton
        icon="clock"
        label="Version history"
        title={`Version history (${MOD}Shift+H)`}
        pressed={panel === "history"}
        onClick={() => togglePanel("history")}
      />
      <IconButton
        icon="more-horizontal"
        label="Page menu"
        pressed={more.open}
        aria-haspopup="menu"
        onClick={more.toggle}
      />
      {/* The one filled button in the bar (F8). */}
      <Button
        variant="primary"
        size="sm"
        className="bar-share"
        aria-expanded={share.open}
        aria-haspopup="dialog"
        onClick={share.toggle}
      >
        Share
      </Button>
    </>
  );

  return (
    <div className="view">
      <HeaderBar actions={actions}>
        <PageCrumbs doc={doc} crumbs={crumbs} onOpenPage={onOpenPage} />
      </HeaderBar>

      <div className="view-body">
        <div
          ref={scrollRef}
          className="view-scroll"
          onClickCapture={(e) => {
            const a = (e.target as HTMLElement).closest("a");
            // Note references use the `selfnote:<id>` scheme: intercept them
            // so they route in-app instead of the browser opening the URL.
            const m = a?.getAttribute("href")?.match(/^selfnote:([\w-]+)$/);
            if (m) {
              e.preventDefault();
              e.stopPropagation();
              onOpenPage(m[1]);
            }
          }}
        >
          <div ref={columnRef} className={cls("column doc", hasDue && "has-due")}>
            <DueChips docId={doc.id} columnRef={columnRef} onAny={setHasDue} />
            <AiProposalBanner
              docId={doc.id}
              refreshKey={proposalRefresh}
              onReview={(proposals) => setReviewing(proposals)}
            />
            {doc.icon && <div className="page-icon-tile">{doc.icon}</div>}
            <PageTitle
              doc={doc}
              canRename={mode === "rw"}
              onRename={renameFromTitle}
              onEnter={enterBody}
              inputRef={titleRef}
            />
            {/* W5: labels, then what the client already knows about the page. */}
            <div className="page-meta">
              <LabelBar
                docId={doc.id}
                workspaceId={doc.workspace_id}
                shown={labelsShown}
                aiAvailable={!!ai?.available}
                editor={editor as unknown as Parameters<typeof LabelBar>[0]["editor"]}
              />
              {/* No "Edited" time: updated_at moves on rename and move, not on writing. */}
              {refsCount > 0 && (
                <span className="page-meta-text">
                  {refsCount} linked page{refsCount === 1 ? "" : "s"}
                </span>
              )}
            </div>
            {task && (
              <div className="page-task">
                <TaskControls docId={doc.id} task={task} onChange={setTask} />
              </div>
            )}
            <CollaborativeEditor
              connection={connection}
              user={user}
              theme={theme}
              onFirstHeadingChange={onFirstHeadingChange}
              onEditorReady={(e) => setEditor(e as unknown as AiEditor)}
              linkNoteProvider={linkNoteProvider}
              onNavigateToDoc={onOpenPage}
              onLinksChange={onLinksChange}
              onAttachmentsChange={setAttachments}
              aiFeatures={ai?.features}
              summarize={ai?.available ? summarize : undefined}
              onError={toast}
              uploadFile={(f) => api.uploadFile(doc.workspace_id, f, doc.id)}
              onAskAi={
                ai?.available
                  ? (selection) => {
                      setAssistPrefill(
                        selection.trim()
                          ? `About this passage:\n> ${selection.trim().replace(/\n/g, "\n> ")}\n\n`
                          : "",
                      );
                      setPanel("assist");
                    }
                  : undefined
              }
            />
            {childPages.length > 0 && (
              <section className="doc-section">
                <div className="doc-section-title">Sub-pages</div>
                {childPages.map((c) => (
                  <button key={c.id} className="doc-page-link" onClick={() => onOpenPage(c.id)}>
                    <span className="doc-page-icon">
                      {c.icon || <Icon name="file-text" size={16} />}
                    </span>
                    {c.title || "Untitled"}
                  </button>
                ))}
              </section>
            )}
            <BacklinksPanel
              docId={doc.id}
              pageTitle={doc.title}
              refreshKey={backlinksRefresh}
              onOpen={onOpenPage}
              onCount={setRefsCount}
            />
          </div>
        </div>
        {panel === null && <Outline scrollRef={scrollRef} refsCount={refsCount} />}
        {assistMounted && ai && (
          <AssistPanel
            hidden={panel !== "assist"}
            editor={editor}
            status={ai}
            docId={doc.id}
            workspaceId={doc.workspace_id}
            prefill={assistPrefill}
            onClose={() => setPanel(null)}
            onStaged={(proposal) => {
              bumpProposals();
              setReviewing([proposal]);
            }}
          />
        )}
        {panel === "history" && (
          <HistoryPanel
            docId={doc.id}
            theme={theme}
            canWrite={mode === "rw"}
            onClose={() => setPanel(null)}
            onRestored={applyRestore}
          />
        )}
      </div>

      {share.open && (
        <Popover anchor={share.anchor} onClose={share.close} align="end" label="Share" width={400}>
          <ShareContent key={doc.id} docId={doc.id} />
        </Popover>
      )}

      {more.open && (
        <Menu anchor={more.anchor} onClose={more.close} align="end" label="Page menu">
          {mode === "rw" && task === null && (
            <MenuItem icon="check-square" onClick={() => void makeTask()}>
              Make this a task
            </MenuItem>
          )}
          {mode === "rw" && (
            <MenuItem icon="edit-3" onClick={renderMath}>
              Render math
            </MenuItem>
          )}
          {task && (
            <MenuItem icon="x" danger onClick={() => void removeTask()}>
              Remove task
            </MenuItem>
          )}
          {mode !== "rw" && !task && <div className="menu-label">Nothing to change here.</div>}
        </Menu>
      )}

      {attach.open && (
        <Menu anchor={attach.anchor} onClose={attach.close} align="end" label="Attached files">
          {attachments.map((a, i) => (
            <MenuItem
              key={`${a.url}-${i}`}
              icon={ATTACH_ICON[attachmentPreviewKind(a)]}
              onClick={() => {
                attach.close();
                setAttachPreview(a);
              }}
            >
              {a.name}
            </MenuItem>
          ))}
        </Menu>
      )}

      {reviewing && (
        <AiDiffPreview
          proposals={reviewing}
          onClose={() => setReviewing(null)}
          onResolved={bumpProposals}
        />
      )}

      {attachPreview && (
        <FilePreviewModal
          url={attachPreview.url}
          name={attachPreview.name}
          kind={attachmentPreviewKind(attachPreview)}
          onClose={() => setAttachPreview(null)}
        />
      )}
    </div>
  );
}

/* ============================= public shared view ============================= */

function SharedView({ shareId }: { shareId: string }) {
  const user = useMemo(randomUser, []);
  const { theme, toggle } = useTheme();
  const [share, setShare] = useState<ResolvedShare | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .resolveShare(shareId)
      .then(setShare)
      .catch(() => setFailed(true));
  }, [shareId]);

  if (failed) return <div className="center-msg">This link is invalid or has expired.</div>;
  if (!share) return <div className="center-msg">Opening shared page…</div>;
  return <SharedEditor share={share} user={user} theme={theme} onToggleTheme={toggle} />;
}

function SharedEditor({
  share,
  user,
  theme,
  onToggleTheme,
}: {
  share: ResolvedShare;
  user: EditorUser;
  theme: "light" | "dark";
  onToggleTheme: () => void;
}) {
  const connection = useMemo(
    () => createDocConnection(share.doc_id, { serverUrl: SYNC_URL, token: share.token }),
    [share.doc_id, share.token],
  );
  useConnectionLifecycle(connection);
  const editable = share.mode === "rw";

  return (
    <div className="shared-view">
      <HeaderBar
        actions={
          <IconButton
            icon={theme === "light" ? "moon" : "sun"}
            label={theme === "light" ? "Switch to dark" : "Switch to light"}
            onClick={onToggleTheme}
          />
        }
      >
        <span className="brand">selfnote</span>
        <span className="bar-count">Shared page · {editable ? "can edit" : "read only"}</span>
      </HeaderBar>
      <div className="view-scroll">
        <div className="column doc">
          <CollaborativeEditor
            connection={connection}
            user={user}
            theme={theme}
            editable={editable}
          />
        </div>
      </div>
    </div>
  );
}
