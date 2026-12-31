/**
 * The Vaults section of the sidebar, under Pages. Locked, it is one quiet
 * row. Unlocked, each vault is a root with the same tree rows as Pages
 * underneath: nesting, sub-pages, rename, drag and drop, trash.
 */
import { useMemo, useState, type ReactNode } from "react";
import {
  computeMove,
  descendantIds,
  vaultError,
  type DropPlacement,
  type VaultPage,
  type VaultView,
} from "@selfnote/core";
import type { Document } from "../api";
import { Icon } from "../Icon";
import { Row } from "../pageParts";
import { IconButton, MenuItem, cls, toast } from "../ui";
import { useVaults } from "./store";
import { VAULTS_TAB, vaultTab } from "./tabs";

const COLLAPSED_KEY = "selfnote_vault_collapsed";

/** A vault page in the shape the tree row draws. */
export function asDocument(p: VaultPage): Document {
  return {
    id: p.id,
    workspace_id: p.vault_id,
    parent_id: p.parent_id,
    title: p.title,
    icon: p.icon,
    archived: false,
    trashed: p.trashed,
    position: p.position,
    created_at: p.created_at,
    updated_at: p.updated_at,
  };
}

export function VaultSection({
  activeTab,
  onOpen,
  onCreated,
  onMoveOut,
}: {
  /** The tab on show, or null while a view (Tasks, Graph) fills the sheet. */
  activeTab: string | null;
  onOpen: (tab: string) => void;
  /** A page was just created: open it with the caret in its title. */
  onCreated: (tab: string) => void;
  onMoveOut: (vaultId: string, pageId: string) => void;
}) {
  const store = useVaults();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(COLLAPSED_KEY);
      return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set<string>();
    }
  });
  const toggle = (id: string, force?: boolean) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (force === false || (force === undefined && next.has(id))) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        /* storage unavailable: keep in memory only */
      }
      return next;
    });

  if (store.state === "loading") return null;
  const unlocked = store.state === "unlocked";

  return (
    <section className="sidebar-section" aria-label="Vaults">
      <div className="section-label">
        <span className="section-label-text">Vaults</span>
        {unlocked && (
          <IconButton
            icon="lock"
            label="Lock vaults"
            title="Lock vaults (Ctrl/Cmd+Shift+L)"
            size={14}
            onClick={() => store.lock()}
          />
        )}
        {unlocked && (
          <IconButton icon="plus" label="New vault" size={14} onClick={() => onOpen(VAULTS_TAB)} />
        )}
      </div>
      <div className="tree">
        {!unlocked ? (
          <div
            className={cls("row", activeTab === VAULTS_TAB && "active")}
            data-depth={0}
            tabIndex={0}
            role="button"
            aria-current={activeTab === VAULTS_TAB ? "page" : undefined}
            onClick={() => onOpen(VAULTS_TAB)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.target === e.currentTarget) onOpen(VAULTS_TAB);
            }}
          >
            <span className="row-spacer" />
            <span className="row-icon">
              <Icon name="lock" size={16} />
            </span>
            <span className="row-title">
              {store.state === "none"
                ? "Set up vaults"
                : store.count === 1
                  ? "1 vault, locked"
                  : `${store.count} vaults, locked`}
            </span>
          </div>
        ) : store.vaults.length === 0 ? (
          <button className="tree-empty tree-empty-action" onClick={() => onOpen(VAULTS_TAB)}>
            No vaults yet. Create one
          </button>
        ) : (
          store.vaults.map((v) => (
            <VaultTree
              key={v.id}
              vault={v}
              activeTab={activeTab}
              collapsed={collapsed}
              onToggle={toggle}
              onOpen={onOpen}
              onCreated={onCreated}
              onMoveOut={onMoveOut}
            />
          ))
        )}
      </div>
    </section>
  );
}

