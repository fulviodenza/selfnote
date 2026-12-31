/**
 * Vault tabs share the tab strip with pages. A page tab is the page's id; a
 * vault tab is one of these, which no page id can collide with:
 *
 *   vault:                    the Vaults view (set up, unlock, overview)
 *   vault:<vaultId>           a vault's own page (members, trash)
 *   vault:<vaultId>:<pageId>  a page of a vault
 */
import type { VaultStore } from "@selfnote/core";
import type { IconName } from "../Icon";

export const VAULTS_TAB = "vault:";

export const vaultTab = (vaultId: string, pageId?: string) =>
  pageId ? `vault:${vaultId}:${pageId}` : `vault:${vaultId}`;

export const isVaultTab = (id: string | null | undefined): id is string => !!id && id.startsWith("vault:");

export function parseVaultTab(id: string | null): { vaultId: string | null; pageId: string | null } | null {
  if (!isVaultTab(id)) return null;
  const [vaultId, pageId] = id.slice("vault:".length).split(":");
  return { vaultId: vaultId || null, pageId: pageId || null };
}

/** What a vault tab shows in the strip, or null when it has nothing to show any more. */
export function vaultTabInfo(
  store: VaultStore,
  id: string,
): { title: string; icon: IconName; emoji: string | null } | null {
  const t = parseVaultTab(id);
  if (!t) return null;
  if (!t.vaultId) {
    return { title: "Vaults", icon: store.state === "unlocked" ? "unlock" : "lock", emoji: null };
  }
  const vault = store.vault(t.vaultId);
  if (!vault) return null;
  if (!t.pageId) return { title: vault.name, icon: vault.members > 1 ? "users" : "unlock", emoji: null };
  const page = vault.pages.find((p) => p.id === t.pageId);
  // The tree may still be on its way: keep the tab until it says otherwise.
  if (!page) return vault.ready ? null : { title: "Opening…", icon: "unlock", emoji: null };
  if (page.trashed) return null;
  return { title: page.title || "Untitled", icon: "unlock", emoji: page.icon };
}
