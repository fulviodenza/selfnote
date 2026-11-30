import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  activeUsedLabels,
  applyUpdateBase64,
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
import { BulkLabelButton, LabelBar, LABELS_CHANGED_EVENT } from "./LabelBar";
import { SearchModal, FILTER_LABEL_EVENT } from "./SearchModal";
import type { Label } from "./api";

/** Label-filter chips shown in the sidebar before expanding. */
const LABEL_FILTER_PREVIEW = 8;
import { AiProposalBanner, AiDiffPreview } from "./AiProposals";
import { BacklinksPanel } from "./BacklinksPanel";
import { GraphView } from "./GraphView";
import { importObsidianVault, type ImportProgress } from "./obsidian";
import { ConnectionsModal } from "./Connections";
import { TaskView } from "./TaskView";
import { countEditedMath, findLiteralMathEdits } from "@selfnote/editor";
import { MakeTaskButton, TaskControls } from "./TaskControls";
import { PresenceChips } from "./Presence";
import { Icon } from "./Icon";
import type { Task } from "./api";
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
} from "./server";
import { closeDesktopWindow, isDesktop } from "./desktop";
import { MOD, ToastHost, errorMessage, toast, useEscape, useMediaQuery } from "./ui";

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
  const toggle = () => {
    const next = theme === "light" ? "dark" : "light";
    setChosen(next);
    try {
      localStorage.setItem(THEME_CHOICE_KEY, next);
    } catch {
      /* storage unavailable: keep in-memory only */
    }
  };
  return { theme, toggle };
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

  const connect = async () => {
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
      <div className="auth-card">
        <div className="auth-brand">selfnote</div>
        <div className="auth-sub">Connect to your Selfnote server to get started.</div>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="selfnote.example.com"
          onKeyDown={(e) => e.key === "Enter" && connect()}
          autoFocus
        />
        {error && <div className="auth-err">{error}</div>}
        <button className="btn btn-primary btn-lg auth-submit" disabled={busy} onClick={connect}>
          {busy ? "Connecting…" : "Connect"}
        </button>
        <div className="auth-switch">We add /api and /ws automatically, and default to https.</div>
      </div>
    </div>
  );
}

/* ============================= authenticated app ============================= */

