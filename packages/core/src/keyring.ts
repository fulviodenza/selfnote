/**
 * Vault keys (issue #159).
 *
 * One key pair per person, unlocked by one vault passphrase. A vault has a
 * random key per epoch; the keys travel sealed to each member's public key,
 * so nothing but public keys and ciphertext ever reaches the server.
 *
 *   passphrase --PBKDF2--> wrap key --XChaCha20-Poly1305--> private key
 *   recovery key --HKDF--> wrap key --XChaCha20-Poly1305--> private key
 *   member public key --X25519 + HKDF--> seal key --> the vault's epoch keys
 *   epoch key --XChaCha20-Poly1305--> names, the page tree, pages, presence
 *
 * Pure TypeScript on audited primitives (noble), so the same code runs in the
 * browser, in Node and under Hermes.
 */
import { xchacha20poly1305 } from "@noble/ciphers/chacha";
import { x25519 } from "@noble/curves/ed25519";
import { hkdf } from "@noble/hashes/hkdf";
import { pbkdf2Async } from "@noble/hashes/pbkdf2";
import { sha256 } from "@noble/hashes/sha2";
import { base32, base64 } from "@scure/base";

export const PASSPHRASE_MIN = 12;
const PBKDF2_ITERATIONS = 600_000;
const NONCE = 24;
const TAG = 16;

export const randomBytes = (length: number): Uint8Array =>
  crypto.getRandomValues(new Uint8Array(length));
const utf8 = (value: string) => new TextEncoder().encode(value);

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** A v4 UUID from the platform's secure random source (Hermes has no randomUUID). */
export function randomId(): string {
  const b = randomBytes(16);
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** nonce || ciphertext || tag */
function box(key: Uint8Array, plain: Uint8Array, aad: string): Uint8Array {
  const nonce = randomBytes(NONCE);
  return concat(nonce, xchacha20poly1305(key, nonce, utf8(aad)).encrypt(plain));
}

function unbox(key: Uint8Array, boxed: Uint8Array, aad: string): Uint8Array {
  if (boxed.length < NONCE + TAG) throw new Error("Damaged data.");
  return xchacha20poly1305(key, boxed.subarray(0, NONCE), utf8(aad)).decrypt(boxed.subarray(NONCE));
}

/** The slow step: a 256-bit key from the passphrase. */
export async function passphraseKey(
  passphrase: string,
  salt: Uint8Array,
  /** Off only for the v1 vaults, which hashed the password as typed. */
  normalize = true,
): Promise<Uint8Array> {
  const raw = utf8(normalize ? passphrase.normalize("NFKC") : passphrase);
  try {
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const key = await crypto.subtle.importKey("raw", raw, "PBKDF2", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(salt), iterations: PBKDF2_ITERATIONS },
        key,
        256,
      );
      return new Uint8Array(bits);
    }
    // Hermes has secure random bytes but no SubtleCrypto.
    return await pbkdf2Async(sha256, raw, salt, { c: PBKDF2_ITERATIONS, dkLen: 32 });
  } finally {
    raw.fill(0);
  }
}

/* ------------------------------------------------------- recovery key --- */

/** 160 random bits, shown as eight groups of four base32 characters. */
export function newRecoveryKey(): string {
  return formatRecoveryKey(base32.encode(randomBytes(20)));
}

function formatRecoveryKey(raw: string): string {
  return raw.replace(/=+$/, "").match(/.{1,4}/g)!.join("-");
}

function recoveryBytes(key: string): Uint8Array {
  // Typed back from paper: accept any case, spaces or dashes, and the
  // look-alikes base32 leaves out (0 for O, 1 for I, 8 for B).
  const clean = key
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/0/g, "O")
    .replace(/1/g, "I")
    .replace(/8/g, "B");
  let bytes: Uint8Array;
  try {
    bytes = base32.decode(clean);
  } catch {
    throw new Error("That is not a recovery key.");
  }
  if (bytes.length !== 20) throw new Error("That is not a recovery key.");
  return bytes;
}

/** Salted with the public key, so it survives a passphrase change (which takes a new salt). */
function recoveryWrapKey(key: string, publicKey: Uint8Array): Uint8Array {
  return hkdf(sha256, recoveryBytes(key), publicKey, utf8("selfnote:keyring:v1:recovery"), 32);
}

/* ------------------------------------------------------------ keyring --- */

/** What the server stores for a person. All base64. */
export interface KeyringRecord {
  public_key: string;
  salt: string;
  wrapped_private: string;
  recovery_wrapped: string;
}

const AAD_PASS = "selfnote:keyring:v1:passphrase";
const AAD_RECOVERY = "selfnote:keyring:v1:recovery";

function checkPassphrase(passphrase: string) {
  if (passphrase.length < PASSPHRASE_MIN) {
    throw new Error(`Use at least ${PASSPHRASE_MIN} characters.`);
  }
}

/** An unlocked key pair. Holds the private key in memory until `lock()`. */
export class Keyring {
  private secret: Uint8Array | null;
  readonly publicKey: Uint8Array;

