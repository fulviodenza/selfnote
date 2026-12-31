/**
 * @selfnote/editor — the shared Notion-style block editor.
 *
 * Built on BlockNote (ProseMirror/TipTap under the hood) with first-class Yjs
 * collaboration. This is the one UI piece that is web/desktop-only (DOM-based);
 * on React Native it will be hosted inside a WebView bound to the same Yjs doc.
 * Everything else in the client stack is shared via @selfnote/core.
 */
/*
 * No "@blocknote/core/fonts/inter.css": the host bundles its own Inter (apps/web
 * src/fonts) and points BlockNote at it through --bn-font-family. Importing
 * both would let BlockNote's older Inter files override the host's.
 */
import "@blocknote/mantine/style.css";
import "katex/dist/katex.min.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BlockNoteEditor } from "@blocknote/core";
import { filterSuggestionItems } from "@blocknote/core/extensions";
import { blocksToYDoc, yDocToBlocks, withCollaboration } from "@blocknote/core/yjs";
import { BlockNoteView } from "@blocknote/mantine";
import {
  FormattingToolbarController,
  getDefaultReactSlashMenuItems,
  SuggestionMenuController,
  useCreateBlockNote,
  type DefaultReactSuggestionItem,
} from "@blocknote/react";
import { SelfnoteFormattingToolbar } from "./formattingToolbar";
import { CodeCopyButton } from "./codeCopy";
import { FRAGMENT_NAME, type DocConnection } from "@selfnote/core";
import * as Y from "yjs";
import { fromBase64, toBase64 } from "lib0/buffer";
import {
  externalPageHref,
  LinkNotePopover,
  type LinkNoteDoc,
  type LinkNoteProvider,
} from "./LinkNotePopover";
import { schema } from "./schema";
import { CALLOUT_KINDS, ensureCalloutStyles, type CalloutKind } from "./callout";
import { registerCalloutInputRule } from "./calloutInputRule";
import { registerDividerInputRule } from "./dividerInputRule";
import { ensureMathStyles, markMathInserted } from "./math";
import { registerMathInputRules } from "./mathInputRule";
import { registerMarkdownPaste } from "./markdownPaste";
import { registerSelectAllShortcut } from "./selectAll";
import { keepUndoManagerAlive, registerUndoShortcut } from "./undoShortcut";
import {
  blocksToMarkdownWithCallouts,
  markdownToBlocksWithCallouts,
  type MarkdownEditor,
} from "./calloutMarkdown";

/*
 * The Markdown round-trip, re-exported for hosts that own their own insert
 * paths. Anything turning Markdown into blocks must go through these rather
 * than BlockNote's own parser, or it silently drops math and callouts: the
 * custom nodes are invisible to the default converters.
 */
export {
  blocksToMarkdownWithCallouts,
  markdownToBlocksWithCallouts,
  type MarkdownEditor,
} from "./calloutMarkdown";
/*
 * In-place math conversion for pages written before the feature existed. Not a
 * Markdown round-trip: see findLiteralMathEdits for why a whole-document
 * rewrite is the wrong tool here.
 */
export {
  countEditedMath,
  findLiteralMathEdits,
  type MathEdit,
} from "./mathMarkdown";
export { externalPageHref } from "./LinkNotePopover";
export type { LinkNoteDoc, LinkNoteProvider } from "./LinkNotePopover";
export {
  CALLOUT_KINDS,
  CALLOUT_CONFIG,
  CALLOUT_CSS,
  calloutIconSvg,
  type CalloutKind,
} from "./callout";

export interface EditorUser {
  name: string;
  color: string;
  /** BlockNote's CollaborationUser allows arbitrary extra string fields. */
  [key: string]: string;
}

/**
 * Runs the `/ai-summarize` slash command: given the note's plain text, returns
 * the model's summary as Markdown. Wired by the host to `POST /ai/complete`
 * (`intent:"summarize"`). Throwing surfaces an error toast; the editor inserts
 * nothing. Omitting this (or `aiFeatures` lacking `"summarize"`) hides the item.
 */
export type SummarizeFn = (context: string) => Promise<string>;

