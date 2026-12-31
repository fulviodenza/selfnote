/**
 * The vault store: everything a client does with vaults, minus the pixels.
 *
 * It owns the unlocked key pair, opens every vault the account belongs to,
 * keeps each vault's page tree live (an encrypted Yjs document, the "index"),
 * and hands out sealed connections to pages. Web, desktop and mobile each
 * wrap one instance and render its state.
 */
import { base64 } from "@scure/base";
import * as Y from "yjs";
import {
  Keyring,
  VaultKeys,
  fingerprint,
  newRecoveryKey,
  randomId,
  type KeyringRecord,
} from "./keyring";
import { VaultDocConnection, type VaultCache } from "./vaultSync";
import { openV1Snapshot, type V1Contents, type V1Snapshot } from "./vaultV1";

export type VaultRequest = <T>(path: string, options?: RequestInit) => Promise<T>;
export type VaultRole = "owner" | "editor" | "viewer";

/** A page of a vault, shaped like an ordinary page so the same tree renders both. */
export interface VaultPage {
  id: string;
  vault_id: string;
  parent_id: string | null;
  title: string;
  icon: string | null;
  position: number;
  trashed: boolean;
  /** When it was trashed (ms). Pages trashed together share it. */
  trashed_at: number | null;
  created_at: string;
  updated_at: string;
}

export interface VaultView {
  id: string;
  name: string;
  role: VaultRole;
  ownerEmail: string;
  /** Number of members, the owner included. */
  members: number;
  /** False until the page tree has arrived (from the device cache or the server). */
  ready: boolean;
  /** Every page, trashed ones included. */
  pages: VaultPage[];
}

export interface VaultMember {
  user_id: string;
  email: string;
  name: string;
  role: VaultRole;
  fingerprint: string;
  you: boolean;
}

export interface VaultDetail {
  members: VaultMember[];
  /** Sealed bytes the server holds for the vault, and how many documents. */
  bytes: number;
  docs: number;
}

export interface VaultSearchHit {
  vaultId: string;
  pageId: string;
  title: string;
  /** Where the page lives: "Personal / Documents". */
  path: string;
  /** A stretch of the page around the match, when the body matched. */
  snippet: string | null;
}

/**
 * none: the account has no vault keys yet. locked: keys exist, not opened on
 * this device. unlocked: the private key is in memory.
 */
export type VaultState = "loading" | "none" | "locked" | "unlocked";

export interface VaultStoreOptions {
  request: VaultRequest;
  /** Base WebSocket URL of the sync server, as for ordinary pages. */
  syncUrl: string;
  cache?: VaultCache | null;
  WebSocketPolyfill?: typeof WebSocket;
}

interface Summary {
  id: string;
  owner_email: string;
  role: VaultRole;
  epoch: number;
  key_epoch: number;
  meta: string;
  sealed_key: string;
  members: number;
}

interface Held {
  summary: Summary;
  keys: VaultKeys;
  name: string;
  index: VaultDocConnection;
  ready: boolean;
  pages: VaultPage[];
  open: Set<VaultDocConnection>;
  token: { value: string; until: number } | null;
  /** Decrypted page bodies for search and export, refreshed on demand. */
  content: { last: number; at: number; docs: Map<string, Y.Doc>; text: Map<string, string> };
  stop: () => void;
}

const PAGES = "pages";

/** The plain text of a page body (a BlockNote fragment), one block per line. */
export function fragmentText(node: Y.XmlFragment | Y.XmlElement): string {
  let out = "";
  for (const child of node.toArray()) {
    if (child instanceof Y.XmlText) {
      for (const op of child.toDelta() as { insert?: unknown }[]) {
        if (typeof op.insert === "string") out += op.insert;
      }
      out += "\n";
    } else if (child instanceof Y.XmlElement) {
      out += fragmentText(child);
    }
  }
  return out;
}

export function vaultError(e: unknown): string {
  const status = (e as { status?: number }).status;
  if (status === 409) return "Something changed on another device. Try again.";
  if (status === 404) return "Not found, or you no longer have access.";
  if (status === 403) return "You do not have permission for this.";
  if (status) return "The request failed. Check your connection and try again.";
  return e instanceof Error ? e.message : "Something went wrong.";
}

