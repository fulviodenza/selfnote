import { xchacha20poly1305 } from "@noble/ciphers/chacha";
import { pbkdf2Async } from "@noble/hashes/pbkdf2";
import { sha256 } from "@noble/hashes/sha2";
import { base64, hex } from "@scure/base";

export interface VaultSummary {
  id: string;
  owner: string;
  owned: boolean;
  revision: number;
}
interface Snapshot {
  revision: number;
  salt: string;
  ciphertext: string;
  members: string[];
}
export interface VaultNote { title: string; body: string }
interface Contents { name: string; notes: VaultNote[] }
type Request = <T>(path: string, options?: RequestInit) => Promise<T>;

const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const encode = (value: string) => new TextEncoder().encode(value);
const iterations = 600_000;

function uuid() {
  const b = random(16);
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return hex.encode(b).replace(/^(........)(....)(....)(....)(.*)$/, "$1-$2-$3-$4-$5");
}

async function derive(password: string, salt: string) {
  if (password.length < 12) throw new Error("Use at least 12 characters.");
  const bytes = base64.decode(salt);
  if (bytes.length !== 16) throw new Error("Invalid vault salt.");
  const raw = encode(password);
  try {
    if (crypto.subtle) {
      const key = await crypto.subtle.importKey("raw", raw, "PBKDF2", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(bytes), iterations }, key, 256,
      );
      return new Uint8Array(bits);
    }
    // Hermes has secure random bytes but no SubtleCrypto.
    return await pbkdf2Async(sha256, raw, bytes, { c: iterations, dkLen: 32 });
  } finally {
    raw.fill(0);
  }
}

function aad(id: string, revision: number) {
  return encode(`selfnote:vault:v1:${id}:${revision}`);
}

function seal(id: string, revision: number, salt: string, key: Uint8Array, data: Contents) {
  const plain = encode(JSON.stringify(data));
  if (plain.length > 1_100_000) throw new Error("Vault exceeds the 1.1 MB limit.");
  const nonce = random(24);
  const bytes = new Uint8Array(24 + plain.length + 16);
  bytes.set(nonce);
  bytes.set(xchacha20poly1305(key, nonce, aad(id, revision)).encrypt(plain), 24);
  plain.fill(0);
  return { id, revision, salt, ciphertext: base64.encode(bytes) };
}

function unseal(id: string, snapshot: Snapshot, key: Uint8Array): Contents {
  const bytes = base64.decode(snapshot.ciphertext);
  const plain = xchacha20poly1305(key, bytes.subarray(0, 24), aad(id, snapshot.revision))
    .decrypt(bytes.subarray(24));
  try {
    const data = JSON.parse(new TextDecoder().decode(plain));
    if (typeof data.name !== "string" || !Array.isArray(data.notes) ||
        !data.notes.every((n: VaultNote) => typeof n.title === "string" && typeof n.body === "string")) {
      throw new Error("Invalid vault data.");
    }
    return data;
  } finally {
    plain.fill(0);
  }
}

export const vaultLabel = (v: VaultSummary) =>
  (v.owned ? "Personal" : v.owner) + " · " + v.id.slice(0, 8);

export class VaultSession {
  private key?: Uint8Array;
  private salt = "";
  private generation = 0;
  private request: Request;
  current?: VaultSummary;
  contents?: Contents;
  members: string[] = [];
  dirty = false;

  constructor(request: Request) {
    this.request = request;
  }

  list() {
    return this.request<VaultSummary[]>("/vaults");
  }

  lock() {
    this.generation++;
    this.key?.fill(0);
    this.key = undefined;
    this.contents = undefined;
    this.current = undefined;
    this.members = [];
    this.dirty = false;
  }

  async open(password: string, existing?: VaultSummary, name = "") {
    this.lock();
    const generation = this.generation;
    const id = existing?.id ?? uuid();
    const snapshot = existing ? await this.request<Snapshot>("/vaults/" + id) : undefined;
    const salt = snapshot?.salt ?? base64.encode(random(16));
    const key = await derive(password, salt);
    try {
      if (generation !== this.generation) return;
      let contents: Contents;
      if (snapshot) {
        try {
          contents = unseal(id, snapshot, key);
        } catch {
          throw new Error("Wrong password or damaged vault.");
        }
      } else {
        contents = { name: name.trim() || "My vault", notes: [] };
        await this.request("/vaults", { method: "POST", body: JSON.stringify(seal(id, 1, salt, key, contents)) });
      }
      if (generation !== this.generation) return;
      this.key = key;
      this.salt = salt;
      this.current = { id, owner: existing?.owner ?? "", owned: existing?.owned ?? true, revision: snapshot?.revision ?? 1 };
      this.contents = contents;
      this.members = snapshot?.members ?? [];
    } finally {
      if (this.key !== key) key.fill(0);
    }
  }

