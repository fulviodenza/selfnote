/**
 * WebView editor bridge (React Native side).
 *
 * The authoritative Yjs doc lives here (in @selfnote/core's connection, synced to
 * the server + SQLite). The WebView hosts BlockNote on its own Yjs doc; we exchange
 * binary CRDT updates over postMessage so the two stay in lockstep without shipping
 * a native rich-text editor.
 *
 * The imperative handle (getText/insert) lets the AI Assist panel read the current
 * document as markdown and insert a suggestion — which flows through Yjs to the
 * server like any other edit.
 */
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import * as Y from "yjs";
import { fromBase64, toBase64 } from "lib0/buffer";
import type { DocConnection } from "@selfnote/core";
import { api, type DocumentRef, type OutgoingLinkInput } from "../api";
import { resolveColors } from "../theme";
import { editorHtml } from "./editorHtml";

export interface EditorUser {
  name: string;
  color: string;
}

/** Note text plus the currently-selected passage (empty when nothing selected). */
export interface EditorSelection {
  text: string;
  selection: string;
}

export interface EditorHandle {
  /** Current document as markdown/plain text (for AI context). */
  getText(): Promise<string>;
  /** Current document markdown + the selected passage (for note-level AI actions). */
  getSelection(): Promise<EditorSelection>;
  /** Render an *other* doc's cached Yjs state (base64) to markdown. */
  renderMarkdown(state: string): Promise<string>;
  /** Append text to the document (parsed from markdown). */
  insert(text: string): void;
  /** Insert an uploaded attachment as an image/video/audio/file block. */
  insertFile(file: { url: string; name: string; mime?: string | null }): void;
  /** Replace the current selection, or the whole document, with markdown text. */
  replace(text: string): void;
  /**
   * Version history (docs/features/version-history.md §5): render a checkpoint's
   * base64 Yjs state read-only in an overlay, without touching the live doc.
   */
  preview(state: string): void;
  /**
   * Convert literal math in a page written before the feature existed, in
   * place. Resolves with the number of formulas converted: 0 means the page had
   * none and was left untouched, -1 means it failed, -2 means the WebView did
   * not answer in time and may still be working.
   */
  renderMath(): Promise<number>;
  /** Dismiss the read-only version-history preview overlay. */
  clearPreview(): void;
  /**
   * Apply a base64 v1 Yjs update to the *live* doc (used by Restore to converge
   * the current editor immediately). Flows to the WebView and the server.
   */
  applyUpdate(update: string): void;
}

/**
 * What the page head at the top of the document shows: the icon tile, the
 * title and the meta row (docs/DESIGN.md, Editor). It lives in the WebView so
 * it scrolls with the document; the host owns the data.
 */
export interface PageHead {
  title: string;
  icon: string | null;
  /** The title is editable (the room is read-write). */
  canRename: boolean;
  /** The page's labels, each in its tint (labelTint in @selfnote/core). */
  labels: { name: string; tint: string }[];
  /** Show the quiet "Label" button that opens the label sheet. */
  addLabel: boolean;
  /** Chips for a task page (status, priority, due); a tap opens the task sheet. */
  task: { text: string; tint?: string; label: string }[];
  /** The "Make task" button: shown idle or busy, or null for none. */
  makeTask: "idle" | "busy" | null;
}

/** A tap in the page head's meta row. */
export type PageAction = "labels" | "task" | "makeTask";

export interface WebViewEditorProps {
  connection: DocConnection;
  encrypted?: boolean;
  user: EditorUser;
  /** Current document id — the summarize target and the picker's own note. */
  docId: string;
  /** Workspace scope for the /link-note search + recents. */
  workspaceId: string;
  /** When false, the editor (and its slash commands) is read-only. */
  editable?: boolean;
  /** Ink & Paper palette for the page corpus; follows the app theme. */
  theme?: "light" | "dark";
  /** Whether the server has an AI provider (gates /ai-summarize). */
  aiAvailable?: boolean;
  /** AI feature flags from GET /ai/status (must include "summarize"). */
  aiFeatures?: string[];
  /** Activating an inserted note link navigates to that document. */
  onNavigateToDoc?: (id: string) => void;
  /**
   * Fired after the editor's outgoing "selfnote:<id>" links were re-scanned and
   * stored (PUT /documents/:id/links). `count` is the edges stored after the
   * server's dedupe/filtering; lets the parent refresh its outgoing/backlinks UI.
   */
  onLinksChanged?: (count: number) => void;
  /**
   * The first block’s text when it is a heading, reported on the same
   * debounced scan as the links. Lets the host name an "Untitled" page.
   */
  onFirstHeading?: (text: string) => void;
  /** Surface a slash-command failure (e.g. AI summarize 409) to the user. */
  onError?: (message: string) => void;
  /** Selection toolbar: "Copy as Markdown" hands the rendered selection here. */
  onCopyMarkdown?: (markdown: string) => void;
  /** Selection toolbar: "Ask AI" hands the selected plain text here. */
  onAskAi?: (selection: string) => void;
  /** The page head drawn at the top of the document. */
  page?: PageHead;
  /** The title was edited in the document (trimmed; empty means "Untitled"). */
  onTitleChange?: (title: string) => void;
  /** A chip or button in the page head's meta row was tapped. */
  onPageAction?: (action: PageAction) => void;
}