export class VaultStore {
  state: VaultState = "loading";
  /** How many vaults the account can open, known even while locked. */
  count = 0;
  /** Older snapshot vaults waiting to be imported. */
  v1: { id: string; owned: boolean }[] = [];

  private opts: VaultStoreOptions;
  private record: KeyringRecord | null = null;
  private keyring: Keyring | null = null;
  private held = new Map<string, Held>();
  private order: string[] = [];
  private listeners = new Set<() => void>();
  private refreshing: Promise<void> | null = null;
  private queued = false;

  constructor(opts: VaultStoreOptions) {
    this.opts = opts;
  }

  /* -------------------------------------------------------------- state --- */

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emit() {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      for (const cb of Array.from(this.listeners)) cb();
    });
  }

  get vaults(): VaultView[] {
    return this.order
      .map((id) => this.held.get(id))
      .filter((h): h is Held => !!h)
      .map((h) => ({
        id: h.summary.id,
        name: h.name,
        role: h.summary.role,
        ownerEmail: h.summary.owner_email,
        members: h.summary.members,
        ready: h.ready,
        pages: h.pages,
      }));
  }

  vault(id: string): VaultView | undefined {
    return this.vaults.find((v) => v.id === id);
  }

  /** This account's key fingerprint, for others to compare. */
  get fingerprint(): string | null {
    return this.record ? fingerprint(this.record.public_key) : null;
  }

  private need(id: string): Held {
    const h = this.held.get(id);
    if (!h) throw new Error("This vault is locked or no longer shared with you.");
    return h;
  }

  private unlockedKeyring(): Keyring {
    if (!this.keyring || this.keyring.locked) throw new Error("Vaults are locked.");
    return this.keyring;
  }

  /** Read where the account stands. Call once at start, and after sign-in. */
  async load(): Promise<void> {
    const { request } = this.opts;
    try {
      this.record = await request<KeyringRecord>("/keys");
    } catch (e) {
      if ((e as { status?: number }).status !== 404) throw e;
      this.record = null;
    }
    this.v1 = await request<{ id: string; owned: boolean }[]>("/vaults-v1").catch(() => []);
    if (!this.record) {
      this.state = "none";
      this.count = 0;
    } else {
      this.count = (await request<Summary[]>("/vaults")).length;
      if (this.state !== "unlocked") this.state = "locked";
    }
    this.emit();
  }

  /* ------------------------------------------------------- lock, unlock --- */

  /** First use: create the key pair. Returns the recovery key, shown once. */
  async setup(passphrase: string): Promise<string> {
    if (this.record) throw new Error("Vault keys already exist for this account.");
    const { keyring, record, recoveryKey } = await Keyring.create(passphrase);
    await this.opts.request("/keys", { method: "PUT", body: JSON.stringify(record) });
    this.record = record;
    await this.enter(keyring);
    return recoveryKey;
  }

  async unlock(passphrase: string): Promise<void> {
    if (!this.record) throw new Error("Set up a vault passphrase first.");
    await this.enter(await Keyring.unlock(this.record, passphrase));
  }

  /** Open with the recovery key and set a new passphrase in the same step. */
  async recover(recoveryKey: string, newPassphrase: string): Promise<void> {
    if (!this.record) throw new Error("Set up a vault passphrase first.");
    const keyring = Keyring.recover(this.record, recoveryKey);
    try {
      const record = { ...this.record, ...(await keyring.wrapPassphrase(newPassphrase)) };
      await this.opts.request("/keys", { method: "PUT", body: JSON.stringify(record) });
      this.record = record;
    } catch (e) {
      keyring.lock();
      throw e;
    }
    await this.enter(keyring);
  }

  /** The private key for a device keystore (mobile biometrics). */
  deviceSecret(): string {
    return this.unlockedKeyring().deviceSecret();
  }

  async unlockWithDeviceSecret(secret: string): Promise<void> {
    if (!this.record) throw new Error("Set up a vault passphrase first.");
    await this.enter(Keyring.fromDeviceSecret(this.record, secret));
  }

  private async enter(keyring: Keyring) {
    this.keyring?.lock();
    this.keyring = keyring;
    this.state = "unlocked";
    this.emit();
    await this.refresh();
  }

  async changePassphrase(newPassphrase: string): Promise<void> {
    if (!this.record) throw new Error("Vaults are locked.");
    const record = { ...this.record, ...(await this.unlockedKeyring().wrapPassphrase(newPassphrase)) };
    await this.opts.request("/keys", { method: "PUT", body: JSON.stringify(record) });
    this.record = record;
  }

  /** Replace the recovery key. The old one stops working. */
  async renewRecoveryKey(): Promise<string> {
    if (!this.record) throw new Error("Vaults are locked.");
    const recoveryKey = newRecoveryKey();
    const record = { ...this.record, recovery_wrapped: this.unlockedKeyring().wrapRecovery(recoveryKey) };
    await this.opts.request("/keys", { method: "PUT", body: JSON.stringify(record) });
    this.record = record;
    return recoveryKey;
  }

  /** Drop the keys from memory and close every vault. */
  lock() {
    if (this.state !== "unlocked") return;
    const closing = Array.from(this.held.values());
    const keyring = this.keyring;
    this.held = new Map();
    this.order = [];
    this.keyring = null;
    this.state = this.record ? "locked" : "none";
    this.emit();
    // Let the views holding these documents unmount before they are torn down.
    setTimeout(() => {
      for (const h of closing) this.close(h);
      keyring?.lock();
    }, 0);
  }

  /** Both the passphrase and the recovery key are lost: start over, losing every vault. */
  async reset(): Promise<void> {
    await this.opts.request("/keys", { method: "DELETE" });
    this.lock();
    this.record = null;
    this.state = "none";
    this.count = 0;
    this.emit();
  }

  private close(h: Held) {
    h.stop();
    for (const c of h.open) c.destroy();
    h.index.destroy();
    for (const d of h.content.docs.values()) d.destroy();
    h.keys.wipe();
  }

  /* ------------------------------------------------------------ refresh --- */

  /**
   * Bring the open vaults in line with the server: new shares appear, removed
   * ones close, rotated keys and renamed vaults are picked up. Cheap, so call
   * it on focus and on a slow timer.
   */
  refresh(): Promise<void> {
    this.refreshing ??= this.doRefresh().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async doRefresh() {
    const keyring = this.keyring;
    const list = await this.opts.request<Summary[]>("/vaults");
    this.count = list.length;
    if (!keyring || keyring.locked || this.keyring !== keyring) {
      this.emit();
      return;
    }
    const seen = new Set<string>();
    for (const s of list) {
      seen.add(s.id);
      const h = this.held.get(s.id);
      try {
        if (!h) {
          this.held.set(s.id, this.openVault(s, keyring));
        } else {
          if (s.sealed_key !== h.summary.sealed_key) {
            const old = h.keys;
            h.keys = VaultKeys.open(s.id, s.sealed_key, keyring);
            old.wipe();
          }
          if (s.meta !== h.summary.meta) h.name = this.readName(h.keys, s);
          if (s.role !== h.summary.role) {
            // Read-only or not is fixed when a connection opens: reopen the tree.
            h.summary = s;
            this.reopenIndex(h);
          }
          h.summary = s;
        }
      } catch (e) {
        console.warn("[vault] could not open", s.id, e);
      }
    }
    for (const [id, h] of this.held) {
      if (!seen.has(id)) {
        this.held.delete(id);
        this.close(h);
      }
    }
    this.order = list.map((s) => s.id).filter((id) => this.held.has(id));
    this.emit();
  }

  private readName(keys: VaultKeys, s: Summary): string {
    try {
      const meta = JSON.parse(keys.openText("meta", s.id, s.meta)) as { name?: string };
      return typeof meta.name === "string" && meta.name.trim() ? meta.name : "Untitled vault";
    } catch {
      return "Untitled vault";
    }
  }

  private tokenFor(h: Held) {
    return async () => {
      if (h.token && h.token.until > Date.now()) return h.token.value;
      const t = await this.opts.request<{ token: string; expires_in: number }>(
        `/vaults/${h.summary.id}/room-token`,
        { method: "POST" },
      );
      h.token = { value: t.token, until: Date.now() + Math.max(0, t.expires_in - 60) * 1000 };
      return t.token;
    };
  }

  private connect(h: Held, docId: string): VaultDocConnection {
    return new VaultDocConnection({
      serverUrl: this.opts.syncUrl,
      vaultId: h.summary.id,
      docId,
      keys: () => h.keys,
      token: this.tokenFor(h),
      readOnly: h.summary.role === "viewer",
      cache: this.opts.cache,
      WebSocketPolyfill: this.opts.WebSocketPolyfill,
      onKeyChange: () => this.refresh(),
      onDenied: () => {
        h.token = null;
        void this.refresh().catch(() => undefined);
      },
    });
  }

  private openVault(s: Summary, keyring: Keyring): Held {
    const keys = VaultKeys.open(s.id, s.sealed_key, keyring);
    const h: Held = {
      summary: s,
      keys,
      name: this.readName(keys, s),
      index: null as unknown as VaultDocConnection,
      ready: false,
      pages: [],
      open: new Set(),
      token: null,
      content: { last: 0, at: 0, docs: new Map(), text: new Map() },
      stop: () => undefined,
    };
    this.watchIndex(h);
    return h;
  }

  private reopenIndex(h: Held) {
    h.stop();
    h.index.destroy();
    h.token = null;
    this.watchIndex(h);
  }

  private watchIndex(h: Held) {
    const index = this.connect(h, h.summary.id);
    h.index = index;
    const map = index.doc.getMap<Y.Map<unknown>>(PAGES);
    const read = () => {
      h.pages = readPages(h.summary.id, map);
      this.emit();
    };
    map.observeDeep(read);
    const offSynced = index.onSynced(() => {
      h.ready = true;
      read();
    });
    // The device cache is enough to show the tree before the network answers.
    void index.whenLoaded.then(() => {
      if (h.index !== index) return;
      if (map.size > 0) h.ready = true;
      read();
    });
    h.stop = () => {
      map.unobserveDeep(read);
      offSynced();
    };
  }

  /* ------------------------------------------------------------- vaults --- */

  async createVault(name: string): Promise<string> {
    const keyring = this.unlockedKeyring();
    const id = randomId();
    const keys = VaultKeys.create(id);
    try {
      await this.opts.request("/vaults", {
        method: "POST",
        body: JSON.stringify({
          id,
          meta: keys.sealText("meta", id, JSON.stringify({ name: name.trim() || "Untitled vault" })),
          sealed_key: keys.sealFor(keyring.publicKey),
        }),
      });
    } finally {
      keys.wipe();
    }
    await this.refresh();
    return id;
  }

  async renameVault(id: string, name: string): Promise<void> {
    const h = this.need(id);
    const meta = h.keys.sealText("meta", id, JSON.stringify({ name: name.trim() || "Untitled vault" }));
    await this.opts.request(`/vaults/${id}`, { method: "PATCH", body: JSON.stringify({ meta }) });
    await this.refresh();
  }

  async deleteVault(id: string): Promise<void> {
    await this.opts.request(`/vaults/${id}`, { method: "DELETE" });
    await this.refresh();
  }

  async leaveVault(id: string): Promise<void> {
    await this.opts.request(`/vaults/${id}/members/me`, { method: "DELETE" });
    await this.refresh();
  }

  /* ------------------------------------------------------------ members --- */

  private async rawDetail(id: string) {
    return this.opts.request<{
      epoch: number;
      members: { user_id: string; email: string; display_name: string; role: VaultRole; public_key: string }[];
      bytes: number;
      docs: number;
    }>(`/vaults/${id}`);
  }

  async detail(id: string): Promise<VaultDetail> {
    this.need(id);
    const d = await this.rawDetail(id);
    const mine = this.record?.public_key;
    return {
      bytes: d.bytes,
      docs: d.docs,
      members: d.members.map((m) => ({
        user_id: m.user_id,
        email: m.email,
        name: m.display_name || m.email,
        role: m.role,
        fingerprint: fingerprint(m.public_key),
        you: m.public_key === mine,
      })),
    };
  }

  /** Share the vault with another account. Its keys are sealed to that person here. */
  async invite(id: string, email: string, role: Exclude<VaultRole, "owner">): Promise<void> {
    const h = this.need(id);
    let to: { user_id: string; public_key: string };
    try {
      to = await this.opts.request(`/keys/lookup?email=${encodeURIComponent(email.trim())}`);
    } catch (e) {
      if ((e as { status?: number }).status === 404) {
        throw new Error(
          "No vault keys for that email. They need a Selfnote account on this server with a vault passphrase set.",
        );
      }
      throw e;
    }
    await this.opts.request(`/vaults/${id}/members`, {
      method: "POST",
      body: JSON.stringify({
        user_id: to.user_id,
        role,
        sealed_key: h.keys.sealFor(to.public_key),
        epoch: h.keys.epoch,
      }),
    });
    await this.refresh();
  }

  async setRole(id: string, userId: string, role: Exclude<VaultRole, "owner">): Promise<void> {
    await this.opts.request(`/vaults/${id}/members/${userId}`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    });
    await this.refresh();
  }

  /**
   * Start a new key epoch, removing `remove` in the same step. Everything
   * written from now on is sealed with a key the removed members never held.
   * What they already downloaded stays readable to them.
   */
  async rotate(id: string, remove: string[] = []): Promise<void> {
    const h = this.need(id);
    const d = await this.rawDetail(id);
    const next = h.keys.rotated();
    try {
      await this.opts.request(`/vaults/${id}/rotate`, {
        method: "POST",
        body: JSON.stringify({
          epoch: next.epoch,
          remove,
          keys: d.members
            .filter((m) => !remove.includes(m.user_id))
            .map((m) => ({ user_id: m.user_id, sealed_key: next.sealFor(m.public_key) })),
          meta: next.sealText("meta", id, JSON.stringify({ name: h.name })),
        }),
      });
    } finally {
      next.wipe();
    }
    await this.refresh();
  }

  removeMember(id: string, userId: string): Promise<void> {
    return this.rotate(id, [userId]);
  }

  /* -------------------------------------------------------------- pages --- */

  private pagesMap(h: Held) {
    return h.index.doc.getMap<Y.Map<unknown>>(PAGES);
  }

  private writable(id: string): Held {
    const h = this.need(id);
    if (h.summary.role === "viewer") throw new Error("You can only view this vault.");
    return h;
  }

  /** Create a page at the end of `parentId` (or of the vault's top level). */
  createPage(vaultId: string, parentId: string | null = null, title = "", icon: string | null = null): string {
    const h = this.writable(vaultId);
    const id = randomId();
    const siblings = h.pages.filter((p) => p.parent_id === parentId && !p.trashed);
    const position = siblings.reduce((max, p) => Math.max(max, p.position), -1) + 1;
    const now = Date.now();
    h.index.doc.transact(() => {
      const m = new Y.Map<unknown>();
      m.set("title", title);
      m.set("icon", icon);
      m.set("parent", parentId);
      m.set("position", position);
      m.set("trashed", null);
      m.set("created", now);
      m.set("updated", now);
      this.pagesMap(h).set(id, m);
    });
    return id;
  }

  updatePage(
    vaultId: string,
    pageId: string,
    patch: { title?: string; icon?: string | null; parent_id?: string | null; position?: number },
  ): void {
    const h = this.writable(vaultId);
    const m = this.pagesMap(h).get(pageId);
    if (!m) return;
    if (patch.parent_id !== undefined && patch.parent_id !== null) {
      // Into its own subtree would strand it: the tree is drawn from the roots.
      const inside = subtree(h.pages, pageId);
      if (inside.has(patch.parent_id)) throw new Error("A page cannot move inside itself.");
    }
    h.index.doc.transact(() => {
      if (patch.title !== undefined && m.get("title") !== patch.title) m.set("title", patch.title);
      if (patch.icon !== undefined && m.get("icon") !== patch.icon) m.set("icon", patch.icon);
      if (patch.parent_id !== undefined && m.get("parent") !== patch.parent_id) m.set("parent", patch.parent_id);
      if (patch.position !== undefined && m.get("position") !== patch.position) m.set("position", patch.position);
      m.set("updated", Date.now());
    });
  }

  /** Mark a page as edited now, so lists can order by recency. */
  touchPage(vaultId: string, pageId: string): void {
    const h = this.held.get(vaultId);
    if (!h || h.summary.role === "viewer") return;
    this.pagesMap(h).get(pageId)?.set("updated", Date.now());
  }

  /** Move a page and everything under it to the vault's trash. */
  trashPage(vaultId: string, pageId: string): void {
    const h = this.writable(vaultId);
    const map = this.pagesMap(h);
    const stamp = Date.now();
    h.index.doc.transact(() => {
      for (const id of subtree(h.pages, pageId)) {
        const m = map.get(id);
        if (m && m.get("trashed") == null) m.set("trashed", stamp);
      }
    });
  }

  /** Bring back a trashed page with the pages that went with it. */
  restorePage(vaultId: string, pageId: string): void {
    const h = this.writable(vaultId);
    const map = this.pagesMap(h);
    const page = h.pages.find((p) => p.id === pageId);
    if (!page?.trashed) return;
    h.index.doc.transact(() => {
      for (const id of subtree(h.pages, pageId)) {
        const m = map.get(id);
        if (m && m.get("trashed") === page.trashed_at) m.set("trashed", null);
      }
      // Its old parent may be gone or still in the trash: come back at the top.
      const parent = h.pages.find((p) => p.id === page.parent_id);
      if (page.parent_id && (!parent || (parent.trashed && parent.trashed_at !== page.trashed_at))) {
        map.get(pageId)?.set("parent", null);
      }
    });
  }

  /** Delete a page and everything under it for good, on the server too. */
  async deletePage(vaultId: string, pageId: string): Promise<void> {
    const h = this.writable(vaultId);
    const ids = Array.from(subtree(h.pages, pageId));
    for (const id of ids) {
      await this.opts.request(`/vaults/${vaultId}/docs/${id}`, { method: "DELETE" });
      await this.opts.cache?.delete(`${vaultId}/${id}`).catch(() => undefined);
    }
    const map = this.pagesMap(h);
    h.index.doc.transact(() => {
      for (const id of ids) map.delete(id);
    });
    for (const id of ids) {
      h.content.docs.get(id)?.destroy();
      h.content.docs.delete(id);
      h.content.text.delete(id);
    }
  }

  /** A live, sealed connection to a page. The caller destroys it when done. */
  openDoc(vaultId: string, pageId: string): VaultDocConnection {
    const h = this.need(vaultId);
    const conn = this.connect(h, pageId);
    h.open.add(conn);
    return conn;
  }

  /** Forget a connection the caller has destroyed. */
  releaseDoc(vaultId: string, conn: VaultDocConnection): void {
    this.held.get(vaultId)?.open.delete(conn);
  }

  /**
   * Add a page whose body already exists as a Yjs state (a page moved in from
   * the workspace, an import). Resolves once the server has it.
   */
  async addPage(
    vaultId: string,
    page: { title: string; icon?: string | null; parent_id?: string | null; state?: Uint8Array | null },
  ): Promise<string> {
    const h = this.writable(vaultId);
    const id = this.createPage(vaultId, page.parent_id ?? null, page.title, page.icon ?? null);
    if (page.state && page.state.length) {
      const conn = this.connect(h, id);
      try {
        await conn.whenLoaded;
        Y.applyUpdate(conn.doc, page.state);
        await conn.whenFlushed();
      } finally {
        conn.destroy();
      }
    }
    await h.index.whenFlushed();
    return id;
  }

  /* ---------------------------------------------------- content, search --- */

  /** Pull and open everything that changed in a vault since the last pull. */
  private async pull(h: Held): Promise<void> {
    const res = await this.opts.request<{
      docs: Record<string, { snapshot?: [number, string]; updates: [number, string][] }>;
      last: number;
    }>(`/vaults/${h.summary.id}/content?since=${h.content.last}`);
    for (const [docId, c] of Object.entries(res.docs)) {
      if (docId === h.summary.id) continue;
      let doc = h.content.docs.get(docId);
      if (!doc) h.content.docs.set(docId, (doc = new Y.Doc()));
      try {
        if (c.snapshot) Y.applyUpdate(doc, h.keys.open("snapshot", docId, base64.decode(c.snapshot[1])));
        for (const [, data] of c.updates) {
          Y.applyUpdate(doc, h.keys.open("update", docId, base64.decode(data)));
        }
      } catch (e) {
        // Do not advance the cursor past unreadable data or export an empty page.
        throw new Error("Could not read all vault updates. Refresh the vault and retry.");
      }
      h.content.text.set(docId, fragmentText(doc.getXmlFragment("document-store")));
    }
    h.content.last = res.last;
    h.content.at = Date.now();
  }

  /** A page body as a Yjs state, read from the server (moving out, export). */
  async exportStates(vaultId: string) {
    const h = this.need(vaultId);
    await this.pull(h);
    if (this.need(vaultId) !== h) throw new Error("Vault changed during export.");
    return new Map(Array.from(h.content.docs, ([id, doc]) => [id, Y.encodeStateAsUpdate(doc)]));
  }

  async docState(vaultId: string, pageId: string): Promise<Uint8Array> {
    const h = this.need(vaultId);
    await this.pull(h);
    const doc = h.content.docs.get(pageId);
    return doc ? Y.encodeStateAsUpdate(doc) : new Uint8Array();
  }

  async putObject(vault: string, page: string, kind: "file" | "history", data: Uint8Array) {
    if (data.length > 16 * 1024 * 1024 - 44) throw new Error("Vault objects must be smaller than 16 MB.");
    const id = randomId();
    const sealed = this.writable(vault).keys.seal(kind, page + "/" + id, data);
    await this.opts.request("/vaults/" + vault + "/docs/" + page + "/objects", {
      method: "POST", body: JSON.stringify({ id, kind, data: base64.encode(sealed) }),
    });
    return id;
  }

  async getObject(vault: string, page: string, kind: "file" | "history", id: string) {
    const data = await this.opts.request<string>("/vaults/" + vault + "/docs/" + page + "/objects/" + id);
    return this.need(vault).keys.open(kind, page + "/" + id, base64.decode(data));
  }

  history(vault: string, page: string) {
    this.need(vault);
    return this.opts.request<{id: string; created_at: string}[]>("/vaults/" + vault + "/docs/" + page + "/history");
  }

  async restoreCheckpoint(vault: string, page: string, id: string, live: VaultDocConnection) {
    const data = await this.getObject(vault, page, "history", id);
    const previous = new Y.Doc();
    try {
      Y.applyUpdate(previous, data);
      const blocks = previous.getXmlFragment("document-store").toArray().map((b) => {
        if (!(b instanceof Y.XmlElement || b instanceof Y.XmlText)) throw new Error("Unsupported checkpoint block.");
        return b.clone();
      });
      // Merging an old state would keep newer edits. Replace the visible
      // fragment in one shared transaction, after backing up its current state.
      const current = Y.encodeStateVector(live.doc);
      await this.putObject(vault, page, "history", Y.encodeStateAsUpdate(live.doc));
      const latest = Y.encodeStateVector(live.doc);
      if (!this.writable(vault).open.has(live) || latest.length !== current.length ||
          !current.every((byte, i) => byte === latest[i])) {
        throw new Error("The page changed while restoring. Check it and try again.");
      }
      live.doc.transact(() => {
        live.fragment.delete(0, live.fragment.length);
        live.fragment.insert(0, blocks);
      });
      await live.whenFlushed();
    } finally { previous.destroy(); }
  }

  /** The plain text of every page of a vault, by page id. */
  async texts(vaultId: string): Promise<Map<string, string>> {
    const h = this.need(vaultId);
    await this.pull(h);
    return new Map(h.content.text);
  }

  /**
   * Search titles and bodies of every unlocked vault, on this device. Bodies
   * are refetched at most every `maxAgeMs`, so typing does not hammer the API.
   */
  async search(query: string, maxAgeMs = 20_000, limit = 12): Promise<VaultSearchHit[]> {
    const q = query.trim().toLowerCase();
    if (!q || this.state !== "unlocked") return [];
    const hits: VaultSearchHit[] = [];
    for (const h of this.held.values()) {
      if (Date.now() - h.content.at > maxAgeMs) await this.pull(h).catch(() => undefined);
      const byId = new Map(h.pages.map((p) => [p.id, p]));
      for (const p of h.pages) {
        if (p.trashed) continue;
        const text = h.content.text.get(p.id) ?? "";
        const inTitle = p.title.toLowerCase().includes(q);
        const at = text.toLowerCase().indexOf(q);
        if (!inTitle && at < 0) continue;
        const up: string[] = [];
        let cur = p.parent_id ? byId.get(p.parent_id) : undefined;
        while (cur && up.length < 8) {
          up.unshift(cur.title || "Untitled");
          cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
        }
        let snippet: string | null = null;
        if (at >= 0) {
          const from = Math.max(0, at - 30);
          snippet =
            (from > 0 ? "…" : "") +
            text.slice(from, at + q.length + 50).replace(/\s+/g, " ").trim() +
            (at + q.length + 50 < text.length ? "…" : "");
        }
        hits.push({
          vaultId: h.summary.id,
          pageId: p.id,
          title: p.title || "Untitled",
          path: [h.name, ...up].join(" / "),
          snippet: inTitle ? null : snippet,
        });
      }
    }
    // Title matches first, then body matches, each in tree order.
    hits.sort((a, b) => Number(a.snippet !== null) - Number(b.snippet !== null));
    return hits.slice(0, limit);
  }

  /* ----------------------------------------------------------- v1 import --- */

  /** Open an older snapshot vault with its own password. Nothing is changed yet. */
  async readV1(id: string, password: string): Promise<V1Contents> {
    const snapshot = await this.opts.request<V1Snapshot>(`/vaults-v1/${id}`);
    return openV1Snapshot(id, snapshot, password);
  }

  /** Drop an older vault after its notes were added as pages. */
  async dropV1(id: string): Promise<void> {
    await this.opts.request(`/vaults-v1/${id}`, { method: "DELETE" });
    this.v1 = this.v1.filter((v) => v.id !== id);
    this.emit();
  }
}