function VaultTree({
  vault,
  activeTab,
  collapsed,
  onToggle,
  onOpen,
  onCreated,
  onMoveOut,
}: {
  vault: VaultView;
  activeTab: string | null;
  collapsed: Set<string>;
  onToggle: (id: string, force?: boolean) => void;
  onOpen: (tab: string) => void;
  onCreated: (tab: string) => void;
  onMoveOut: (vaultId: string, pageId: string) => void;
}) {
  const store = useVaults();
  const canWrite = vault.role !== "viewer";
  const pages = useMemo(() => vault.pages.filter((p) => !p.trashed), [vault.pages]);
  const childrenOf = useMemo(() => {
    const ids = new Set(pages.map((p) => p.id));
    const map = new Map<string | null, VaultPage[]>();
    for (const p of pages) {
      // A page whose parent is in the trash shows at the vault's top level.
      const key = p.parent_id && ids.has(p.parent_id) ? p.parent_id : null;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(p);
    }
    return map;
  }, [pages]);

  const [dragId, setDragId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{ id: string | null; at: DropPlacement } | null>(null);
  const dragBlocked = useMemo(() => (dragId ? descendantIds(pages, dragId) : null), [pages, dragId]);
  const endDrag = () => {
    setDragId(null);
    setDropHint(null);
  };

  const attempt = (what: () => void) => {
    try {
      what();
    } catch (e) {
      toast(vaultError(e));
    }
  };
  const dropOn = (targetId: string | null, at: DropPlacement) => {
    const id = dragId;
    endDrag();
    if (!id) return;
    const patch = computeMove(pages, id, targetId, at);
    if (patch) attempt(() => store.updatePage(vault.id, id, patch));
  };
  const create = (parentId: string | null) =>
    attempt(() => {
      const id = store.createPage(vault.id, parentId);
      onToggle(vault.id, false);
      if (parentId) onToggle(parentId, false);
      onCreated(vaultTab(vault.id, id));
    });
  const trash = (id: string) =>
    attempt(() => {
      const title = pages.find((p) => p.id === id)?.title || "Untitled";
      store.trashPage(vault.id, id);
      toast(`Moved “${title}” to the vault's trash`, {
        action: { label: "Undo", run: () => attempt(() => store.restorePage(vault.id, id)) },
      });
    });

  const renderTree = (parentId: string | null, depth: number): ReactNode =>
    (childrenOf.get(parentId) ?? []).map((p) => {
      const hasChildren = (childrenOf.get(p.id) ?? []).length > 0;
      const expanded = !collapsed.has(p.id);
      return (
        <Row
          key={p.id}
          doc={asDocument(p)}
          depth={depth}
          active={activeTab === vaultTab(vault.id, p.id)}
          hasChildren={hasChildren}
          expanded={expanded}
          readOnly={!canWrite}
          onToggle={(id) => onToggle(id)}
          onOpen={(id) => onOpen(vaultTab(vault.id, id))}
          onCreate={create}
          onRename={(id, title) => attempt(() => store.updatePage(vault.id, id, { title: title.trim() }))}
          onTrash={trash}
          menuExtra={(close) => (
            <MenuItem
              icon="corner-up-left"
              onClick={() => {
                close();
                onMoveOut(vault.id, p.id);
              }}
            >
              Move out of the vault
            </MenuItem>
          )}
          dragId={dragId}
          dropHint={dropHint}
          dragBlocked={dragBlocked}
          onDragStart={canWrite ? setDragId : undefined}
          onDragEnd={endDrag}
          onDragOverRow={(id, at) => setDropHint({ id, at })}
          onDropRow={dropOn}
        >
          {hasChildren && expanded ? renderTree(p.id, depth + 1) : null}
        </Row>
      );
    });

  const home = vaultTab(vault.id);
  const open = !collapsed.has(vault.id);
  return (
    <>
      <div
        className={cls(
          "row vault-root",
          activeTab === home && "active",
          dragId && dropHint?.id === null && "drop-target",
        )}
        data-depth={0}
        tabIndex={0}
        aria-current={activeTab === home ? "page" : undefined}
        title={vault.members > 1 ? `${vault.name}, shared with ${vault.members - 1}` : vault.name}
        onClick={() => onOpen(home)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target === e.currentTarget) onOpen(home);
        }}
        // Dropping a page on the vault itself moves it to the top level.
        onDragOver={(e) => {
          if (!dragId) return;
          e.preventDefault();
          setDropHint({ id: null, at: "inside" });
        }}
        onDragLeave={() => setDropHint(null)}
        onDrop={(e) => {
          if (!dragId) return;
          e.preventDefault();
          dropOn(null, "inside");
        }}
      >
        <button
          type="button"
          className="row-toggle"
          aria-expanded={open}
          aria-label={open ? "Collapse" : "Expand"}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(vault.id);
          }}
        >
          <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
        </button>
        <span className="row-icon">
          <Icon name={vault.members > 1 ? "users" : "unlock"} size={16} />
        </span>
        <span className="row-title">{vault.name}</span>
        {vault.members > 1 && <span className="row-count">{vault.members}</span>}
        {canWrite && (
          <span className="row-actions" onClick={(e) => e.stopPropagation()}>
            <IconButton icon="plus" label="New page in this vault" size={14} onClick={() => create(null)} />
          </span>
        )}
      </div>
      {open && (
        <div className="tree-children" role="group">
          {!vault.ready ? (
            <div className="tree-empty">Opening…</div>
          ) : pages.length === 0 ? (
            <div className="tree-empty">No pages yet</div>
          ) : (
            renderTree(null, 1)
          )}
        </div>
      )}
    </>
  );
}