export interface CollaborativeEditorProps {
  connection: DocConnection;
  user: EditorUser;
  /** Force the editor color scheme instead of following the OS. */
  theme?: "light" | "dark";
  /** Fired with the plain text of the first block when it is a heading. */
  onFirstHeadingChange?: (text: string) => void;
  /** When false, the editor is read-only (e.g. a read-only share). */
  editable?: boolean;
  /** Exposes the BlockNote instance once ready (e.g. for the AI Assist panel). */
  onEditorReady?: (editor: BlockNoteEditor) => void;

  // ---- Slash commands (see docs/features/editor-slash-commands.md) ----
  /**
   * Injected note picker data source that powers the `/link-note` slash command
   * and the `[[` / `@` triggers (backed by `GET /documents/link-search`).
   */
  linkNoteProvider?: LinkNoteProvider;
  /** Navigate to a linked note when its inline `selfnote:<id>` link is activated. */
  onNavigateToDoc?: (id: string) => void;
  /**
   * Fired (debounced by the host) with the current set of outgoing note
   * references whenever the document changes — the host persists it via
   * `PUT /documents/:id/links`. See {@link extractDocLinks}.
   */
  onLinksChange?: (links: ExtractedLink[]) => void;
  /**
   * Fired with the document's media/file blocks whenever content changes, so
   * the host can show an attachments indicator. See {@link extractAttachments}.
   */
  onAttachmentsChange?: (attachments: ExtractedAttachment[]) => void;
  /**
   * AI feature flags from `GET /ai/status` — `/ai-summarize` only appears when
   * this includes `"summarize"` and `summarize` is provided.
   */
  aiFeatures?: string[];
  /** Runs `/ai-summarize`; see {@link SummarizeFn}. */
  summarize?: SummarizeFn;
  /** Surface a transient error to the user (e.g. AI `409`/network failure). */
  onError?: (message: string) => void;
  /**
   * When provided, the selection toolbar shows an "Ask AI" button that hands
   * the selected text to the host (which opens the Assist panel prefilled).
   */
  onAskAi?: (selection: string) => void;
  /**
   * Uploads a file and resolves to its served URL. Enables BlockNote's native
   * file handling: drag & drop onto the editor, pasting images, and the
   * "Upload" tab on image/file/video/audio blocks. Wire to POST /files.
   */
  uploadFile?: (file: File) => Promise<string>;
  resolveFileUrl?: (url: string) => Promise<string>;
}

/**
 * A small Feather-style "file-text" glyph (stroke=currentColor) used as the
 * fallback icon for a note that has no custom emoji — no emoji in the UI.
 */
function FileGlyph() {
  return (
    <svg
      width={16}
      height={16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
      <path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" />
    </svg>
  );
}

/** Plain text of a BlockNote block's inline content. */
function blockText(block: { content?: unknown } | undefined): string {
  const content = (block?.content ?? []) as Array<{ type?: string; text?: string }>;
  if (!Array.isArray(content)) return "";
  return content
    .map((c) => (typeof c.text === "string" ? c.text : ""))
    .join("")
    .trim();
}

/**
 * Note-reference href scheme. An inline link whose href is `selfnote:<docId>`
 * is a note reference; the host intercepts clicks to navigate in-app instead of
 * handing the URL to the browser/OS, and reports the extracted set to
 * `PUT /documents/:id/links`.
 */
const DOC_SCHEME = "selfnote:";

/** In-app note reference for a doc; the click handler intercepts it. */
function docHref(id: string): string {
  return `${DOC_SCHEME}${id}`;
}

/** The doc id of a `selfnote:<id>` href, or null for any other href. */
function docIdFromHref(href: string | null | undefined): string | null {
  if (!href || !href.startsWith(DOC_SCHEME)) return null;
  const id = href.slice(DOC_SCHEME.length);
  return /^[\w-]+$/.test(id) ? id : null;
}

/** One extracted outgoing note reference (mirrors the API's LinkInput). */
export interface ExtractedLink {
  target_id: string;
  label: string | null;
}

/** A media/file block found in the document (for the attachments panel). */
export interface ExtractedAttachment {
  url: string;
  name: string;
  kind: "image" | "video" | "audio" | "file";
}

const ATTACHMENT_KINDS = new Set(["image", "video", "audio", "file"]);

/**
 * Scan a BlockNote document for media/file blocks with an uploaded (or linked)
 * URL. Hosts surface these as the page's attachments. Recurses into children.
 */
export function extractAttachments(blocks: unknown): ExtractedAttachment[] {
  const out: ExtractedAttachment[] = [];
  const walk = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const block of list as Array<Record<string, unknown>>) {
      const kind = block?.type as string | undefined;
      if (kind && ATTACHMENT_KINDS.has(kind)) {
        const props = (block.props ?? {}) as Record<string, unknown>;
        const url = typeof props.url === "string" ? props.url : "";
        if (url) {
          const name =
            (typeof props.name === "string" && props.name) ||
            (typeof props.caption === "string" && props.caption) ||
            url.split("/").pop() ||
            "file";
          out.push({ url, name, kind: kind as ExtractedAttachment["kind"] });
        }
      }
      if (Array.isArray(block?.children)) walk(block.children);
    }
  };
  walk(blocks);
  return out;
}