  private constructor(secret: Uint8Array) {
    this.secret = secret;
    this.publicKey = x25519.getPublicKey(secret);
  }

  /** A new key pair, with the record to store and the recovery key to show once. */
  static async create(
    passphrase: string,
  ): Promise<{ keyring: Keyring; record: KeyringRecord; recoveryKey: string }> {
    checkPassphrase(passphrase);
    const keyring = new Keyring(x25519.utils.randomPrivateKey());
    const recoveryKey = newRecoveryKey();
    const record: KeyringRecord = {
      public_key: base64.encode(keyring.publicKey),
      ...(await keyring.wrapPassphrase(passphrase)),
      recovery_wrapped: keyring.wrapRecovery(recoveryKey),
    };
    return { keyring, record, recoveryKey };
  }

  static async unlock(record: KeyringRecord, passphrase: string): Promise<Keyring> {
    const wrap = await passphraseKey(passphrase, base64.decode(record.salt));
    try {
      return Keyring.open(record, wrap, record.wrapped_private, AAD_PASS, "Wrong passphrase.");
    } finally {
      wrap.fill(0);
    }
  }

  static recover(record: KeyringRecord, recoveryKey: string): Keyring {
    const wrap = recoveryWrapKey(recoveryKey, base64.decode(record.public_key));
    try {
      return Keyring.open(record, wrap, record.recovery_wrapped, AAD_RECOVERY, "Wrong recovery key.");
    } finally {
      wrap.fill(0);
    }
  }

  /** From the raw private key a device kept behind its own lock (biometrics). */
  static fromDeviceSecret(record: KeyringRecord, secret: string): Keyring {
    const keyring = new Keyring(base64.decode(secret));
    if (!equal(keyring.publicKey, base64.decode(record.public_key))) {
      keyring.lock();
      throw new Error("This device's saved key no longer matches the account.");
    }
    return keyring;
  }

  private static open(
    record: KeyringRecord,
    wrap: Uint8Array,
    wrapped: string,
    aad: string,
    wrong: string,
  ): Keyring {
    let secret: Uint8Array;
    try {
      secret = unbox(wrap, base64.decode(wrapped), aad);
    } catch {
      throw new Error(wrong);
    }
    const keyring = new Keyring(secret);
    // The record names the public key every vault key is sealed to. A private
    // key that does not match it would open nothing.
    if (!equal(keyring.publicKey, base64.decode(record.public_key))) {
      keyring.lock();
      throw new Error(wrong);
    }
    return keyring;
  }

  private need(): Uint8Array {
    if (!this.secret) throw new Error("Vaults are locked.");
    return this.secret;
  }

  /** The private key wrapped under a (new) passphrase, with the salt it took. */
  async wrapPassphrase(passphrase: string): Promise<Pick<KeyringRecord, "salt" | "wrapped_private">> {
    checkPassphrase(passphrase);
    const secret = this.need();
    const salt = randomBytes(16);
    const wrap = await passphraseKey(passphrase, salt);
    try {
      return { salt: base64.encode(salt), wrapped_private: base64.encode(box(wrap, secret, AAD_PASS)) };
    } finally {
      wrap.fill(0);
    }
  }

  /** The private key wrapped under a (new) recovery key. */
  wrapRecovery(recoveryKey: string): string {
    const wrap = recoveryWrapKey(recoveryKey, this.publicKey);
    try {
      return base64.encode(box(wrap, this.need(), AAD_RECOVERY));
    } finally {
      wrap.fill(0);
    }
  }

  /** The raw private key, for a device keystore. Treat as the passphrase. */
  deviceSecret(): string {
    return base64.encode(this.need());
  }

  /** Open something sealed to this key pair with `sealTo`. */
  openSealed(sealed: Uint8Array, aad: string): Uint8Array {
    if (sealed.length < 32 + NONCE + TAG) throw new Error("Damaged data.");
    const ephemeral = sealed.subarray(0, 32);
    const key = sealKey(x25519.getSharedSecret(this.need(), ephemeral), ephemeral, this.publicKey);
    try {
      return unbox(key, sealed.subarray(32), aad);
    } finally {
      key.fill(0);
    }
  }

  get locked(): boolean {
    return this.secret === null;
  }

  lock() {
    this.secret?.fill(0);
    this.secret = null;
  }
}

function sealKey(shared: Uint8Array, ephemeral: Uint8Array, recipient: Uint8Array): Uint8Array {
  try {
    return hkdf(sha256, shared, concat(ephemeral, recipient), utf8("selfnote:seal:v1"), 32);
  } finally {
    shared.fill(0);
  }
}

/** Seal bytes to a public key: ephemeral key || nonce || ciphertext. */
export function sealTo(recipient: Uint8Array, plain: Uint8Array, aad: string): Uint8Array {
  if (recipient.length !== 32) throw new Error("Invalid public key.");
  const secret = x25519.utils.randomPrivateKey();
  const ephemeral = x25519.getPublicKey(secret);
  const key = sealKey(x25519.getSharedSecret(secret, recipient), ephemeral, recipient);
  try {
    return concat(ephemeral, box(key, plain, aad));
  } finally {
    secret.fill(0);
    key.fill(0);
  }
}

