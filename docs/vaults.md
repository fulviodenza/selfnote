# Vaults

A vault is a page tree that only its members can read. Names, titles, the
shape of the tree and every page body are encrypted on the device before they
sync. The server stores and relays bytes it cannot open.

This page is the protocol and its limits. The user guide comes with the
clients (issue #159).

## Keys

- **One vault passphrase per person.** It is not the login password, which the
  server sees. PBKDF2-HMAC-SHA256 (600,000 iterations, a random 16-byte salt)
  turns it into a key that unwraps the person's X25519 private key.
- The wrapped private key and the public key live on the server (`user_keys`),
  so a new device needs only the passphrase.
- **A recovery key** (160 random bits, shown once as eight groups of four
  letters) wraps the same private key a second time. Changing the passphrase
  or the recovery key rewraps one small value and touches no content. Lose
  both and the vaults are gone: nobody can reset them.
- **Each vault has a random 256-bit key per epoch.** The keys are sealed to
  every member's public key (ephemeral X25519, HKDF-SHA256,
  XChaCha20-Poly1305). Inviting someone seals the keys to their public key.
  No password travels between people.
- **Removing a member starts a new epoch** in the same transaction that drops
  them: a fresh key sealed to everyone who stays, older keys kept beside it so
  earlier content still opens. A removed member keeps what their device
  already downloaded. That cannot be recalled.

## Content

- Everything is sealed with XChaCha20-Poly1305 under the current epoch key,
  with a fresh random 24-byte nonce. The associated data binds the vault, the
  document, the kind of value (update, snapshot, presence, name, cache) and
  the epoch, so a value cannot be replayed as something else.
- The tree (titles, icons, parents, order, trash) is one Yjs document per
  vault. Each page body is its own Yjs document, the same shape as an ordinary
  page, so the same editor edits both.
- The sync server cannot merge ciphertext. A vault room
  (`/ws/vault/:vault/:doc`) is an ordered log: a client says the last sequence
  it has, receives the rest, and appends sealed updates that the server
  numbers, stores and relays. Clients fold the log into a sealed snapshot now
  and then and the server prunes what it covers. Concurrent and offline edits
  merge on the devices, as for ordinary pages.
- A device may keep a sealed copy of a document (IndexedDB on web and desktop)
  so a page opens without the network. No plaintext is written to disk.

## What the server sees

Account identities, who is a member of which vault and with which role, how
many documents a vault has, their sizes, and when they change. It never sees
a passphrase, a key, a vault name, a page title, the tree, or any content.

Roles (owner, editor, viewer) are enforced by the server on writes. Every
append is checked against the member list in the same statement, so a viewer
or a removed member cannot write even with a live connection. Integration
tokens (MCP, scripts) have no vault access at all.

## What vaults do not do

Because the server cannot read them, vault pages take no part in Assist and
note AI actions, public share links, MCP, the calendar feed, or the
server-side Tasks view, Graph and search. Search over unlocked vaults runs on
the device.

## Limits of the design

- It relies on the client code you run. A compromised web host could serve
  JavaScript that leaks the passphrase. The desktop and mobile apps ship their
  code with the app.
- The server hands out public keys. A malicious server could substitute its
  own when a member is invited. Members can compare the short key fingerprint
  shown in the app over another channel to rule that out.
- A malicious server can withhold or replay whole sealed updates. It cannot
  forge or read them. Yjs updates are idempotent, so a replay changes nothing.
- Keys are held in memory while unlocked. Locking drops them; it cannot
  guarantee the runtime erased every copy.
- No independent security review has been done.

## Checks

`node tools/smoketest/vaults.mjs` (Node 24) against a disposable API, sync
server and Postgres: keys, a second device, live edits both ways, viewer and
non-member refusals, compaction, removal with rotation, the device cache,
search, recovery, and that no secret appears in any request or socket frame.

    API_URL=http://127.0.0.1:4445 SYNC_URL=ws://127.0.0.1:4444 node tools/smoketest/vaults.mjs