/**
 * Scan a BlockNote document for inline note-reference links (href
 * `selfnote:<id>`) and return the deduped outgoing set. `label` is the anchor
 * text of the link (last one wins on duplicate targets). Host code feeds this to
 * `PUT /documents/:id/links` (debounced). Recurses into nested block children.
 */
export function extractDocLinks(blocks: unknown): ExtractedLink[] {
  const byTarget = new Map<string, string | null>();
  const walkInline = (content: unknown) => {
    if (!Array.isArray(content)) return;
    for (const node of content as Array<Record<string, unknown>>) {
      if (node?.type === "link") {
        const id = docIdFromHref(node.href as string | undefined);
        if (id) byTarget.set(id, inlineText(node.content) || null);
      }
    }
  };
  const walk = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const block of list as Array<Record<string, unknown>>) {
      walkInline(block?.content);
      if (Array.isArray(block?.children)) walk(block.children);
    }
  };
  walk(blocks);
  return [...byTarget].map(([target_id, label]) => ({ target_id, label }));
}

/** Plain text of a BlockNote inline-content array (styled-text + link nodes). */
function inlineText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return (content as Array<Record<string, unknown>>)
    .map((n) => {
      if (typeof n?.text === "string") return n.text;
      // Nested inline content (e.g. a link's own styled content).
      if (Array.isArray(n?.content)) return inlineText(n.content);
      return "";
    })
    .join("")
    .trim();
}

