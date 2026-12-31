/**
 * SearchModal (web) — the Ctrl/Cmd+K palette. Debounced categorized search
 * over `GET /search`: Pages (title matches), Labels (open the label-filtered
 * sidebar view), and Text in page (body matches with a highlighted snippet).
 * Full keyboard navigation: ↑/↓ move, Enter opens, Esc closes. With an empty
 * query it lists recently viewed pages, so it doubles as a quick switcher.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useVaults } from "./vaults/store";
import { vaultTab } from "./vaults/tabs";
import { api, type Label, type RecentDocument, type SearchResults } from "./api";
import { Icon } from "./Icon";
import { Dialog } from "./ui";

/** Fired on window when a search result asks the sidebar to filter by label. */
export const FILTER_LABEL_EVENT = "selfnote:filter-label";
export const emitFilterLabel = (labelId: string) =>
  window.dispatchEvent(new CustomEvent(FILTER_LABEL_EVENT, { detail: { labelId } }));

const EMPTY: SearchResults = { pages: [], labels: [], texts: [] };

/** One selectable row in the flattened result list. */
type Item =
  | { kind: "page"; id: string; title: string; icon: string | null }
  | { kind: "label"; label: Label }
  | { kind: "text"; id: string; title: string; icon: string | null; snippet: string };

/** A page's own icon, or the file glyph when it has none. */
const PageIcon = ({ icon }: { icon: string | null }) => (
  <span className="search-item-icon">{icon || <Icon name="file-text" size={16} />}</span>
);

/**
 * Escape everything, then re-enable the `<mark>` pairs `ts_headline` added —
 * the snippet is note text and must never render as live HTML.
 */
function snippetHtml(snippet: string): string {
  const escaped = snippet
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .replace(/&lt;mark&gt;/g, "<mark>")
    .replace(/&lt;\/mark&gt;/g, "</mark>");
}