/** `pageId` and every page below it, trashed or not. */
function subtree(pages: readonly VaultPage[], pageId: string): Set<string> {
  const kids = new Map<string | null, string[]>();
  for (const p of pages) {
    const list = kids.get(p.parent_id) ?? [];
    list.push(p.id);
    kids.set(p.parent_id, list);
  }
  const out = new Set<string>([pageId]);
  const stack = [pageId];
  while (stack.length) {
    for (const id of kids.get(stack.pop()!) ?? []) {
      if (!out.has(id)) {
        out.add(id);
        stack.push(id);
      }
    }
  }
  return out;
}

function readPages(vaultId: string, map: Y.Map<Y.Map<unknown>>): VaultPage[] {
  const pages: VaultPage[] = [];
  map.forEach((m, id) => {
    if (!(m instanceof Y.Map)) return;
    const num = (k: string, d: number) => (typeof m.get(k) === "number" ? (m.get(k) as number) : d);
    const str = (k: string) => (typeof m.get(k) === "string" ? (m.get(k) as string) : null);
    const trashed = typeof m.get("trashed") === "number" ? (m.get("trashed") as number) : null;
    pages.push({
      id,
      vault_id: vaultId,
      parent_id: str("parent"),
      title: str("title") ?? "",
      icon: str("icon"),
      position: num("position", 0),
      trashed: trashed !== null,
      trashed_at: trashed,
      created_at: new Date(num("created", 0)).toISOString(),
      updated_at: new Date(num("updated", 0)).toISOString(),
    });
  });
  // A parent that no longer exists (deleted on another device while this one
  // was adding a child) would hide the page: show it at the top instead.
  const byId = new Map(pages.map((p) => [p.id, p]));
  for (const p of pages) if (p.parent_id && !byId.has(p.parent_id)) p.parent_id = null;
  // Two devices moving pages into each other at once can leave a loop, which
  // no root leads to. Break it at the first page found walking up.
  for (const p of pages) {
    const seen = new Set<string>([p.id]);
    for (let cur = p; cur.parent_id; ) {
      if (seen.has(cur.parent_id)) {
        cur.parent_id = null;
        break;
      }
      seen.add(cur.parent_id);
      cur = byId.get(cur.parent_id)!;
    }
  }
  pages.sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
  return pages;
}
