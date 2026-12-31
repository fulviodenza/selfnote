/**
 * A live connection to one document of a vault.
 *
 * It has the surface the editor host already uses for ordinary pages (doc,
 * fragment, provider.awareness, status, synced), but nothing leaves the device
 * unsealed: every Yjs update, the snapshots that fold them and the presence
 * frames are sealed with the vault key first. The sync server numbers, stores
 * and relays them (server/sync/src/vault.rs has the wire format).
 */
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import * as Y from "yjs";
import { UnknownEpochError, type VaultKeys } from "./keyring";

/** Must match FRAGMENT_NAME in index.ts (kept here to avoid an import cycle). */
const FRAGMENT = "document-store";

type Status = "connecting" | "connected" | "disconnected" | "offline";

const C_HELLO = 0;
const C_UPDATE = 1;
const C_AWARENESS = 2;
const C_SNAPSHOT = 3;
const S_SNAPSHOT = 0;
const S_UPDATE = 1;
const S_AWARENESS = 2;
const S_ACK = 3;
const S_READY = 4;
const S_DENIED = 5;

/** Fold the log once a joiner had to replay this many updates... */
const COMPACT_ON_JOIN = 48;
/** ...or this many have gone by while connected. */
const COMPACT_LIVE = 256;

/**
 * Sealed storage for a document's last known state, so a vault page opens
 * without the network and keeps edits made offline. Values are ciphertext.
 */
