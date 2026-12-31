/**
 * The first vaults (PR #158) were one encrypted JSON snapshot per vault, opened
 * with a password of its own. This is the read side only, kept for the import
 * into a vault tree: the server serves those rows under /vaults-v1.
 */
import { xchacha20poly1305 } from "@noble/ciphers/chacha";
import { base64 } from "@scure/base";
import { passphraseKey } from "./keyring";

export interface V1Snapshot {
  revision: number;
  salt: string;
  ciphertext: string;
}

export interface V1Contents {
  name: string;
  notes: { title: string; body: string }[];
}

export async function openV1Snapshot(id: string, snapshot: V1Snapshot, password: string): Promise<V1Contents> {
  const key = await passphraseKey(password, base64.decode(snapshot.salt), false);
  const bytes = base64.decode(snapshot.ciphertext);
  const aad = new TextEncoder().encode(`selfnote:vault:v1:${id}:${snapshot.revision}`);
  let plain: Uint8Array;
  try {
    plain = xchacha20poly1305(key, bytes.subarray(0, 24), aad).decrypt(bytes.subarray(24));
  } catch {
    throw new Error("Wrong password for this older vault.");
  } finally {
    key.fill(0);
  }
  try {
    const data = JSON.parse(new TextDecoder().decode(plain)) as V1Contents;
    if (
      typeof data.name !== "string" ||
      !Array.isArray(data.notes) ||
      !data.notes.every((n) => typeof n.title === "string" && typeof n.body === "string")
    ) {
      throw new Error("This older vault is damaged.");
    }
    return data;
  } finally {
    plain.fill(0);
  }
}