export function CollaborativeEditor({
  connection,
  user,
  theme = "light",
  onFirstHeadingChange,
  editable = true,
  onEditorReady,
  linkNoteProvider,
  onNavigateToDoc,
  onLinksChange,
  onAttachmentsChange,
  aiFeatures,
  summarize,
  onError,
  onAskAi,
  uploadFile,
  resolveFileUrl,
}: CollaborativeEditorProps) {
  // The editor's own box: the code block Copy button is positioned inside it.
  const hostRef = useRef<HTMLDivElement>(null);
  const editor = useCreateBlockNote(
    withCollaboration({
      // The shared schema (default blocks + our `callout`). MUST match the
      // mobile vanilla editor's schema for CRDT sync — see callout.tsx.
      schema,
      collaboration: {
        provider: connection.provider,
        fragment: connection.fragment,
        user,
      },
      // Files dropped/pasted into the editor (and the blocks' Upload tab) go
      // through the host's uploader; the returned URL lands in the block.
      // Captured at creation (the editor mounts per document), so hosts should
      // pass a callback that is valid for the editor's lifetime.
      ...(uploadFile ? { uploadFile } : {}),
      ...(resolveFileUrl ? { resolveFileUrl } : {}),
    }),
  );

  // Inject the callout and math CSS once, attach the `[!kind] `, `$$`/`$…$` and
  // `---` input rules, the Ctrl/Cmd+A progressive select-all, and the global
  // Ctrl/Cmd+Z undo (works even when focus is outside the editor: toolbar
  // clicks, panels, and so on).
  useEffect(() => {
    // First, before any registerPlugin below rebuilds the plugin views: those
    // rebuilds destroy y-prosemirror's UndoManager, which left Ctrl/Cmd+Z
    // with nothing to undo.
    if (!keepUndoManagerAlive(editor as unknown as Parameters<typeof keepUndoManagerAlive>[0])) {
      // The editor is always collaborative, so this means the undo plugin
      // could not be found and Ctrl/Cmd+Z may die on the next plugin rebuild.
      console.warn("selfnote editor: no Yjs UndoManager found to keep alive");
    }
    ensureCalloutStyles();
    ensureMathStyles();
    registerCalloutInputRule(editor as unknown as Parameters<typeof registerCalloutInputRule>[0]);
    registerMathInputRules(editor as unknown as Parameters<typeof registerMathInputRules>[0]);
    const offDivider = registerDividerInputRule(
      editor as unknown as Parameters<typeof registerDividerInputRule>[0],
    );
    // Gated on `editable`: the handler writes through replaceBlocks/insertBlocks
    // rather than ProseMirror, so BlockNote's own editable guard does not cover
    // it, and a read-only share would otherwise accept pastes.
    const offPaste = registerMarkdownPaste(
      editor as unknown as Parameters<typeof registerMarkdownPaste>[0],
      editable,
    );
    registerSelectAllShortcut(
      editor as unknown as Parameters<typeof registerSelectAllShortcut>[0],
    );
    const offUndo = registerUndoShortcut(
      editor as unknown as Parameters<typeof registerUndoShortcut>[0],
      // Reported, not swallowed: a silent catch is why "Ctrl+Z does nothing"
      // could not be diagnosed from the outside.
      (message) => onError?.(`Undo failed: ${message}`),
    );
    return () => {
      offDivider();
      offPaste();
      offUndo?.();
    };
  }, [editor, editable, onError]);

  // Anchored `/link-note` picker; null when closed. Coordinates come from the
  // caret's client rect at the moment the command runs.
  const [linkPicker, setLinkPicker] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    onEditorReady?.(editor as unknown as BlockNoteEditor);
  }, [editor, onEditorReady]);

  // A sealed device cache may hydrate the document before the first change.
  useEffect(() => {
    if (resolveFileUrl) onAttachmentsChange?.(extractAttachments(editor.document));
  }, [editor]);

  const handleChange = () => {
    const first = editor.document[0] as { type?: string; content?: unknown } | undefined;
    if (onFirstHeadingChange && first?.type === "heading") {
      const text = blockText(first);
      if (text) onFirstHeadingChange(text);
    }
    // Report the current outgoing note-reference set; the host debounces and
    // persists it via `PUT /documents/:id/links`.
    onLinksChange?.(extractDocLinks(editor.document));
    onAttachmentsChange?.(extractAttachments(editor.document));
  };

  const aiSummarizeEnabled = !!summarize && !!aiFeatures?.includes("summarize");

  // Open the note picker anchored to the current caret position.
  const openLinkPicker = useCallback(() => {
    const rect = window.getSelection()?.rangeCount
      ? window.getSelection()!.getRangeAt(0).getBoundingClientRect()
      : null;
    setLinkPicker(
      rect && (rect.top || rect.left)
        ? { top: rect.bottom + 4, left: rect.left }
        : { top: window.innerHeight / 3, left: window.innerWidth / 3 },
    );
  }, []);

  // Run `/ai-summarize`: show an inline placeholder, call the host, then insert
  // the parsed Markdown as block(s) after the current block. Errors → toast.
  const runSummarize = useCallback(async () => {
    if (!summarize) return;
    const current = editor.getTextCursorPosition().block;
    const [placeholder] = editor.insertBlocks(
      [{ type: "paragraph", content: "Summarizing…" }],
      current,
      "after",
    );
    try {
      const md = editor as unknown as MarkdownEditor;
      const context = await blocksToMarkdownWithCallouts(md);
      const text = await summarize(context);
      const blocks = await markdownToBlocksWithCallouts(md, text);
      editor.replaceBlocks([placeholder], blocks as Parameters<typeof editor.replaceBlocks>[1]);
    } catch (e) {
      editor.removeBlocks([placeholder]);
      onError?.(errorMessage(e));
    }
  }, [editor, summarize, onError]);

  // Build the slash menu: the BlockNote defaults plus our three commands. The
  // list is recomputed as its inputs change (AI gating, provider availability).
  const getSlashItems = useCallback(
    async (query: string): Promise<DefaultReactSuggestionItem[]> => {
      const items: DefaultReactSuggestionItem[] = [
        ...getDefaultReactSlashMenuItems(editor),
        {
          title: "Table",
          aliases: ["table", "grid"],
          group: "Blocks",
          onItemClick: () => {
            const current = editor.getTextCursorPosition().block;
            editor.insertBlocks(
              [{ type: "table", content: { type: "tableContent", rows: emptyTableRows() } }],
              current,
              "after",
            );
          },
        },
        // Callout: a default "Callout" (note) plus one per kind. Inserting swaps
        // the current empty block (or inserts after) with a callout of that kind.
        ...calloutSlashItems(editor),
        {
          title: "Math block",
          aliases: ["math", "latex", "formula", "equation", "katex"],
          group: "Blocks",
          onItemClick: () => {
            const current = editor.getTextCursorPosition().block;
            const content = current.content;
            const isEmpty =
              current.type === "paragraph" &&
              (!Array.isArray(content) || content.length === 0);
            // Tells MathBlock's first render that this formula is the one this
            // client just asked for, so it opens straight into its source field.
            markMathInserted();
            if (isEmpty) {
              editor.updateBlock(current, { type: "math", props: { latex: "" } });
            } else {
              editor.insertBlocks(
                [{ type: "math", props: { latex: "" } }],
                current,
                "after",
              );
            }
          },
        },
      ];

      if (linkNoteProvider) {
        items.push({
          title: "Link note",
          aliases: ["link", "note", "mention"],
          group: "Blocks",
          onItemClick: openLinkPicker,
        });
      }

      if (aiSummarizeEnabled) {
        items.push({
          title: "AI summarize",
          aliases: ["ai", "summary", "summarize"],
          group: "AI",
          onItemClick: () => {
            void runSummarize();
          },
        });
      }

      return filterSuggestionItems(items, query);
    },
    [editor, linkNoteProvider, openLinkPicker, aiSummarizeEnabled, runSummarize],
  );

  // Insert an inline link (text = note title, href = `selfnote:<id>`) at the caret.
  const insertLink = useCallback(
    (doc: LinkNoteDoc) => {
      editor.insertInlineContent([
        {
          type: "link",
          href: docHref(doc.id),
          content: doc.title || "Untitled",
        },
        " ",
      ]);
      setLinkPicker(null);
      editor.focus();
      // A programmatic insert doesn't fire BlockNote's onChange in every path,
      // so re-report the outgoing set explicitly.
      onLinksChange?.(extractDocLinks(editor.document));
    },
    [editor, onLinksChange],
  );

  // Insert a plain external link (URL / Notion page) at the caret. Unlike note
  // references it keeps its real href, so activating it opens outside the app.
  const insertExternalLink = useCallback(
    (href: string, label: string) => {
      editor.insertInlineContent([{ type: "link", href, content: label || href }, " "]);
      setLinkPicker(null);
      editor.focus();
    },
    [editor],
  );

  // `[[` / `@` trigger: a native BlockNote suggestion menu backed by the note
  // picker's workspace search (wired by the host to `GET /documents/link-search`).
  // Selecting a result inserts the same inline `selfnote:<id>` link. A query
  // that reads as a URL or Notion page id also offers an external-page row.
  const getLinkItems = useCallback(
    async (query: string): Promise<DefaultReactSuggestionItem[]> => {
      if (!linkNoteProvider) return [];
      const q = query.trim();
      let docs: LinkNoteDoc[] = [];
      try {
        docs = q
          ? await linkNoteProvider.search(q)
          : (await linkNoteProvider.recents()).slice(0, 10);
      } catch {
        docs = [];
      }
      const items: DefaultReactSuggestionItem[] = docs.map((d) => ({
        title: d.title || "Untitled",
        icon: d.icon ? <span>{d.icon}</span> : <FileGlyph />,
        onItemClick: () => insertLink(d),
      }));
      const external = externalPageHref(q);
      if (external) {
        items.unshift({
          title: `Link external page — ${external.label}`,
          onItemClick: () => insertExternalLink(external.href, external.label),
        });
      }
      return items;
    },
    [linkNoteProvider, insertLink, insertExternalLink],
  );

  // Activating an inserted note link navigates in-app instead of following the
  // `selfnote:<id>` href (which the OS/Tauri shell would otherwise try to open).
  // Hosts that also intercept these clicks converge on the same route. External
  // http(s) links open in a new tab — inside a contenteditable a plain click
  // would otherwise do nothing (or navigate the SPA away).
  const onLinkClick = useCallback(
    (e: React.MouseEvent) => {
      const anchor = (e.target as HTMLElement).closest("a");
      const href = anchor?.getAttribute("href");
      const id = docIdFromHref(href);
      if (id) {
        if (!onNavigateToDoc) return;
        e.preventDefault();
        onNavigateToDoc(id);
        return;
      }
      if (href && /^https?:\/\//i.test(href)) {
        e.preventDefault();
        window.open(href, "_blank", "noopener");
      }
    },
    [onNavigateToDoc],
  );

  return (
    <div ref={hostRef} className="sn-editor-host" style={{ position: "relative" }} onClickCapture={onLinkClick}>
      <BlockNoteView
        editor={editor}
        theme={theme}
        editable={editable}
        onChange={handleChange}
        // We supply our own slash menu (defaults + Table / Link note / AI
        // summarize) and formatting toolbar (defaults + callout block-type
        // entries + Ask AI + Copy as Markdown) instead of the built-in ones.
        slashMenu={false}
        formattingToolbar={false}
      >
        <FormattingToolbarController
          formattingToolbar={() => <SelfnoteFormattingToolbar onAskAi={onAskAi} />}
        />
        <SuggestionMenuController triggerCharacter="/" getItems={getSlashItems} />
        {linkNoteProvider && (
          <>
            {/* `[[` / `@` link picker (see docs/features/backlinks-graph.md §4). */}
            <SuggestionMenuController triggerCharacter="[" getItems={getLinkItems} />
            <SuggestionMenuController triggerCharacter="@" getItems={getLinkItems} />
          </>
        )}
      </BlockNoteView>
      <CodeCopyButton hostRef={hostRef} />
      {editable && linkPicker && linkNoteProvider && (
        <LinkNotePopover
          provider={linkNoteProvider}
          anchor={linkPicker}
          onSelect={insertLink}
          onSelectExternal={insertExternalLink}
          onClose={() => setLinkPicker(null)}
        />
      )}
    </div>
  );
}