export interface VaultCache {
  get(key: string): Promise<Uint8Array | null>;
  set(key: string, value: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface VaultDocOptions {
  /** Base WebSocket URL, the same one ordinary pages use: "wss://host/ws". */
  serverUrl: string;
  vaultId: string;
  docId: string;
  /** The vault's current keys. Read on every use, so a rotation is picked up. */
  keys: () => VaultKeys;
  /** A fresh room token for the vault. Called on every (re)connect. */
  token: () => Promise<string>;
  readOnly?: boolean;
  cache?: VaultCache | null;
  WebSocketPolyfill?: typeof WebSocket;
  /** Something arrived sealed under an epoch we have no key for: fetch the new keys. */
  onKeyChange?: () => Promise<void>;
  /** The server refused this member (removed, or no longer allowed to write). */
  onDenied?: () => void;
}

export class VaultDocConnection {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  /** The shape the editor's collaboration plugin and the presence chips read. */
  readonly provider = { awareness: this.awareness };
  readonly persistence = null;
  readonly fragment = this.doc.getXmlFragment(FRAGMENT);
  /** Resolves once the sealed cache (if any) has been applied. */
  readonly whenLoaded: Promise<void>;

  private opts: VaultDocOptions;
  private ws: WebSocket | null = null;
  private current: Status = "connecting";
  private synced = false;
  private destroyed = false;
  private cacheRead = false;
  private denied = false;
  private ready = false;
  /** Everything up to this sequence is in the doc. */
  private lastSeq = 0;
  private sinceSnapshot = 0;
  /** A frame could not be opened and was skipped: never compact over it. */
  private tainted = false;
  private stalledAt = -1;
  /** Local updates not sent yet, and those sent but not acknowledged. */
  private outbox: Uint8Array[] = [];
  private inflight = new Map<number, Uint8Array>();
  private nextTag = 1;
  private attempt = 0;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private statusCbs = new Set<(s: Status) => void>();
  private syncedCbs = new Set<(s: boolean) => void>();
  private idleCbs = new Set<() => void>();

  constructor(opts: VaultDocOptions) {
    this.opts = opts;
    this.doc.on("update", this.onDocUpdate);
    this.awareness.on("update", this.onAwareness);
    this.whenLoaded = this.load().catch(() => undefined);
    void this.whenLoaded.then(() => this.connect());
  }

  /* ------------------------------------------------------------ public --- */

  status(): Status {
    return this.current;
  }

  onStatus(cb: (s: Status) => void): () => void {
    this.statusCbs.add(cb);
    cb(this.current);
    return () => {
      this.statusCbs.delete(cb);
    };
  }

  onSynced(cb: (synced: boolean) => void): () => void {
    this.syncedCbs.add(cb);
    if (this.synced) cb(true);
    return () => {
      this.syncedCbs.delete(cb);
    };
  }

  /** True once the server's backlog has been applied at least once. */
  get isSynced(): boolean {
    return this.synced;
  }

  /** Resolves when the server has everything this device wrote. */
  whenFlushed(timeoutMs = 20_000): Promise<void> {
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        this.idleCbs.delete(check);
        resolve();
      };
      const check = () => {
        if (this.synced && this.outbox.length === 0 && this.inflight.size === 0) done();
      };
      const timer = setTimeout(() => {
        this.idleCbs.delete(check);
        reject(new Error("Could not reach the server."));
      }, timeoutMs);
      this.idleCbs.add(check);
      this.flush();
      check();
    });
  }

  goOnline() {
    if (this.destroyed || this.denied || this.ws) return;
    this.attempt = 0;
    void this.connect();
  }

  destroy() {
    if (this.destroyed) return;
    // Say goodbye and push what is left while the socket is still there.
    removeAwarenessStates(this.awareness, [this.doc.clientID], "local");
    this.flush();
    this.destroyed = true;
    for (const t of [this.flushTimer, this.saveTimer, this.retryTimer]) if (t) clearTimeout(t);
    void this.save();
    this.doc.off("update", this.onDocUpdate);
    this.awareness.off("update", this.onAwareness);
    this.statusCbs.clear();
    this.syncedCbs.clear();
    this.idleCbs.clear();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    }
    this.awareness.destroy();
    this.doc.destroy();
  }

  /* ------------------------------------------------------------- cache --- */

  private get cacheKey() {
    return `${this.opts.vaultId}/${this.opts.docId}`;
  }

  private async load() {
    const cache = this.opts.cache;
    if (!cache) return;
    const sealed = await cache.get(this.cacheKey);
    if (this.destroyed) return;
    this.cacheRead = true;
    if (!sealed) return;
    try {
      const d = decoding.createDecoder(this.opts.keys().open("cache", this.opts.docId, sealed));
      const lastSeq = decoding.readVarUint(d);
      const state = decoding.readVarUint8Array(d);
      const pending = decoding.readVarUint8Array(d);
      Y.applyUpdate(this.doc, state, this);
      this.lastSeq = lastSeq;
      if (pending.length) this.outbox.push(pending);
    } catch {
      // Sealed under keys this device no longer has, or damaged: start from the server.
      await cache.delete(this.cacheKey).catch(() => undefined);
    }
  }

  private scheduleSave() {
    if (!this.opts.cache || this.saveTimer || this.destroyed) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.save();
    }, 1500);
  }

  private async save() {
    const cache = this.opts.cache;
    // Closing a tab before get() resolves must not replace a pending offline
    // draft with a fresh empty Y.Doc. Preserve it on read failures too.
    if (!cache || !this.cacheRead) return;
    try {
      const e = encoding.createEncoder();
      encoding.writeVarUint(e, this.lastSeq);
      encoding.writeVarUint8Array(e, Y.encodeStateAsUpdate(this.doc));
      const pending = [...this.inflight.values(), ...this.outbox];
      encoding.writeVarUint8Array(e, pending.length ? Y.mergeUpdates(pending) : new Uint8Array());
      await cache.set(this.cacheKey, this.opts.keys().seal("cache", this.opts.docId, encoding.toUint8Array(e)));
    } catch {
      /* the cache is a convenience: losing a write costs a refetch */
    }
  }

  /* ----------------------------------------------------------- sending --- */

  private onDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return;
    this.scheduleSave();
    if (this.opts.readOnly) return;
    this.outbox.push(update);
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        this.flush();
      }, 80);
    }
  };

  private onAwareness = (
    change: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => {
    if (origin === this || !this.ready) return;
    const ids = change.added.concat(change.updated, change.removed);
    this.sendSealed(C_AWARENESS, null, "awareness", encodeAwarenessUpdate(this.awareness, ids));
  };

  private sendSealed(
    kind: number,
    number: number | null,
    seal: "update" | "snapshot" | "awareness",
    plain: Uint8Array,
  ): boolean {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return false;
    const e = encoding.createEncoder();
    encoding.writeVarUint(e, kind);
    if (number !== null) encoding.writeVarUint(e, number);
    encoding.writeVarUint8Array(e, this.opts.keys().seal(seal, this.opts.docId, plain));
    ws.send(encoding.toUint8Array(e));
    return true;
  }

  private flush() {
    if (!this.ready || this.opts.readOnly || this.outbox.length === 0) return;
    const merged = this.outbox.length === 1 ? this.outbox[0] : Y.mergeUpdates(this.outbox);
    this.outbox = [];
    const tag = this.nextTag++;
    this.inflight.set(tag, merged);
    this.sendSealed(C_UPDATE, tag, "update", merged);
  }

  private maybeCompact(threshold: number) {
    if (
      this.opts.readOnly ||
      !this.ready ||
      this.tainted ||
      this.inflight.size > 0 ||
      this.sinceSnapshot < threshold
    ) {
      return;
    }
    if (this.sendSealed(C_SNAPSHOT, this.lastSeq, "snapshot", Y.encodeStateAsUpdate(this.doc))) {
      this.sinceSnapshot = 0;
    }
  }

  /* -------------------------------------------------------- connection --- */

  private setStatus(s: Status) {
    if (this.current === s) return;
    this.current = s;
    for (const cb of this.statusCbs) cb(s);
  }

  private setSynced(v: boolean) {
    if (this.synced === v) return;
    this.synced = v;
    for (const cb of this.syncedCbs) cb(v);
  }

  private retry() {
    if (this.destroyed || this.denied || this.retryTimer) return;
    const wait = Math.min(15_000, 500 * 2 ** Math.min(this.attempt++, 5));
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, wait);
  }

  private async connect() {
    if (this.destroyed || this.denied || this.ws) return;
    this.setStatus("connecting");
    let token: string;
    try {
      token = await this.opts.token();
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 403 || status === 404) return this.deny();
      this.setStatus("disconnected");
      return this.retry();
    }
    if (this.destroyed || this.ws) return;
    const WS = this.opts.WebSocketPolyfill ?? WebSocket;
    const base = this.opts.serverUrl.replace(/\/+$/, "");
    const ws = new WS(
      `${base}/vault/${this.opts.vaultId}/${this.opts.docId}?token=${encodeURIComponent(token)}`,
    );
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => {
      const e = encoding.createEncoder();
      encoding.writeVarUint(e, C_HELLO);
      encoding.writeVarUint(e, this.lastSeq);
      ws.send(encoding.toUint8Array(e));
    };
    ws.onmessage = (ev: MessageEvent) => {
      if (this.ws !== ws || !(ev.data instanceof ArrayBuffer)) return;
      try {
        this.receive(new Uint8Array(ev.data));
      } catch (e) {
        console.warn("[vault] dropped a malformed frame", e);
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.ready = false;
      const others = Array.from(this.awareness.getStates().keys()).filter((id) => id !== this.doc.clientID);
      removeAwarenessStates(this.awareness, others, this);
      if (this.destroyed || this.denied) return;
      this.setStatus("disconnected");
      this.retry();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private deny() {
    this.denied = true;
    this.ready = false;
    this.setStatus("disconnected");
    this.opts.onDenied?.();
  }

  /** Drop the socket without moving forward, get the new keys, come back. */
  private stall(seq: number) {
    this.stalledAt = seq;
    const ws = this.ws;
    this.ws = null;
    this.ready = false;
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    }
    this.setStatus("connecting");
    void (this.opts.onKeyChange?.() ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => this.retry());
  }

  /** Open a sealed frame. Null when it has to be skipped or waited for. */
  private open(kind: "update" | "snapshot", seq: number, sealed: Uint8Array): Uint8Array | null {
    try {
      return this.opts.keys().open(kind, this.opts.docId, sealed);
    } catch (e) {
      if (e instanceof UnknownEpochError && this.stalledAt !== seq) {
        this.stall(seq);
        return null;
      }
      // Forged, damaged, or still unreadable after refreshing the keys. Step
      // over it, and never fold a snapshot that would bury it.
      console.warn("[vault] skipped an unreadable frame", seq);
      this.tainted = true;
      this.lastSeq = Math.max(this.lastSeq, seq);
      return null;
    }
  }

  private receive(buf: Uint8Array) {
    const d = decoding.createDecoder(buf);
    const kind = decoding.readVarUint(d);
    switch (kind) {
      case S_SNAPSHOT:
      case S_UPDATE: {
        const seq = decoding.readVarUint(d);
        const plain = this.open(kind === S_SNAPSHOT ? "snapshot" : "update", seq, decoding.readVarUint8Array(d));
        if (!plain) return;
        Y.applyUpdate(this.doc, plain, this);
        this.lastSeq = Math.max(this.lastSeq, seq);
        this.sinceSnapshot = kind === S_SNAPSHOT ? 0 : this.sinceSnapshot + 1;
        this.scheduleSave();
        if (this.ready) this.maybeCompact(COMPACT_LIVE);
        return;
      }
      case S_ACK: {
        const tag = decoding.readVarUint(d);
        const seq = decoding.readVarUint(d);
        this.inflight.delete(tag);
        this.lastSeq = Math.max(this.lastSeq, seq);
        this.sinceSnapshot++;
        this.scheduleSave();
        this.maybeCompact(COMPACT_LIVE);
        for (const cb of Array.from(this.idleCbs)) cb();
        return;
      }
      case S_READY: {
        this.lastSeq = Math.max(this.lastSeq, decoding.readVarUint(d));
        this.ready = true;
        this.attempt = 0;
        this.stalledAt = -1;
        this.setStatus("connected");
        // Anything sent on an earlier socket and never acknowledged goes again.
        // A copy the server did store is harmless: updates are idempotent.
        if (this.opts.readOnly) {
          this.inflight.clear();
          this.outbox = [];
        } else {
          for (const [tag, update] of this.inflight) this.sendSealed(C_UPDATE, tag, "update", update);
          this.flush();
        }
        if (this.awareness.getLocalState() !== null) {
          this.sendSealed(
            C_AWARENESS,
            null,
            "awareness",
            encodeAwarenessUpdate(this.awareness, [this.doc.clientID]),
          );
        }
        this.setSynced(true);
        this.maybeCompact(COMPACT_ON_JOIN);
        for (const cb of Array.from(this.idleCbs)) cb();
        return;
      }
      case S_AWARENESS: {
        try {
          const plain = this.opts.keys().open("awareness", this.opts.docId, decoding.readVarUint8Array(d));
          applyAwarenessUpdate(this.awareness, plain, this);
        } catch {
          /* a cursor we cannot read is not worth a reconnect */
        }
        return;
      }
      case S_DENIED:
        this.deny();
        return;
    }
  }
}

/** IndexedDB-backed sealed cache for the browser and the desktop shell. */
export function indexedDbVaultCache(name = "selfnote-vaults"): VaultCache {
  let db: Promise<IDBDatabase> | null = null;
  const open = () =>
    (db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("docs");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const store = (await open()).transaction("docs", mode).objectStore("docs");
    return new Promise((resolve, reject) => {
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  };
  return {
    async get(key) {
      const v = await run<unknown>("readonly", (s) => s.get(key));
      return v instanceof Uint8Array ? v : null;
    },
    async set(key, value) {
      await run("readwrite", (s) => s.put(value, key));
    },
    async delete(key) {
      await run("readwrite", (s) => s.delete(key));
    },
  };
}