function AppRoot() {
  const user = useMemo(randomUser, []);
  const { theme, toggle: toggleTheme } = useTheme();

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
  // Import-vault modal (hosts the picker trigger + the AI bulk-label action).
  const [showImport, setShowImport] = useState(false);
  // Labels are hidden until asked for: the chips are the one thing in the UI
  // that is not ink on paper, and most pages do not need them in view. The
  // choice is per device, like the theme.
  const [labelsShown, setLabelsShown] = useState<boolean>(
    () => localStorage.getItem("selfnote_labels_shown") === "1",
  );
  useEffect(() => {
    localStorage.setItem("selfnote_labels_shown", labelsShown ? "1" : "0");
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
        theme={theme}
        labelsShown={labelsShown}
        onToggleLabels={() => setLabelsShown((v) => !v)}
        onToggleTheme={toggleTheme}
        onOpen={openDoc}
        onOpenView={openView}
        onCreate={createPage}
        onRename={rename}
        onArchive={archive}
        onTrash={trash}
        onMove={(id, patch) => void movePage(id, patch)}
        onLogout={logout}
        onOpenImport={() => {
          // The import progress overlay sits under the drawer; get it out of the way.
          setDrawerOpen(false);
          setShowImport(true);
        }}
        onOpenSearch={() => setShowSearch(true)}
      />
      {showImport && workspaceId && (
        <ImportVaultModal
          workspaceId={workspaceId}
          labelsShown={labelsShown}
          onPickVault={() => {
            setShowImport(false);
            fileInputRef.current?.click();
          }}
          onClose={() => setShowImport(false)}
        />
      )}
      {showSearch && workspaceId && (
        <SearchModal
          workspaceId={workspaceId}
          onOpenPage={openDoc}
          onClose={() => setShowSearch(false)}
        />
      )}
      <main className="main">
        <TabStrip
          tabs={tabs}
          docs={docs}
          activeId={view === "editor" ? activeId : null}
          onSelect={openDoc}
          onClose={closeTab}
          onNew={() => createPage(null)}
          sidebarToggle={!sidebarShown || narrow ? toggleSidebar : undefined}
        />
        {view === "graph" && workspaceId ? (
          <GraphView
            workspaceId={workspaceId}
            activeId={activeId}
            onOpen={openDoc}
            onClose={() => setView("editor")}
          />
        ) : view === "tasks" && workspaceId ? (
          <TaskView workspaceId={workspaceId} onOpen={openDoc} />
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
            user={user}
            theme={theme}
            labelsShown={labelsShown}
            childPages={childPages}
            onOpenPage={openDoc}
            onAutoTitle={handleAutoTitle}
            autoFocus={focusDocId === activeId}
            onFocused={() => setFocusDocId(null)}
          />
        ) : (
          <div className="empty">
            <p>No page open.</p>
            <button onClick={() => createPage(null)}>
              {docs.length === 0 ? "Create your first page" : "New page"}
            </button>
          </div>
        )}
      </main>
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
  const [err, setErr] = useState<string | null>(null);
  const server = chosenServer();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (mode === "register") await api.register(email.trim(), password);
      else await api.login(email.trim(), password);
      await onDone();
    } catch {
      setErr(
        mode === "register"
          ? "Couldn’t create the account (email may be taken, or password under 8 chars)."
          : "Invalid email or password.",
      );
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <button className="auth-theme icon-btn" onClick={onToggleTheme} aria-label="Toggle theme">
        <Icon name={theme === "light" ? "moon" : "sun"} size={18} />
      </button>
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand">selfnote</div>
        <div className="auth-sub">{mode === "login" ? "Welcome back" : "Create your account"}</div>
        <input
          type="email"
          placeholder="you@example.com"
          aria-label="Email"
          autoFocus
          value={email}
          autoComplete="email"
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <input
          type="password"
          placeholder="Password (min 8 characters)"
          aria-label="Password"
          value={password}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {err && <div className="auth-err">{err}</div>}
        <button className="btn btn-primary btn-lg auth-submit" type="submit" disabled={busy}>
          {busy
            ? mode === "login"
              ? "Logging in…"
              : "Creating account…"
            : mode === "login"
              ? "Log in"
              : "Create account"}
        </button>
        <div className="auth-switch">
          {mode === "login" ? "No account?" : "Already have an account?"}{" "}
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setErr(null);
              setMode(mode === "login" ? "register" : "login");
            }}
          >
            {mode === "login" ? "Sign up" : "Log in"}
          </button>
        </div>
        {server && (
          // Desktop picked a server at onboarding; without this there is no way
          // to point the app somewhere else short of clearing its storage.
          <div className="auth-switch auth-server">
            {server.replace(/^https?:\/\//, "")}{" "}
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
 * Browser-style tabs over the main pane: one tab per open page. The active tab
 * "connects" to the editor surface below (same background, open bottom edge).
 * Middle-click closes, like a browser. Hidden while nothing is open.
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
  /** null when a non-editor view (tasks/graph) fills the pane — no tab lit. */
  activeId: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
  /**
   * Set while the sidebar is not docked (hidden, or a closed drawer on a
   * narrow window). The strip then always renders, even with no tabs, because
   * this button is the way back to the page tree.
   */
  sidebarToggle?: () => void;
}) {
  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);
  const open = tabs.filter((id) => byId.has(id));
  if (open.length === 0 && !sidebarToggle) return null;

  return (
    <div className="tabstrip">
      {sidebarToggle && (
        <button
          className="tab-new tab-sidebar"
          title={`Show sidebar (${MOD}\\)`}
          aria-label="Show sidebar"
          onClick={sidebarToggle}
        >
          <Icon name="panel-left" size={16} />
        </button>
      )}
      <div className="tabstrip-scroll" role="tablist">
        {open.map((id) => {
          const active = id === activeId;
          return (
            <div
              key={id}
              role="tab"
              aria-selected={active}
              className={active ? "tab active" : "tab"}
              title={byId.get(id)?.title || "Untitled"}
              onClick={() => onSelect(id)}
              onAuxClick={(e) => {
                if (e.button === 1) onClose(id);
              }}
            >
              <span className="tab-title">{byId.get(id)?.title || "Untitled"}</span>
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
                <Icon name="x" size={13} />
              </button>
            </div>
          );
        })}
      </div>
      <button className="tab-new" title="New page" onClick={onNew}>
        <Icon name="plus" size={15} />
      </button>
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

/** The workspace's uploaded files (System → Assets). Click to preview. */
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

  useEffect(() => {
    let alive = true;
    api
      .listFiles(workspaceId)
      .then((a) => alive && setAssets(a))
      .catch(() => alive && setErr("Couldn’t load the workspace files."));
    return () => {
      alive = false;
    };
  }, [workspaceId]);

  const removeAsset = async (id: string) => {
    setArmed(null);
    try {
      await api.deleteFile(id);
      setAssets((cur) => (cur ? cur.filter((a) => a.id !== id) : cur));
    } catch {
      setErr("Couldn’t delete that file.");
    }
  };

  const nameOf = (a: FileAsset) => a.name || `${a.mime.split("/")[1] ?? "file"}-${a.id.slice(0, 8)}`;

  return (
    <div className="shelf">
      <div className="shelf-head">
        <h1 className="shelf-title">Assets</h1>
        <span className="shelf-sub">
          {assets ? `${assets.length} file${assets.length === 1 ? "" : "s"}` : "Loading…"}
        </span>
      </div>
      <div className="shelf-body">
        {err && <div className="shelf-empty">{err}</div>}
        {assets && assets.length === 0 && (
          <div className="shelf-empty">
            No files yet. Drop an image or file into a page and it shows up here.
          </div>
        )}
        {assets?.map((a) => {
          const kind = previewKind(a.mime, nameOf(a));
          return (
            <div key={a.id} className="asset-row" onClick={() => setPreview(a)}>
              <span className="asset-icon">
                <Icon name={ATTACH_ICON[kind]} size={17} />
              </span>
              <span className="asset-name" title={nameOf(a)}>
                {nameOf(a)}
              </span>
              <span className="asset-meta">{humanSize(a.size)}</span>
              <span className="asset-meta">{new Date(a.created_at).toLocaleDateString()}</span>
              {a.doc_id && (
                <button
                  className="asset-open-page"
                  title="Open the page this file lives in"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenPage(a.doc_id!);
                  }}
                >
                  <Icon name="file-text" size={14} /> Page
                </button>
              )}
              <button
                className={armed === a.id ? "asset-open-page danger armed" : "asset-open-page danger"}
                title="Delete this file permanently"
                onClick={(e) => {
                  e.stopPropagation();
                  if (armed === a.id) void removeAsset(a.id);
                  else setArmed(a.id);
                }}
              >
                <Icon name="trash-2" size={14} /> {armed === a.id ? "Really delete?" : "Delete"}
              </button>
            </div>
          );
        })}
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

/** Archived or trashed pages (System → Archive / Trash), with restore actions. */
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

  const load = useCallback(() => {
    api
      .listDocuments(workspaceId, shelf === "archive" ? "archived" : "trashed")
      .then(setDocs)
      .catch(() => setErr("Couldn’t load this list."));
  }, [workspaceId, shelf]);
  useEffect(load, [load]);

  const run = async (op: Promise<unknown>) => {
    await op.catch(() => setErr("That didn’t work — try again."));
    load();
    onChanged();
  };

  return (
    <div className="shelf">
      <div className="shelf-head">
        <h1 className="shelf-title">{shelf === "archive" ? "Archive" : "Trash"}</h1>
        <span className="shelf-sub">
          {docs
            ? `${docs.length} page${docs.length === 1 ? "" : "s"}`
            : "Loading…"}
        </span>
      </div>
      <div className="shelf-body">
        {err && <div className="shelf-empty">{err}</div>}
        {docs && docs.length === 0 && (
          <div className="shelf-empty">
            {shelf === "archive" ? "Nothing archived." : "The trash is empty."}
          </div>
        )}
        {docs?.map((d) => (
          <div key={d.id} className="asset-row static">
            <span className="asset-icon">
              <Icon name="file-text" size={17} />
            </span>
            <span className="asset-name" title={d.title || "Untitled"}>
              {d.title || "Untitled"}
            </span>
            <span className="asset-meta">{new Date(d.updated_at).toLocaleDateString()}</span>
            <button
              className="asset-open-page"
              onClick={() =>
                run(api.updateDocument(d.id, { archived: false, trashed: false }))
              }
            >
              <Icon name="rotate-ccw" size={14} /> Restore
            </button>
            {shelf === "archive" ? (
              <button
                className="asset-open-page"
                title="Move to trash"
                onClick={() => run(api.updateDocument(d.id, { trashed: true }))}
              >
                <Icon name="trash-2" size={14} /> Trash
              </button>
            ) : (
              <button
                className={armed === d.id ? "asset-open-page danger armed" : "asset-open-page danger"}
                onClick={() => {
                  if (armed === d.id) {
                    setArmed(null);
                    void run(api.deleteDocument(d.id));
                  } else {
                    setArmed(d.id);
                  }
                }}
              >
                <Icon name="trash-2" size={14} />{" "}
                {armed === d.id ? "Really delete?" : "Delete forever"}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ======================= import vault modal ======================= */

/**
 * Import settings, opened from Settings → "Import Obsidian vault". Hosts the
 * vault picker plus the AI bulk-label pass (the natural follow-up to a big
 * import), which used to sit loose in the sidebar footer.
 */
function ImportVaultModal({
  workspaceId,
  labelsShown,
  onPickVault,
  onClose,
}: {
  workspaceId: string;
  /** The bulk-label step only makes sense while labels are in view. */
  labelsShown: boolean;
  onPickVault: () => void;
  onClose: () => void;
}) {
  useEscape(onClose);
  return (
    <div className="conn-overlay" onClick={onClose}>
      <div className="conn-card import-card-modal" onClick={(e) => e.stopPropagation()}>
        <div className="conn-head">
          <h2 className="conn-title">Import a vault</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="x" size={17} />
          </button>
        </div>
        <p className="conn-intro">
          Pick your Obsidian vault folder and every Markdown note becomes a Selfnote
          page. Folder structure is kept as nested pages; images move into Assets.
        </p>
        <button className="btn btn-primary btn-lg auth-submit" onClick={onPickVault}>
          Choose vault folder…
        </button>
        {labelsShown && (
          <div className="import-modal-section">
            <div className="import-modal-label">After importing</div>
            <p className="conn-intro">
              Let the AI read your notes and tag every unlabeled page, so the label
              filters are useful from day one.
            </p>
            <BulkLabelButton workspaceId={workspaceId} />
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================= sidebar ============================= */

type MainView = "editor" | "tasks" | "graph" | "assets" | "archive" | "trash";

function Sidebar({
  className,
  narrow,
  onHide,
  docs,
  activeId,
  workspaceId,
  view,
  theme,
  labelsShown,
  onToggleLabels,
  onToggleTheme,
  onOpen,
  onOpenView,
  onCreate,
  onRename,
  onArchive,
  onTrash,
  onMove,
  onLogout,
  onOpenImport,
  onOpenSearch,
}: {
  docs: Document[];
  activeId: string | null;
  workspaceId: string | null;
  view: MainView;
  theme: "light" | "dark";
  /** Whether label chips (filter row, note bar) are in view; see onToggleLabels. */
  labelsShown: boolean;
  onToggleLabels: () => void;
  onToggleTheme: () => void;
  onOpen: (id: string) => void;
  onOpenView: (view: MainView) => void;
  onCreate: (parentId: string | null) => void;
  onRename: (id: string, title: string) => void;
  onArchive: (id: string) => void;
  onTrash: (id: string) => void;
  /** Reparent and/or reorder a page (sidebar drag and drop). */
  onMove: (id: string, patch: { parent_id: string | null; position: number }) => void;
  onLogout: () => void;
  onOpenImport: () => void;
  onOpenSearch: () => void;
  /** Layout state from AppRoot: "", "hidden", "drawer" or "drawer open". */
  className: string;
  /** Narrow window: the sidebar is a drawer, so its hide button reads "Close". */
  narrow: boolean;
  onHide: () => void;
}) {
  const [showConnections, setShowConnections] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  useEscape(() => setShowSettings(false), showSettings);
  // A hidden sidebar must not keep an invisible popover (and its Escape) open.
  useEffect(() => {
    if (className === "hidden" || className === "drawer") setShowSettings(false);
  }, [className]);

  // User-resizable width: drag the right edge; persisted across reloads.
  const [width, setWidth] = useState<number>(() => {
    try {
      const raw = Number(localStorage.getItem("selfnote_sidebar_width"));
      return Number.isFinite(raw) && raw >= 200 && raw <= 480 ? raw : 288;
    } catch {
      return 288;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("selfnote_sidebar_width", String(width));
    } catch {
      /* storage unavailable — keep in-memory only */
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

  // Workspace labels + doc→labels assignments for the label filter. Refetched
  // when label data changes (LABELS_CHANGED_EVENT) and when the page list
  // changes (archive/trash/restore/delete), since those decide which labels
  // still tag an active page.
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
        /* older server / offline — no labels UI */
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

  // Only labels that still tag at least one active page are offered as filters:
  // archiving/trashing/deleting a label's last page makes the chip disappear
  // (the label row itself survives, so restoring the page brings it back). The
  // assignments endpoint already excludes archived/trashed documents.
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

  // A search-modal "label" result asks us to show that label's pages.
  useEffect(() => {
    const onFilter = (e: Event) => {
      const labelId = (e as CustomEvent<{ labelId?: string }>).detail?.labelId;
      if (labelId) setFilterLabel(labelId);
    };
    window.addEventListener(FILTER_LABEL_EVENT, onFilter);
    return () => window.removeEventListener(FILTER_LABEL_EVENT, onFilter);
  }, []);

  // Chips are collapsed by default so a big vocabulary doesn't swallow the
  // sidebar: show the first few (keeping the active filter visible) + a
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
    // A page whose parent isn't in the active list (e.g. the parent sits in a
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
   * The dragged page's subtree, computed once per drag.
   *
   * Every row has to know whether it may accept the drop, and dragover fires
   * about sixty times a second while re-rendering the whole sidebar. Asking
   * "is this row a descendant" per row per frame walks the tree n times per
   * frame, which is quadratic work on every pixel of a drag and visibly stutters
   * on a large workspace.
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
    // null means the move is refused (into its own subtree) or changes nothing,
    // so there is no request worth making.
    if (patch) onMove(id, patch);
  };

  // Collapsed page ids (default: everything expanded). Persisted so the tree
  // keeps its shape across reloads.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem("selfnote_tree_collapsed");
      return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set<string>();
    }
  });
  const toggleCollapsed = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem("selfnote_tree_collapsed", JSON.stringify([...next]));
      } catch {
        /* storage unavailable — keep in-memory only */
      }
      return next;
    });

  // Collapse/expand the whole tree in one click (header button). "Collapse
  // all" when anything is open; flips to "Expand all" once everything is shut.
  const parentIds = useMemo(
    () => docs.filter((d) => (childrenOf.get(d.id) ?? []).length > 0).map((d) => d.id),
    [docs, childrenOf],
  );
  const allCollapsed = parentIds.length > 0 && parentIds.every((id) => collapsed.has(id));
  const toggleCollapseAll = () => {
    const next = allCollapsed ? new Set<string>() : new Set(parentIds);
    setCollapsed(next);
    try {
      localStorage.setItem("selfnote_tree_collapsed", JSON.stringify([...next]));
    } catch {
      /* storage unavailable — keep in-memory only */
    }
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
          active={d.id === activeId}
          hasChildren={hasChildren}
          expanded={expanded}
          onToggle={toggleCollapsed}
          onOpen={onOpen}
          onCreate={onCreate}
          onRename={onRename}
          onArchive={onArchive}
          onTrash={onTrash}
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

  return (
    <aside
      className={className ? `sidebar ${className}` : "sidebar"}
      style={narrow ? undefined : { width, minWidth: width }}
    >
      <div className="sidebar-head">
        <span className="brand">selfnote</span>
        <div className="head-actions">
          <button
            className="icon-btn"
            title={narrow ? "Close sidebar" : `Hide sidebar (${MOD}\\)`}
            aria-label={narrow ? "Close sidebar" : "Hide sidebar"}
            onClick={onHide}
          >
            <Icon name="panel-left" size={17} />
          </button>
          <button
            className="icon-btn"
            title={allCollapsed ? "Expand all" : "Collapse all"}
            onClick={toggleCollapseAll}
            disabled={parentIds.length === 0}
          >
            <Icon name="chevrons-down-up" size={17} />
          </button>
          <button
            className="icon-btn"
            title={theme === "light" ? "Switch to dark" : "Switch to light"}
            onClick={onToggleTheme}
          >
            <Icon name={theme === "light" ? "moon" : "sun"} size={18} />
          </button>
          <button className="icon-btn" title="New page" onClick={() => onCreate(null)}>
            <Icon name="plus" size={18} />
          </button>
        </div>
      </div>
      <div className="sidebar-nav">
        <button className="nav-item" onClick={onOpenSearch} title={`Search (${MOD}K)`}>
          <span className="nav-item-icon"><Icon name="search" size={16} /></span>
          Search
          <kbd className="nav-kbd">{MOD}K</kbd>
        </button>
        <button
          className={view === "tasks" ? "nav-item active" : "nav-item"}
          onClick={() => onOpenView("tasks")}
        >
          <span className="nav-item-icon"><Icon name="check-square" size={16} /></span>
          Tasks
        </button>
        <button
          className={labelsShown || filterLabel ? "nav-item active" : "nav-item"}
          aria-pressed={labelsShown}
          title={labelsShown ? "Hide labels" : "Show labels"}
          onClick={onToggleLabels}
        >
          <span className="nav-item-icon"><Icon name="tag" size={16} /></span>
          Labels
        </button>
        <button
          className={view === "graph" ? "nav-item active" : "nav-item"}
          onClick={() => onOpenView("graph")}
        >
          <span className="nav-item-icon"><Icon name="git-branch" size={16} /></span>
          Graph
        </button>
      </div>
      {/* An active filter keeps the row in view even with labels switched off,
          so a filtered tree is never a mystery. */}
      {(labelsShown || filterLabel) && usedLabels.length > 0 && (
        <div className="label-filter">
          {visibleLabels.map((l) => (
            <button
              key={l.id}
              className={filterLabel === l.id ? "label-chip filter on" : "label-chip filter"}
              aria-pressed={filterLabel === l.id}
              onClick={() => setFilterLabel((cur) => (cur === l.id ? null : l.id))}
            >
              {l.name}
            </button>
          ))}
          {usedLabels.length > LABEL_FILTER_PREVIEW && (
            <button
              className="label-chip filter more"
              onClick={() => setLabelsExpanded((v) => !v)}
            >
              {labelsExpanded ? "less" : `+${usedLabels.length - visibleLabels.length} more`}
            </button>
          )}
        </div>
      )}
      <div
        className="tree"
        /*
         * Empty space below the tree is the way back out to the top level: a
         * nested page otherwise has no drop target for "no parent", since every
         * row means "inside this one".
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
                active={d.id === activeId}
                hasChildren={false}
                expanded={false}
                onToggle={toggleCollapsed}
                onOpen={onOpen}
                onCreate={onCreate}
                onRename={onRename}
                onArchive={onArchive}
                onTrash={onTrash}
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
      {/* System shelves: workspace-wide assets plus the archived/trashed pages. */}
      <div className="system-nav">
        <div className="system-title">System</div>
        <button
          className={view === "assets" ? "nav-item sys active" : "nav-item sys"}
          onClick={() => onOpenView("assets")}
        >
          <span className="nav-item-icon"><Icon name="paperclip" size={15} /></span>
          Assets
        </button>
        <button
          className={
            (view === "archive" ? "nav-item sys active" : "nav-item sys") +
            (dropHint?.id === "__archive" ? " drop-target" : "")
          }
          onClick={() => onOpenView("archive")}
          onDragOver={(e) => {
            if (!dragId) return;
            e.preventDefault();
            setDropHint({ id: "__archive", at: "inside" });
          }}
          onDragLeave={() => setDropHint(null)}
          onDrop={(e) => {
            e.preventDefault();
            const id = dragId;
            endDrag();
            if (id) onArchive(id);
          }}
        >
          <span className="nav-item-icon"><Icon name="archive" size={15} /></span>
          Archive
        </button>
        <button
          className={
            (view === "trash" ? "nav-item sys active" : "nav-item sys") +
            (dropHint?.id === "__trash" ? " drop-target" : "")
          }
          onClick={() => onOpenView("trash")}
          onDragOver={(e) => {
            if (!dragId) return;
            e.preventDefault();
            setDropHint({ id: "__trash", at: "inside" });
          }}
          onDragLeave={() => setDropHint(null)}
          onDrop={(e) => {
            e.preventDefault();
            const id = dragId;
            endDrag();
            if (id) onTrash(id);
          }}
        >
          <span className="nav-item-icon"><Icon name="trash-2" size={15} /></span>
          Trash
        </button>
      </div>
      <div className="sidebar-foot">
        <a
          className="foot-help"
          href="https://github.com/fulviodenza/selfnote#readme"
          target="_blank"
          rel="noreferrer"
        >
          <Icon name="help-circle" size={16} /> Help
        </a>
        <div className="foot-settings">
          <button
            className="icon-btn"
            title="Settings"
            aria-label="Settings"
            onClick={() => setShowSettings((v) => !v)}
          >
            <Icon name="settings" size={18} />
          </button>
          {showSettings && (
            <>
              <div className="page-menu-scrim" onClick={() => setShowSettings(false)} />
              <div className="settings-pop">
                <button
                  className="page-menu-item"
                  onClick={() => {
                    setShowSettings(false);
                    setShowConnections(true);
                  }}
                >
                  <Icon name="link" size={15} /> Connections
                </button>
                <button
                  className="page-menu-item"
                  onClick={() => {
                    setShowSettings(false);
                    onOpenImport();
                  }}
                >
                  <Icon name="download" size={15} /> Import Obsidian vault
                </button>
                <button
                  className="page-menu-item danger"
                  onClick={() => {
                    setShowSettings(false);
                    onLogout();
                  }}
                >
                  <Icon name="log-out" size={15} /> Log out
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      {showConnections && (
        <ConnectionsModal
          workspaceId={workspaceId}
          onClose={() => setShowConnections(false)}
        />
      )}
      <div className="sidebar-resize" onMouseDown={startResize} aria-hidden />
    </aside>
  );
}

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

  const commit = () => {
    setEditing(false);
    if (draft !== doc.title) onRename(doc.id, draft);
  };

  /*
   * A row refuses itself and anything inside the dragged page: dropping a
   * parent into its own subtree would strand that subtree. The server rejects
   * it too, but refusing here means the gesture visibly cannot be made rather
   * than appearing to work and then failing.
   */
  const draggable = !!onDragStart && !editing;
  const dragging = !!dragId && dragId === doc.id;
  const canDrop =
    !!dragId && !!onDropRow && dragId !== doc.id && !dragBlocked?.has(doc.id);
  const hint = canDrop && dropHint?.id === doc.id ? dropHint.at : null;

  const rowClass = [
    "row",
    active ? "active" : "",
    dragging ? "dragging" : "",
    hint === "inside" ? "drop-target" : "",
    hint === "before" ? "drop-before" : "",
    hint === "after" ? "drop-after" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <div
        className={rowClass}
        style={{ paddingLeft: 8 + depth * 16 }}
        draggable={draggable}
        onDragStart={(e) => {
          /*
           * The id goes in a private type, not text/plain. The editor sits
           * directly right of the tree and accepts external text/plain drops
           * natively, so a near miss while dragging a row used to insert a raw
           * UUID into the note. text/plain still carries the title, because
           * some browsers cancel a drag with no standard payload, and a title
           * is at least a sane thing to land in a document.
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
        /*
         * A page with children is a container, and the reason to click one is
         * almost always to see what is inside it rather than to open a mostly
         * empty container note. So the row body toggles the subtree, and the
         * page itself opens from the .row-open button below. Leaf pages are
         * unchanged: clicking one opens it.
         */
        onClick={() => !editing && (hasChildren ? onToggle(doc.id) : onOpen(doc.id))}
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
          <span className="row-icon">
            <Icon name="circle-filled" size={6} />
          </span>
        )}
        {editing ? (
          <input
            className="row-input"
            autoFocus
            value={draft}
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
              setDraft(doc.title);
              setEditing(true);
            }}
          >
            {doc.title || "Untitled"}
          </span>
        )}
        <span className="row-actions" onClick={(e) => e.stopPropagation()}>
          <button title="Add subpage" aria-label="Add subpage" onClick={() => onCreate(doc.id)}>
            <Icon name="plus" size={15} />
          </button>
          <button title="Rename" aria-label="Rename" onClick={() => (setDraft(doc.title), setEditing(true))}>
            <Icon name="edit-3" size={15} />
          </button>
          <button title="Archive" aria-label="Archive" onClick={() => onArchive(doc.id)}>
            <Icon name="archive" size={15} />
          </button>
          <button title="Move to trash" aria-label="Move to trash" onClick={() => onTrash(doc.id)}>
            <Icon name="trash-2" size={15} />
          </button>
        </span>
        {/*
          Always visible, and deliberately after .row-actions so the hover-only
          buttons appear to its left and it never shifts under the cursor. This
          is the only way to reach a container page, so it cannot be hover-gated.
        */}
        {hasChildren && (
          <button
            type="button"
            className="row-open"
            title="Open page"
            aria-label="Open page"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(doc.id);
            }}
          >
            <Icon name="file-text" size={15} />
          </button>
        )}
      </div>
      {children}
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
 * The Share panel: lists a document's share links with per-link view count and
 * last-viewed time, lets the owner/editor copy a link's URL, and creates new
 * links. Counts are (re)fetched each time the panel is opened; no live polling.
 */
function ShareAnalyticsPanel({ docId }: { docId: string }) {
  const [shares, setShares] = useState<ShareAnalytics[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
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

  const urlFor = (s: { id: string }) => `${window.location.origin}/shared/${s.id}`;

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

  return (
    <div className="share-bar">
      <div className="share-panel">
        <div className="share-panel-head">
          <span className="share-label">Share links</span>
          <button onClick={create} disabled={creating}>
            {creating ? "Creating…" : "Create link"}
          </button>
        </div>
        {err && <div className="share-empty">{err}</div>}
        {shares == null && !err && <div className="share-empty">Loading…</div>}
        {shares != null && shares.length === 0 && !err && (
          <div className="share-empty">No share links yet.</div>
        )}
        {shares?.map((s) => (
          <div className="share-row" key={s.id}>
            <span className={`share-mode ${s.mode === "rw" ? "rw" : "ro"}`}>{s.mode}</span>
            <input
              className="share-url"
              readOnly
              value={urlFor(s)}
              onFocus={(e) => e.target.select()}
            />
            <span className="share-stats">
              <span className="share-stat" title="Total views">
                {s.view_count} view{s.view_count === 1 ? "" : "s"}
              </span>
              <span className="share-stat share-dim" title="Last viewed">
                {relativeTime(s.last_viewed_at)}
              </span>
            </span>
            <button onClick={() => copy(s)}>{copiedId === s.id ? "Copied" : "Copy"}</button>
          </div>
        ))}
      </div>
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

// Theme-aware via the "Ink & Paper" CSS tokens (matches the mobile StatusDot).
const STATUS_COLOR: Record<ConnectionStatus, string> = {
  connecting: "var(--warn)",
  connected: "var(--live)",
  disconnected: "var(--danger)",
  offline: "var(--muted)",
};

const STATUS_LABEL: Record<ConnectionStatus, string> = {
  connecting: "Connecting…",
  connected: "Synced",
  disconnected: "Reconnecting…",
  offline: "Offline, edits saved on this device",
};

function EditorPane(props: {
  doc: Document;
  user: EditorUser;
  theme: "light" | "dark";
  labelsShown: boolean;
  childPages: Document[];
  onOpenPage: (id: string) => void;
  onAutoTitle: (title: string) => void;
  /** Put the caret in the editor once it is ready (a page just created). */
  autoFocus?: boolean;
  onFocused?: () => void;
}) {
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

  if (err) return <div className="center-msg">{err}</div>;
  if (!token) return <div className="center-msg">Opening…</div>;
  return <EditorPaneInner {...props} token={token} mode={mode} />;
}

function EditorPaneInner({
  doc,
  token,
  mode,
  user,
  theme,
  labelsShown,
  childPages,
  onOpenPage,
  onAutoTitle,
  autoFocus,
  onFocused,
}: {
  doc: Document;
  token: string;
  mode: "rw" | "ro";
  user: EditorUser;
  theme: "light" | "dark";
  labelsShown: boolean;
  childPages: Document[];
  onOpenPage: (id: string) => void;
  onAutoTitle: (title: string) => void;
  autoFocus?: boolean;
  onFocused?: () => void;
}) {
  const connection = useMemo(
    () => createDocConnection(doc.id, { serverUrl: SYNC_URL, token }),
    [doc.id, token],
  );
  const [status, setStatus] = useState<ConnectionStatus>(connection.status());
  const [showShares, setShowShares] = useState(false);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [showAssist, setShowAssist] = useState(false);
  // Once opened, Assist stays mounted (hidden when closed) to keep its thread.
  const [assistMounted, setAssistMounted] = useState(false);
  useEffect(() => {
    if (showAssist) setAssistMounted(true);
  }, [showAssist]);
  // Composer prefill for "Ask AI about selection" from the formatting toolbar.
  const [assistPrefill, setAssistPrefill] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [editor, setEditor] = useState<AiEditor | null>(null);
  const titleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Staged AI edits: a monotonic key re-polls the banner; `reviewing` holds the
  // proposals shown in the diff drawer.
  const [proposalRefresh, setProposalRefresh] = useState(0);
  const [reviewing, setReviewing] = useState<AiProposal[] | null>(null);
  const bumpProposals = () => setProposalRefresh((n) => n + 1);
  // The page's media/file blocks, reported by the editor on change; drives the
  // paperclip indicator + attachments panel on the right of the topbar.
  const [attachments, setAttachments] = useState<ExtractedAttachment[]>([]);
  const [showAttach, setShowAttach] = useState(false);
  const [attachPreview, setAttachPreview] = useState<ExtractedAttachment | null>(null);
  // Task metadata for this document: `undefined` while loading, `null` if the
  // document is not a task, otherwise the Task.
  const [task, setTask] = useState<Task | null | undefined>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  // Transient toast for slash-command feedback (e.g. an AI 409/network error).
  const [editorToast, setEditorToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string) => {
    setEditorToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setEditorToast(null), 4000);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // Outgoing note references: the editor reports the current `selfnote:<id>` set
  // on change; we debounce (~1s, same cadence as content persistence) and PUT
  // the authoritative set to `/documents/:id/links`. Bumping `backlinksRefresh`
  // re-fetches the panel so the "Outgoing links" subsection stays current.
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
  // recents (GET /documents) and title search via the link-search endpoint
  // (GET /documents/link-search), scoped to this workspace and excluding the
  // doc being edited. Membership is enforced server-side.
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

  // `/ai-summarize` runner — POST /ai/complete with intent "summarize".
  const summarize = useCallback(
    (context: string) =>
      api
        .aiComplete({ doc_id: doc.id, intent: "summarize", context })
        .then((r) => r.text),
    [doc.id],
  );

  useConnectionLifecycle(connection, setStatus);

  // A page just created takes the caret, so New page means "start typing".
  const onFocusedRef = useRef(onFocused);
  onFocusedRef.current = onFocused;
  useEffect(() => {
    if (!autoFocus || !editor) return;
    if (mode !== "rw") {
      onFocusedRef.current?.();
      return;
    }
    // Next frame: the editor view is mounted but may still be laying out.
    const raf = requestAnimationFrame(() => {
      try {
        (editor as unknown as { focus: () => void }).focus();
      } catch {
        /* nothing to focus; the user can still click in */
      }
      onFocusedRef.current?.();
    });
    return () => cancelAnimationFrame(raf);
  }, [autoFocus, editor, mode]);

  // Escape closes whichever of these was opened last.
  useEscape(() => setShowShares(false), showShares);
  useEscape(() => setShowHistory(false), showHistory);
  useEscape(() => setShowAssist(false), showAssist);
  useEscape(() => setMenuOpen(false), menuOpen);
  useEscape(() => setShowAttach(false), showAttach);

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
   * the user did not ask for, and doing it to every note on load is not a trade
   * worth making.
   */
  const [mathNotice, setMathNotice] = useState<string | null>(null);
  const renderMath = () => {
    setMenuOpen(false);
    if (!editor || mode !== "rw") return;
    try {
      const edits = findLiteralMathEdits(editor.document);
      const found = countEditedMath(edits);
      if (found === 0) {
        setMathNotice("No literal math found in this page.");
        return;
      }
      // Reverse document order, so each replace leaves later targets valid.
      for (const edit of edits) editor.replaceBlocks(edit.target, edit.replacement);
      setMathNotice(`Rendered ${found} formula${found === 1 ? "" : "s"}.`);
    } catch {
      setMathNotice("Couldn't convert this page.");
    }
  };

  const removeTask = async () => {
    setMenuOpen(false);
    await api.deleteTask(doc.id).catch(() => undefined);
    setTask(null);
  };

  const onFirstHeadingChange = (text: string) => {
    if (doc.title !== "Untitled") return;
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

  // Keyboard shortcut: ⌘/Ctrl+⇧+H opens Version history (mirrors the header item).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === "h" || e.key === "H")) {
        e.preventDefault();
        setShowHistory((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="editor-pane">
      <div className="topbar">
        {/*
          Only *other* editors are chipped. A permanent chip for the local user
          answered a question nobody asks, and gave no way to tell whose name it
          was. `user` still carries a generated name and colour because Yjs
          awareness needs them to paint remote cursors.
        */}
        <PresenceChips connection={connection} />
        {/*
          Quiet while everything is fine: a dot with a tooltip. Words only
          when sync needs attention, which is the only time they say anything.
        */}
        <span
          className={status === "connected" ? "status ok" : "status"}
          title={STATUS_LABEL[status]}
          role="status"
        >
          <span className="dot" style={{ background: STATUS_COLOR[status] }} />
          {status !== "connected" && <span className="status-label">{STATUS_LABEL[status]}</span>}
        </span>
        <div className="topbar-right">
          {attachments.length > 0 && (
            <div className="page-menu">
              <button
                className={showAttach ? "toggle on" : "toggle"}
                title="Files attached to this page"
                aria-label={`${attachments.length} attached files`}
                onClick={() => setShowAttach((v) => !v)}
              >
                <Icon name="paperclip" size={15} /> {attachments.length}
              </button>
              {showAttach && (
                <>
                  <div className="page-menu-scrim" onClick={() => setShowAttach(false)} />
                  <div className="page-menu-pop attach-pop">
                    {attachments.map((a, i) => (
                      <button
                        key={`${a.url}-${i}`}
                        className="page-menu-item attach-item"
                        onClick={() => {
                          setShowAttach(false);
                          setAttachPreview(a);
                        }}
                      >
                        <Icon name={ATTACH_ICON[attachmentPreviewKind(a)]} size={15} />
                        <span className="attach-item-name">{a.name}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          {ai?.available && (
            <NoteAiActions editor={editor as unknown as ActionEditor | null} docId={doc.id} />
          )}
          {ai?.available && (
            <button
              className={showAssist ? "toggle on" : "toggle"}
              onClick={() => setShowAssist((v) => !v)}
              aria-label="Assist"
              title="Assist"
            >
              <Icon name="sparkles" size={15} /> <span className="toggle-label">Assist</span>
            </button>
          )}
          <button
            className={showHistory ? "toggle on" : "toggle"}
            title={`Version history (${MOD}Shift+H)`}
            aria-label="Version history"
            onClick={() => setShowHistory((v) => !v)}
          >
            <Icon name="clock" size={15} /> <span className="toggle-label">History</span>
          </button>
          <button
            className={showShares ? "toggle on" : "toggle"}
            aria-label="Share"
            title="Share"
            onClick={() => setShowShares((v) => !v)}
          >
            <Icon name="share-2" size={15} /> <span className="toggle-label">Share</span>
          </button>
          <div className="page-menu">
            <button
              className="toggle"
              title="Page menu"
              aria-label="Page menu"
              onClick={() => setMenuOpen((v) => !v)}
            >
              <Icon name="more-horizontal" size={16} />
            </button>
            {menuOpen && (
              <>
                <div className="page-menu-scrim" onClick={() => setMenuOpen(false)} />
                <div className="page-menu-pop">
                  {mode === "rw" && (
                    <button className="page-menu-item" onClick={renderMath}>
                      Render math
                    </button>
                  )}
                  {task && (
                    <button className="page-menu-item danger" onClick={removeTask}>
                      Remove task
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <LabelBar
        docId={doc.id}
        workspaceId={doc.workspace_id}
        shown={labelsShown}
        aiAvailable={!!ai?.available}
        editor={editor as unknown as Parameters<typeof LabelBar>[0]["editor"]}
        /*
          Promoting a page is page metadata, so it belongs with the labels
          rather than in a bordered row of its own: that row's entire content,
          for every page that is not a task, was this one button. `undefined`
          means the task lookup is still in flight, so neither is shown yet.
        */
        trailing={task === null ? <MakeTaskButton docId={doc.id} onChange={setTask} /> : null}
      />

      {task && <TaskControls docId={doc.id} task={task} onChange={setTask} />}

      {mathNotice && (
        <div className="page-notice" onClick={() => setMathNotice(null)}>
          {mathNotice}
        </div>
      )}

      {showShares && <ShareAnalyticsPanel docId={doc.id} />}

      <AiProposalBanner
        docId={doc.id}
        refreshKey={proposalRefresh}
        onReview={(proposals) => setReviewing(proposals)}
      />

      <div className="editor-body">
        <div
          className="editor-scroll"
          onClickCapture={(e) => {
            const a = (e.target as HTMLElement).closest("a");
            // Note references use the `selfnote:<id>` scheme — intercept them so
            // they route in-app instead of the browser/OS opening the URL.
            const m = a?.getAttribute("href")?.match(/^selfnote:([\w-]+)$/);
            if (m) {
              e.preventDefault();
              e.stopPropagation();
              onOpenPage(m[1]);
            }
          }}
        >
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
            onError={showToast}
            uploadFile={(f) => api.uploadFile(doc.workspace_id, f, doc.id)}
            onAskAi={
              ai?.available
                ? (selection) => {
                    setAssistPrefill(
                      selection.trim()
                        ? `About this passage:\n> ${selection.trim().replace(/\n/g, "\n> ")}\n\n`
                        : "",
                    );
                    setShowAssist(true);
                  }
                : undefined
            }
          />
          {editorToast && <div className="editor-toast">{editorToast}</div>}
          {childPages.length > 0 && (
            <div className="subpages">
              <div className="subpages-title">Sub-pages</div>
              {childPages.map((c) => (
                <button key={c.id} className="subpage-link" onClick={() => onOpenPage(c.id)}>
                  <span className="subpage-icon"><Icon name="file-text" size={15} /></span>
                  {c.title || "Untitled"}
                </button>
              ))}
            </div>
          )}
          <BacklinksPanel docId={doc.id} refreshKey={backlinksRefresh} onOpen={onOpenPage} />
        </div>
        {(showAssist || assistMounted) && ai && (
          <AssistPanel
            hidden={!showAssist}
            editor={editor}
            status={ai}
            docId={doc.id}
            workspaceId={doc.workspace_id}
            prefill={assistPrefill}
            onClose={() => setShowAssist(false)}
            onStaged={(proposal) => {
              bumpProposals();
              setReviewing([proposal]);
            }}
          />
        )}
        {showHistory && (
          <HistoryPanel
            docId={doc.id}
            theme={theme}
            canWrite={mode === "rw"}
            onClose={() => setShowHistory(false)}
            onRestored={applyRestore}
          />
        )}
      </div>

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
      <div className="shared-bar">
        <span className="brand">selfnote</span>
        <span className="shared-tag">Shared page · {editable ? "editable" : "read-only"}</span>
        <button className="icon-btn" onClick={onToggleTheme} aria-label="Toggle theme">
          <Icon name={theme === "light" ? "moon" : "sun"} size={18} />
        </button>
      </div>
      <div className="editor-scroll">
        <CollaborativeEditor
          connection={connection}
          user={user}
          theme={theme}
          editable={editable}
        />
      </div>
    </div>
  );
}