export const WebViewEditor = forwardRef<EditorHandle, WebViewEditorProps>(
  function WebViewEditor(
    {
      connection,
      encrypted = false,
      user,
      docId,
      workspaceId,
      editable = true,
      theme = "light",
      aiAvailable = false,
      aiFeatures = [],
      onNavigateToDoc,
      onLinksChanged,
      onFirstHeading,
      onError,
      onCopyMarkdown,
      onAskAi,
      page,
      onTitleChange,
      onPageAction,
    },
    handleRef,
  ) {
    const ref = useRef<WebView>(null);
    const post = (obj: unknown) => ref.current?.postMessage(JSON.stringify(obj));

    // Latest props for the message handler without re-subscribing per keystroke.
    const cfg = useRef({
      docId,
      workspaceId,
      onNavigateToDoc,
      onLinksChanged,
      onFirstHeading,
      onError,
      onCopyMarkdown,
      onAskAi,
      page,
      onTitleChange,
      onPageAction,
    });
    cfg.current = {
      docId,
      workspaceId,
      onNavigateToDoc,
      onLinksChanged,
      onFirstHeading,
      onError,
      onCopyMarkdown,
      onAskAi,
      page,
      onTitleChange,
      onPageAction,
    };

    // Pending text/selection requests, resolved when the WebView replies.
    const pending = useRef(new Map<number, (r: EditorSelection) => void>());
    // Pending renderMath requests, which resolve with a count rather than text.
    const pendingCounts = useRef(new Map<number, (n: number) => void>());
    const reqId = useRef(0);

    useImperativeHandle(handleRef, () => ({
      getText() {
        const id = ++reqId.current;
        return new Promise<string>((resolve) => {
          pending.current.set(id, (r) => resolve(r.text));
          post({ type: "getText", reqId: id });
          // Fail open after 4s so the panel never hangs.
          setTimeout(() => {
            if (pending.current.delete(id)) resolve("");
          }, 4000);
        });
      },
      getSelection() {
        const id = ++reqId.current;
        return new Promise<EditorSelection>((resolve) => {
          pending.current.set(id, resolve);
          post({ type: "getSelection", reqId: id });
          // Fail open after 4s so the actions menu never hangs.
          setTimeout(() => {
            if (pending.current.delete(id)) resolve({ text: "", selection: "" });
          }, 4000);
        });
      },
      renderMath() {
        const id = ++reqId.current;
        return new Promise<number>((resolve) => {
          pendingCounts.current.set(id, resolve);
          post({ type: "renderMath", reqId: id });
          /*
           * Fail open, but distinctly from a real failure. The WebView keeps
           * working after this fires and may still rewrite the document, so
           * reporting "couldn't convert" would be a lie: -2 lets the caller say
           * the honest thing instead.
           */
          setTimeout(() => {
            if (pendingCounts.current.delete(id)) resolve(-2);
          }, 15000);
        });
      },
      renderMarkdown(state: string) {
        const id = ++reqId.current;
        return new Promise<string>((resolve) => {
          pending.current.set(id, (r) => resolve(r.text));
          post({ type: "renderMarkdown", reqId: id, state });
          // Fail open after 4s so an unresolvable note never hangs the send.
          setTimeout(() => {
            if (pending.current.delete(id)) resolve("");
          }, 4000);
        });
      },
      insert(text: string) {
        post({ type: "insert", text });
      },
      insertFile(file: { url: string; name: string; mime?: string | null }) {
        post({ type: "insertFile", url: file.url, name: file.name, mime: file.mime ?? "" });
      },
      replace(text: string) {
        post({ type: "replace", text });
      },
      preview(state: string) {
        post({ type: "preview", state });
      },
      clearPreview() {
        post({ type: "clearPreview" });
      },
      applyUpdate(update: string) {
        // Apply to the authoritative RN-side doc; its "update" handler propagates
        // to the WebView, the sync server, and SQLite like any other edit.
        Y.applyUpdate(connection.doc, fromBase64(update));
      },
    }));

    useEffect(() => {
      const onUpdate = (update: Uint8Array, origin: unknown) => {
        if (origin === "webview") return; // don't bounce the WebView's own edits back
        post({ type: "update", update: toBase64(update) });
      };
      connection.doc.on("update", onUpdate);
      return () => {
        connection.doc.off("update", onUpdate);
      };
    }, [connection]);

    // AI status resolves after the WebView's initial `init`, so push the
    // slash-command gating (and any live theme change) whenever it changes
    // (harmless before `ready`).
    useEffect(() => {
      post({ type: "config", editable, theme, aiAvailable, aiFeatures });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editable, theme, aiAvailable, JSON.stringify(aiFeatures)]);

    // The page head follows its data; the WebView keeps what is being typed.
    const pageKey = JSON.stringify(page ?? null);
    useEffect(() => {
      if (page) post({ type: "page", page });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pageKey]);

    const onMessage = (e: WebViewMessageEvent) => {
      let msg: {
        type?: string;
        update?: string;
        level?: string;
        text?: string;
        selection?: string;
        reqId?: number;
        /** renderMathResult: formulas converted, or -1 on failure. */
        count?: number;
        requestId?: number;
        q?: string;
        context?: string;
        id?: string;
        links?: OutgoingLinkInput[];
        firstHeading?: string;
        title?: string;
        action?: string;
      };
      try {
        msg = JSON.parse(e.nativeEvent.data);
      } catch {
        return;
      }
      if (encrypted) {
        if (msg.type === "linkNoteQuery") return post({ type: "linkNoteResults", requestId: msg.requestId, docs: [] });
        if (["linksChanged", "aiSummarize", "askAi", "console"].includes(msg.type ?? "")) return;
      }
      if (msg.type === "ready") {
        post({
          type: "init",
          state: toBase64(Y.encodeStateAsUpdate(connection.doc)),
          user,
          editable,
          theme,
          aiAvailable,
          aiFeatures,
        });
        // A reload of the document (Retry) starts the head empty, so send it again.
        if (cfg.current.page) post({ type: "page", page: cfg.current.page });
      } else if (msg.type === "titleChange" && typeof msg.title === "string") {
        cfg.current.onTitleChange?.(msg.title);
      } else if (
        msg.type === "pageAction" &&
        (msg.action === "labels" || msg.action === "task" || msg.action === "makeTask")
      ) {
        cfg.current.onPageAction?.(msg.action);
      } else if (msg.type === "update" && typeof msg.update === "string") {
        Y.applyUpdate(connection.doc, fromBase64(msg.update), "webview");
      } else if (msg.type === "text" && typeof msg.reqId === "number") {
        const resolve = pending.current.get(msg.reqId);
        if (resolve) {
          pending.current.delete(msg.reqId);
          resolve({ text: msg.text ?? "", selection: msg.selection ?? "" });
        }
      } else if (msg.type === "renderMathResult" && typeof msg.reqId === "number") {
        const resolve = pendingCounts.current.get(msg.reqId);
        if (resolve) {
          pendingCounts.current.delete(msg.reqId);
          resolve(typeof msg.count === "number" ? msg.count : -1);
        }
      } else if (msg.type === "linkNoteQuery" && typeof msg.requestId === "number") {
        // /link-note: search on typing, recents (listDocuments, updated_at desc,
        // top 10) on empty query — the network + auth live here on the RN side.
        void handleLinkNoteQuery(msg.requestId, msg.q ?? "");
      } else if (msg.type === "aiSummarize" && typeof msg.requestId === "number") {
        // /ai-summarize: POST /ai/complete with intent "summarize".
        void handleAiSummarize(msg.requestId, msg.context ?? "");
      } else if (msg.type === "copyMarkdown" && typeof msg.text === "string") {
        cfg.current.onCopyMarkdown?.(msg.text);
      } else if (msg.type === "askAi" && typeof msg.text === "string") {
        cfg.current.onAskAi?.(msg.text);
      } else if (msg.type === "navigateToDoc" && typeof msg.id === "string") {
        cfg.current.onNavigateToDoc?.(msg.id);
      } else if (msg.type === "linksChanged" && Array.isArray(msg.links)) {
        // The editor re-scanned its "selfnote:<id>" links; report the full set.
        void handleLinksChanged(msg.links);
        if (typeof msg.firstHeading === "string" && msg.firstHeading) {
          cfg.current.onFirstHeading?.(msg.firstHeading);
        }
      } else if (msg.type === "console") {
        console.warn(`[webview:${msg.level}] ${msg.text}`);
      }
    };

    // /link-note ("@ / [[") data source: the link-search autocomplete
    // (docs/features/backlinks-graph.md §3.5 / §5), scoped to the workspace and
    // excluding archived docs + the note being edited. Network + auth live here.
    const handleLinkNoteQuery = async (requestId: number, q: string) => {
      const { workspaceId: ws, docId: self } = cfg.current;
      try {
        const docs: DocumentRef[] = await api.linkSearch(ws, q.trim(), self);
        post({
          type: "linkNoteResults",
          requestId,
          docs: docs.map((d) => ({ id: d.id, title: d.title, icon: d.icon })),
        });
      } catch {
        post({ type: "linkNoteResults", requestId, docs: [] });
      }
    };

    // The editor re-scanned its outgoing "selfnote:<id>" links; full-replace the
    // stored set via PUT /documents/:id/links (backlinks-graph.md §3.1/§5). This
    // piggybacks the editor's persistence cadence and simply flushes on reconnect
    // when offline (the next scan re-reports the same set).
    /*
     * The scan fires after every typing pause, but the link set rarely changes.
     * Skipping an unchanged set saves the PUT and, more visibly, the backlinks
     * refetch that used to follow each pause and make the page jump.
     */
    const lastLinks = useRef<string | null>(null);
    const handleLinksChanged = async (links: OutgoingLinkInput[]) => {
      const { docId: self, onLinksChanged, onError } = cfg.current;
      const key = JSON.stringify(
        links.map((l) => [l.target_id, l.label ?? null]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      );
      if (key === lastLinks.current) return;
      try {
        const count = await api.putDocLinks(self, links);
        lastLinks.current = key;
        onLinksChanged?.(count);
      } catch (e) {
        // Offline / transient: the next scan re-reports; a viewer (403) simply
        // can't write links. Surface only unexpected non-auth failures quietly.
        const status = (e as { status?: number }).status;
        if (status !== 403 && status !== 401) {
          onError?.("Couldn't save note links.");
        }
      }
    };

    // /ai-summarize data source (docs/features/editor-slash-commands.md §3.3).
    const handleAiSummarize = async (requestId: number, context: string) => {
      try {
        const { text } = await api.aiComplete({
          doc_id: cfg.current.docId,
          intent: "summarize",
          context,
        });
        post({ type: "aiSummarizeResult", requestId, text });
      } catch (e) {
        const status = (e as { status?: number }).status;
        const message =
          status === 409
            ? "AI isn't configured on this server."
            : "Couldn't summarize the note. Try again.";
        post({ type: "aiSummarizeError", requestId, message });
        cfg.current.onError?.(message);
      }
    };

    // Bake the mount-time theme into the document so the first paint matches
    // (no white flash in dark mode). Deliberately NOT re-generated on theme
    // change — a new source would reload the WebView; live switches instead
    // arrive via the "config" message above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const html = useMemo(() => encrypted ? (require("./vaultBundle") as string).replace('data-theme="light"', `data-theme="${theme}"`) : editorHtml(theme), [encrypted]);

    /*
     * The document boots with the right `data-theme`, but that only governs the
     * *web* content. A native WebView paints its own opaque white background as
     * soon as it is attached, which is before the web content has produced a
     * first frame, so dark mode flashed white for that one frame, most visibly
     * on an empty page where nothing is drawn afterwards to mask it.
     *
     * Painting the native view (and the wrapper react-native-webview inserts)
     * with the theme surface closes that gap. This one follows `theme` live,
     * unlike `html` above: a color change is just a style prop, so the
     * reload-free theme swap keeps working.
     */
    const surface = resolveColors(theme).surface;

    return (
      <WebView
        ref={ref}
        originWhitelist={["*"]}
        source={{ html }}
        onMessage={onMessage}
        incognito={encrypted}
        webviewDebuggingEnabled={!encrypted && __DEV__}
        style={{ flex: 1, backgroundColor: surface }}
        containerStyle={{ backgroundColor: surface }}
      />
    );
  },
);