export function SearchModal({
  startInVault,
  workspaceId,
  onOpenPage,
  onClose,
}: {
  startInVault: boolean;
  workspaceId: string;
  onOpenPage: (id: string) => void;
  onClose: () => void;
}) {
  const store = useVaults();
  const [privateOnly, setPrivateOnly] = useState(startInVault && store.state === "unlocked");
  const unlocked = store.state === "unlocked";
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [recents, setRecents] = useState<RecentDocument[]>([]);

  useEffect(() => inputRef.current?.focus(), []);

  // Recently viewed pages in this workspace, shown while the query is empty.
  useEffect(() => {
    if (privateOnly) return;
    let alive = true;
    api
      // Recents span workspaces; ask for plenty and keep this one's first 8.
      .recentDocuments(50)
      .then((r) => alive && setRecents(r.filter((d) => d.workspace_id === workspaceId).slice(0, 8)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [workspaceId, privateOnly]);

  // Debounced search; stale responses are dropped.
  useEffect(() => {
    const q = query.trim();
    if (!q || (privateOnly && !unlocked)) {
      setBusy(false);
      setResults(EMPTY);
      setSelected(0);
      return;
    }
    setBusy(true);
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const r = privateOnly ? {
          ...EMPTY, pages: (await store.search(q)).map((h) => ({
            id: vaultTab(h.vaultId, h.pageId), title: h.path + " / " + (h.title || "Untitled"), icon: "🔒", parent_id: null,
          })),
        } : await api.search(workspaceId, q);
        if (!stale) {
          setResults(r);
          setSelected(0);
        }
      } catch {
        if (!stale) setResults(EMPTY);
      } finally {
        if (!stale) setBusy(false);
      }
    }, 180);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query, workspaceId, privateOnly, unlocked, store]);

  const showRecents = !query.trim();
  const items: Item[] = useMemo(() => {
    if (showRecents) {
      if (privateOnly) return [];
      return recents.map((r) => ({ kind: "page" as const, id: r.id, title: r.title, icon: r.icon }));
    }
    return [
      ...results.pages.map((p) => ({ kind: "page" as const, id: p.id, title: p.title, icon: p.icon })),
      ...results.labels.map((label) => ({ kind: "label" as const, label })),
      ...results.texts.map((t) => ({
        kind: "text" as const,
        id: t.id,
        title: t.title,
        icon: t.icon,
        snippet: t.snippet,
      })),
    ];
  }, [results, recents, showRecents, privateOnly]);

  const activate = (item: Item) => {
    if (item.kind === "label") emitFilterLabel(item.label.id);
    else onOpenPage(item.id);
    onClose();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length === 0) return;
      const dir = e.key === "ArrowDown" ? 1 : -1;
      const next = (selected + dir + items.length) % items.length;
      setSelected(next);
      listRef.current
        ?.querySelectorAll(".search-item")
        [next]?.scrollIntoView({ block: "nearest" });
    }
    if (e.key === "Enter" && items[selected]) {
      e.preventDefault();
      activate(items[selected]);
    }
  };

  // Rows render per category but select across the flat list — track offsets.
  let index = -1;
  const row = (item: Item, content: React.ReactNode) => {
    index += 1;
    const i = index;
    return (
      <button
        key={`${item.kind}-${item.kind === "label" ? item.label.id : item.id}`}
        className={i === selected ? "search-item on" : "search-item"}
        role="option"
        aria-selected={i === selected}
        onMouseEnter={() => setSelected(i)}
        onClick={() => activate(item)}
      >
        {content}
      </button>
    );
  };

  const hasAny = items.length > 0;
  const q = query.trim();

  return (
    <Dialog onClose={onClose} label="Search" width={560} top className="search-dialog">
      {/* Keys are handled for the whole palette, so the arrows keep working
          after Tab moves focus from the input onto a result. */}
      <div className="search-keys" onKeyDown={onKeyDown}>
      {unlocked && <label style={{padding: "12px 16px 0"}}><input type="checkbox" checked={privateOnly}
        onChange={(e) => { setResults(EMPTY); setQuery(""); setPrivateOnly(e.target.checked); inputRef.current?.focus(); }} />
        Search only unlocked vaults on this device</label>}
      <div className="search-input-row">
        <Icon name="search" size={16} />
        <input
          ref={inputRef}
          value={query}
          placeholder={privateOnly ? "Search unlocked vaults locally…" : "Search pages, labels and text…"}
          aria-label="Search"
          onChange={(e) => setQuery(e.target.value)}
        />
        {busy && <span className="search-busy" aria-label="Searching" />}
      </div>
      <div className="search-results" ref={listRef} role="listbox">
        {!q ? (
          privateOnly ? <div className="search-hint">Search vaults locally</div> : recents.length > 0 ? (
            <div className="search-section">
              <div className="menu-label">Recent</div>
              {recents.map((r) =>
                row({ kind: "page", id: r.id, title: r.title, icon: r.icon }, (
                  <>
                    <PageIcon icon={r.icon} />
                    <span className="search-item-title">{r.title || "Untitled"}</span>
                  </>
                )),
              )}
            </div>
          ) : (
            <div className="search-hint">Type to search this workspace.</div>
          )
        ) : !hasAny && !busy ? (
          <div className="search-hint">No results for “{q}”.</div>
        ) : (
          <>
            {results.pages.length > 0 && (
              <div className="search-section">
                <div className="menu-label">Pages</div>
                {results.pages.map((p) =>
                  row({ kind: "page", id: p.id, title: p.title, icon: p.icon }, (
                    <>
                      <PageIcon icon={p.icon} />
                      <span className="search-item-title">{p.title || "Untitled"}</span>
                    </>
                  )),
                )}
              </div>
            )}
            {results.labels.length > 0 && (
              <div className="search-section">
                <div className="menu-label">Labels</div>
                {results.labels.map((label) =>
                  row({ kind: "label", label }, (
                    <>
                      <span className="search-item-icon"><Icon name="tag" size={16} /></span>
                      <span className="search-item-title">{label.name}</span>
                      <span className="search-item-hint">Filter pages</span>
                    </>
                  )),
                )}
              </div>
            )}
            {results.texts.length > 0 && (
              <div className="search-section">
                <div className="menu-label">Text in pages</div>
                {results.texts.map((t) =>
                  row({ kind: "text", id: t.id, title: t.title, icon: t.icon, snippet: t.snippet }, (
                    <>
                      <PageIcon icon={t.icon} />
                      <span className="search-item-text">
                        <span className="search-item-title">{t.title || "Untitled"}</span>
                        <span
                          className="search-item-snippet"
                          dangerouslySetInnerHTML={{ __html: snippetHtml(t.snippet) }}
                        />
                      </span>
                    </>
                  )),
                )}
              </div>
            )}
          </>
        )}
      </div>
      <div className="search-foot" aria-hidden>
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> to move
        </span>
        <span>
          <kbd>Enter</kbd> to open
        </span>
        <span>
          <kbd>Esc</kbd> to close
        </span>
      </div>
      </div>
    </Dialog>
  );
}