  // Never replace edits made while a read was in flight.
  async refresh() {
    const current = this.current;
    if (!current || this.dirty || !this.key) return false;
    const vaults = await this.list();
    if (this.current !== current || this.dirty) return false;
    const latest = vaults.find((v) => v.id === current.id);
    if (!latest) {
      this.lock();
      throw new Error("Vault access was removed.");
    }
    if (latest.revision <= current.revision) return false;
    const next = await this.request<Snapshot>("/vaults/" + current.id);
    if (this.current !== current || this.dirty || next.revision <= current.revision) return false;
    if (next.salt !== this.salt) {
      this.lock();
      throw new Error("The vault password changed. Unlock with the new password.");
    }
    this.contents = unseal(current.id, next, this.key);
    current.revision = next.revision;
    this.members = next.members;
    return true;
  }

  async invite(email: string) {
    const current = this.current;
    if (!current?.owned) throw new Error("Only the owner can invite members.");
    await this.request("/vaults/" + current.id + "/members", {
      method: "POST", body: JSON.stringify({ email: email.trim() }),
    });
    if (this.current === current) this.members.push(email.trim());
  }

  async save(rotation?: { remove: string; password: string }) {
    const current = this.current;
    if (!current || !this.contents || !this.key) throw new Error("Vault is locked.");
    const { id } = current;
    const revision = current.revision + 1;
    if (rotation) {
      const check = await derive(rotation.password, this.salt);
      const same = check.every((byte, i) => byte === this.key?.[i]);
      check.fill(0);
      if (same) throw new Error("Choose a different password for the remaining members.");
    }
    const salt = rotation ? base64.encode(random(16)) : this.salt;
    const key = rotation ? await derive(rotation.password, salt) : this.key;
    try {
      if (current !== this.current) return;
      const envelope = seal(id, revision, salt, key, this.contents);
      await this.request("/vaults/" + id, {
        method: "PUT", body: JSON.stringify({ ...envelope, remove: rotation?.remove }),
      });
      if (current !== this.current) return;
      if (rotation) {
        this.key.fill(0);
        this.key = key;
        this.salt = salt;
        this.members = this.members.filter((m) => m !== rotation.remove);
      }
      current.revision = revision;
      this.dirty = false;
    } finally {
      if (this.key !== key) key.fill(0);
    }
  }
}

export function vaultError(e: unknown) {
  const status = (e as { status?: number }).status;
  if (status === 409) return "Another device saved changes. Copy your edits before locking and reopening.";
  if (status === 404) return "Vault or user unavailable, or already a member.";
  if (status === 403) return "You no longer have permission for this action.";
  if (status) return "Vault request failed. Check your connection and try again.";
  return e instanceof Error ? e.message : "Could not access the vault.";
}

// Shared interaction state for the web dialog and the mobile screen.
export class VaultPanel {
  session: VaultSession;
  vaults: VaultSummary[] = [];
  selected?: VaultSummary;
  password = "";
  confirmation = "";
  name = "";
  email = "";
  remove = "";
  index = 0;
  busy = false;
  error = "";
  render: () => void;

  constructor(request: Request, render: () => void) {
    this.session = new VaultSession(request);
    this.render = render;
  }

  watch() {
    let checking = false;
    const timer = setInterval(async () => {
      if (this.busy || checking || this.remove || !this.session.current || this.session.dirty) return;
      checking = true;
      try {
        if (await this.session.refresh()) {
          this.index = 0;
          this.render();
        }
      } catch (e) {
        if (!this.session.current) this.clear();
        this.error = vaultError(e);
        this.render();
      } finally {
        checking = false;
      }
    }, 15000);
    return () => { clearInterval(timer); this.clear(); };
  }

  get note() { return this.session.contents?.notes[this.index]; }

  async run(action: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.error = "";
    this.render();
    try {
      await action();
    } catch (e) {
      this.error = vaultError(e);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  clear() {
    this.session.lock();
    this.password = this.confirmation = this.email = this.name = this.remove = this.error = "";
    this.index = 0;
    this.selected = undefined;
  }

  reload = () => this.run(async () => {
    this.clear();
    this.vaults = await this.session.list();
  });

  select(v?: VaultSummary) {
    this.clear();
    this.selected = v;
    this.render();
  }

  unlock = () => this.run(async () => {
    if (!this.selected && this.password !== this.confirmation) throw new Error("Passwords do not match.");
    await this.session.open(this.password, this.selected, this.name);
    this.password = this.confirmation = this.name = "";
  });

  save = () => this.run(async () => {
    if (this.remove && this.password !== this.confirmation) throw new Error("Passwords do not match.");
    await this.session.save(this.remove ? { remove: this.remove, password: this.password } : undefined);
    this.password = this.confirmation = this.remove = "";
  });

  invite = () => this.run(async () => {
    await this.session.invite(this.email);
    this.email = "";
  });

  edit(field: "title" | "body", value: string) {
    if (!this.note || this.busy) return;
    this.note[field] = value;
    this.session.dirty = true;
    this.render();
  }

  addNote() {
    if (!this.session.contents) return;
    this.index = this.session.contents.notes.push({ title: "", body: "" }) - 1;
    this.session.dirty = true;
    this.render();
  }

  deleteNote() {
    this.session.contents?.notes.splice(this.index, 1);
    this.index = Math.max(0, this.index - 1);
    this.session.dirty = true;
    this.render();
  }
}
