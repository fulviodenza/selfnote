/**
 * BacklinksPanel: "Linked references" for the open document.
 *
 * Rendered below the editor, in the document's column. On `docId` change it
 * loads the notes that link *here* (`GET /documents/:id/backlinks`) and this
 * note's own outgoing references (`GET /documents/:id/links`). Clicking a row
 * opens that document (see docs/features/backlinks-graph.md section 4).
 *
 * v2 (docs/DESIGN.md W7): a soft line above, the heading in Inter 13/600 with
 * a count chip, and each reference a row with its page name in Inter and the
 * text it links with, marked.
 */
import { useEffect, useState } from "react";
import { api, type Backlink, type OutgoingLink } from "./api";
import { Icon } from "./Icon";

export function BacklinksPanel({
  docId,
  pageTitle,
  refreshKey,
  onOpen,
  onCount,
}: {
  docId: string;
  /** This page's name, marked where a reference's own text is missing. */
  pageTitle?: string;
  /** Bump to re-fetch after the outgoing set is re-persisted (edits). */
  refreshKey?: number;
  onOpen: (id: string) => void;
  /** How many pages link here, once known (the page meta row shows it). */
  onCount?: (n: number) => void;
}) {
  const [backlinks, setBacklinks] = useState<Backlink[] | null>(null);
  const [outgoing, setOutgoing] = useState<OutgoingLink[] | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let alive = true;
    setBacklinks(null);
    setOutgoing(null);
    api
      .getBacklinks(docId)
      .then((b) => alive && setBacklinks(b))
      .catch(() => alive && setBacklinks([]));
    api
      .getDocLinks(docId)
      .then((o) => alive && setOutgoing(o))
      .catch(() => alive && setOutgoing([]));
    return () => {
      alive = false;
    };
  }, [docId, refreshKey]);

  useEffect(() => {
    if (backlinks) onCount?.(backlinks.length);
  }, [backlinks, onCount]);

  const loading = backlinks === null;
  const hasOutgoing = !!outgoing && outgoing.length > 0;

  return (
    <section className="backlinks" aria-label="Linked references">
      <button
        className="backlinks-head"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
      >
        <span className="backlinks-title">Linked references</span>
        {backlinks && backlinks.length > 0 && (
          <span className="backlinks-count">{backlinks.length}</span>
        )}
        <span className="backlinks-caret">
          <Icon name={collapsed ? "chevron-right" : "chevron-down"} size={14} />
        </span>
      </button>

      {!collapsed && (
        <div className="backlinks-body">
          {loading ? (
            <div className="backlinks-empty">Loading…</div>
          ) : backlinks!.length === 0 ? (
            <div className="backlinks-empty">No pages link here yet.</div>
          ) : (
            <ul className="backlinks-list">
              {backlinks!.map((b) => (
                <li key={b.source.id}>
                  <button className="backlinks-item" onClick={() => onOpen(b.source.id)}>
                    <span className="backlinks-icon">
                      {b.source.icon || <Icon name="file-text" size={16} />}
                    </span>
                    <span className="backlinks-item-text">
                      <span className="backlinks-item-title">{b.source.title || "Untitled"}</span>
                      <span className="backlinks-item-label">
                        Links here as <mark>{b.label || pageTitle || "this page"}</mark>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {hasOutgoing && (
            <div className="backlinks-outgoing">
              <div className="backlinks-subtitle">Outgoing links</div>
              <ul className="backlinks-list">
                {outgoing!.map((o) => (
                  <li key={o.target.id}>
                    <button className="backlinks-item" onClick={() => onOpen(o.target.id)}>
                      <span className="backlinks-icon">
                        {o.target.icon || <Icon name="file-text" size={16} />}
                      </span>
                      <span className="backlinks-item-text">
                        <span className="backlinks-item-title">{o.target.title || "Untitled"}</span>
                        {o.label && o.label !== o.target.title && (
                          <span className="backlinks-item-label">{o.label}</span>
                        )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