/**
 * A read-only BlockNote render of a past document state, for the version-history
 * time-travel preview (see docs/features/version-history.md §4). Takes the base64
 * v1 Yjs updates a checkpoint returns (`GET …/history/:id → updates`), rebuilds a
 * throwaway `Y.Doc`, converts its `document-store` fragment to blocks, and shows
 * them in a non-editable editor. It never touches the live document — restore is
 * a separate, explicit action in the host. The throwaway doc is destroyed once
 * its content has been read.
 */
export function ReadOnlyPreview({
  updates,
  theme = "light",
}: {
  /** Ordered base64 v1 Yjs updates (a checkpoint's `updates`; one merged element). */
  updates: string[];
  theme?: "light" | "dark";
}) {
  // Convert the past state to blocks once. A fresh headless editor performs the
  // Yjs→blocks conversion; the visible read-only editor is seeded from the result.
  const blocks = useMemo(() => {
    const doc = new Y.Doc();
    try {
      for (const u of updates) Y.applyUpdate(doc, fromBase64(u));
      const scratch = BlockNoteEditor.create({ schema });
      return yDocToBlocks(scratch, doc, FRAGMENT_NAME);
    } catch {
      return [];
    } finally {
      doc.destroy();
    }
  }, [updates]);

  const editor = useCreateBlockNote(
    // BlockNote requires at least one block; fall back to a default empty doc.
    { schema, initialContent: blocks.length ? blocks : undefined },
    [blocks],
  );

  // The preview may contain callouts or formulas, so both style sets are needed.
  useEffect(() => {
    ensureCalloutStyles();
    ensureMathStyles();
  }, []);

  return <BlockNoteView editor={editor} theme={theme} editable={false} />;
}

