# Encrypted vaults (experimental)

Open **Vaults** in the sidebar on web or desktop, or **More → Vaults** on mobile.
Use HTTPS and a trusted client. Create a vault with a unique, high-entropy
password saved in your password manager. Losing it means losing access.
Selfnote cannot reset a vault password. The short identifier distinguishes
locked vaults because their names are encrypted.

- Use **New note** for plain text and **Save & sync** to upload an encrypted
  snapshot. Unlock on another device with the same account and vault password.
  The client checks for changes every 15 seconds while there are no unsaved
  edits. Concurrent writes are rejected. Keep a safe copy of your edits before
  reopening after a conflict. There is no offline queue or automatic merge.
- Choose **Lock** or close the vault to drop the in-memory session. Save first.
  Backgrounding an app does not automatically lock it.
- Owners can grant existing accounts read and write access to the whole vault.
  Send the dedicated password to each member over a separate secure channel.
  Members can copy, change or delete any note. Share only with trusted people.
- Removing a member requires a new password. The client encrypts the current
  snapshot again, and the server replaces it and removes access atomically.
  Distribute the replacement only to remaining members. Removal cannot erase
  earlier copies or data already displayed on a device.

## Scope and trust

Vaults are separate from regular workspace pages. They do not encrypt existing
pages, attachments or backups of ordinary documents. Each vault holds up to
1.1 MB of UTF-8 JSON. No vault integration with search, public links, MCP,
Assist, page history, local document storage or the live Yjs sync server.

Clients derive a 256-bit key using PBKDF2-HMAC-SHA256 (600,000 iterations,
random 16-byte salt). XChaCha20-Poly1305 authenticates the snapshot with a
fresh random 24-byte nonce and binds the format version, vault UUID and
revision as associated data. The server sees account identities, membership,
vault IDs, revisions, timestamps, salt, nonce and ciphertext length. It never
needs the password, key, vault name, note titles or note bodies.

This design relies on trusted client code, endpoints and devices. A compromised
web host can serve malicious JavaScript. The protocol does not prevent rollback
of an entire snapshot by a malicious server or guarantee memory erasure.
It has not received independent security review.

## Verification

Run the API on a disposable Postgres database with migrations enabled.
Run `node tools/smoketest/vaults.mjs` with Node 24 and optionally set `API_URL`.
The test creates two accounts and checks a second client, permissions, stale
writes, tampering, lock, invitation and removal with password rotation.