/** A short, comparable form of a public key: "4F2A 91C7 0BD3 66E1". */
export function fingerprint(publicKey: Uint8Array | string): string {
  const bytes = typeof publicKey === "string" ? base64.decode(publicKey) : publicKey;
  const hex = Array.from(sha256(bytes).subarray(0, 8), (b) => b.toString(16).padStart(2, "0"));
  return hex.join("").toUpperCase().match(/.{4}/g)!.join(" ");
}

/* --------------------------------------------------------- vault keys --- */

/** What a sealed value is, bound into its authentication so it cannot be replayed as another kind. */
export type SealKind = "meta" | "update" | "snapshot" | "awareness" | "cache" | "file" | "history";

/**
 * The keys of one vault: one per epoch, the highest being the one new writes
 * use. Older ones stay so everything sealed before a rotation still opens.
 */
export class VaultKeys {
  readonly vaultId: string;
  private keys: Map<number, Uint8Array>;
  readonly epoch: number;

  private constructor(vaultId: string, keys: Map<number, Uint8Array>) {
    this.vaultId = vaultId;
    this.keys = keys;
    this.epoch = Math.max(...keys.keys());
  }

  static create(vaultId: string): VaultKeys {
    return new VaultKeys(vaultId, new Map([[1, randomBytes(32)]]));
  }

  /** The same keys plus a fresh one for the next epoch. */
  rotated(): VaultKeys {
    const keys = new Map<number, Uint8Array>(Array.from(this.keys, ([e, k]) => [e, k.slice()] as const));
    keys.set(this.epoch + 1, randomBytes(32));
    return new VaultKeys(this.vaultId, keys);
  }

  private static bundleAad(vaultId: string) {
    return `selfnote:vault-keys:v1:${vaultId}`;
  }

  /** Every epoch key, sealed to one member. */
  sealFor(recipient: Uint8Array | string): string {
    const to = typeof recipient === "string" ? base64.decode(recipient) : recipient;
    const body = utf8(
      JSON.stringify({
        v: 1,
        keys: Object.fromEntries(Array.from(this.keys, ([e, k]) => [e, base64.encode(k)])),
      }),
    );
    try {
      return base64.encode(sealTo(to, body, VaultKeys.bundleAad(this.vaultId)));
    } finally {
      body.fill(0);
    }
  }

  static open(vaultId: string, sealed: string, keyring: Keyring): VaultKeys {
    const body = keyring.openSealed(base64.decode(sealed), VaultKeys.bundleAad(vaultId));
    try {
      const parsed = JSON.parse(new TextDecoder().decode(body)) as { keys?: Record<string, string> };
      const keys = new Map<number, Uint8Array>();
      for (const [epoch, key] of Object.entries(parsed.keys ?? {})) {
        const n = Number(epoch);
        const bytes = base64.decode(key);
        if (!Number.isInteger(n) || n < 1 || bytes.length !== 32) throw new Error("Damaged vault key.");
        keys.set(n, bytes);
      }
      if (keys.size === 0) throw new Error("Damaged vault key.");
      return new VaultKeys(vaultId, keys);
    } finally {
      body.fill(0);
    }
  }

  private aad(kind: SealKind, scope: string, epoch: number) {
    return `selfnote:vault:v2:${this.vaultId}:${scope}:${kind}:${epoch}`;
  }

  /** epoch (4 bytes, big endian) || nonce || ciphertext, under the current key. */
  seal(kind: SealKind, scope: string, plain: Uint8Array): Uint8Array {
    const head = new Uint8Array(4);
    new DataView(head.buffer).setUint32(0, this.epoch);
    return concat(head, box(this.keys.get(this.epoch)!, plain, this.aad(kind, scope, this.epoch)));
  }

  open(kind: SealKind, scope: string, sealed: Uint8Array): Uint8Array {
    if (sealed.length < 4 + NONCE + TAG) throw new Error("Damaged data.");
    const epoch = new DataView(sealed.buffer, sealed.byteOffset, 4).getUint32(0);
    const key = this.keys.get(epoch);
    if (!key) throw new UnknownEpochError(epoch);
    return unbox(key, sealed.subarray(4), this.aad(kind, scope, epoch));
  }

  sealText(kind: SealKind, scope: string, text: string): string {
    return base64.encode(this.seal(kind, scope, utf8(text)));
  }

  openText(kind: SealKind, scope: string, sealed: string): string {
    return new TextDecoder().decode(this.open(kind, scope, base64.decode(sealed)));
  }

  wipe() {
    for (const k of this.keys.values()) k.fill(0);
    this.keys.clear();
  }
}

/** Sealed under an epoch this device has no key for yet: the vault key was rotated. */
export class UnknownEpochError extends Error {
  readonly epoch: number;
  constructor(epoch: number) {
    super("This vault's key changed.");
    this.epoch = epoch;
  }
}