/** Best-effort human message for an error thrown by a slash command. */
function errorMessage(e: unknown): string {
  if (e instanceof Error && e.message) {
    // The API client throws with the server body as the message; a 409 carries
    // "no AI provider configured".
    if (/no ai provider/i.test(e.message)) return "No AI provider is configured.";
    return e.message.length < 200 ? e.message : "Couldn't summarize this note.";
  }
  return "Couldn't summarize this note.";
}

/** A blank 3×3 grid for a freshly-inserted `/table` (empty-string cells). */
function emptyTableRows(): { cells: string[] }[] {
  const row = () => ({ cells: ["", "", ""] });
  return [row(), row(), row()];
}

/** Human label for a callout kind's slash item, e.g. "Callout: Warning". */
function calloutTitle(kind: CalloutKind): string {
  return `Callout: ${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;
}

/**
 * Slash-menu items for callouts: a default "Callout" (note) plus one per kind.
 * Inserting on an empty paragraph converts it in place (caret inside), otherwise
 * inserts a new callout after the current block.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function calloutSlashItems(editor: any): DefaultReactSuggestionItem[] {
  const insert = (kind: CalloutKind) => {
    const block = editor.getTextCursorPosition().block as {
      id: string;
      type?: string;
      content?: unknown;
    };
    const content = block.content;
    const isEmpty =
      block.type === "paragraph" &&
      (!Array.isArray(content) || content.length === 0);
    if (isEmpty) {
      editor.updateBlock(block, { type: "callout", props: { kind } });
      editor.setTextCursorPosition?.(block, "end");
    } else {
      const [created] = editor.insertBlocks(
        [{ type: "callout", props: { kind }, content: [] }],
        block,
        "after",
      ) as Array<{ id: string }>;
      if (created) editor.setTextCursorPosition?.(created, "end");
    }
  };
  const items: DefaultReactSuggestionItem[] = [
    {
      title: "Callout",
      aliases: ["callout", "note", "admonition", "alert"],
      group: "Blocks",
      onItemClick: () => insert("note"),
    },
  ];
  for (const kind of CALLOUT_KINDS) {
    items.push({
      title: calloutTitle(kind),
      aliases: [`callout ${kind}`, kind],
      group: "Blocks",
      onItemClick: () => insert(kind),
    });
  }
  return items;
}

/**
 * Headless Markdown → Yjs converter for bulk import (e.g. an Obsidian vault).
 * Reuses one editor instance; returns a base64 Yjs update the API can seed a
 * document with, without opening a live editor per page.
 */
export interface MarkdownImporter {
  toUpdateBase64(markdown: string): Promise<string>;
}

export function createImporter(): MarkdownImporter {
  const editor = BlockNoteEditor.create({ schema });
  return {
    async toUpdateBase64(markdown: string) {
      // GitHub-alert blockquotes (`> [!NOTE]`) import as callout blocks.
      const blocks = await markdownToBlocksWithCallouts(
        editor as unknown as MarkdownEditor,
        markdown,
      );
      // The generic block types from a custom schema don't line up with
      // blocksToYDoc's inferred params (a known BlockNote generics quirk); the
      // runtime shapes match, so bridge through `any`.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ydoc = blocksToYDoc(editor as any, blocks as any, FRAGMENT_NAME);
      return toBase64(Y.encodeStateAsUpdate(ydoc));
    },
  };
}

/**
 * Headless Yjs → Markdown renderer, the inverse of the importer. Takes the
 * base64 Yjs updates the content API returns (a snapshot plus later updates),
 * reconstructs the document, and renders it to Markdown — without opening a live
 * editor. Used to resolve a note's body for AI "extra_docs" when it isn't the
 * one currently open in the editor.
 */
export interface MarkdownRenderer {
  fromUpdatesBase64(updates: string[]): Promise<string>;
}

export function createRenderer(): MarkdownRenderer {
  const editor = BlockNoteEditor.create({ schema });
  return {
    async fromUpdatesBase64(updates: string[]) {
      const ydoc = new Y.Doc();
      for (const u of updates) Y.applyUpdate(ydoc, fromBase64(u));
      const blocks = yDocToBlocks(editor, ydoc, FRAGMENT_NAME);
      ydoc.destroy();
      // Callouts render as GitHub alerts so they survive the markdown hop.
      return blocksToMarkdownWithCallouts(editor as unknown as MarkdownEditor, blocks);
    },
  };
}
