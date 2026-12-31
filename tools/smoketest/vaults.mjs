// Vault trees, end to end: two accounts, several devices, the real shared
// client against a disposable API, sync server and Postgres.
//
//   API_URL=http://127.0.0.1:4445 SYNC_URL=ws://127.0.0.1:4444 node tools/smoketest/vaults.mjs
//
// Needs Node 24 (it imports the TypeScript sources directly). Every request
// body and every WebSocket frame is checked for the secrets used below.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// packages/core is consumed by bundlers, so its relative imports carry no
// extension. Add it for Node.
registerHooks({
  resolve(specifier, context, next) {
    const local = specifier.startsWith(".") && context.parentURL?.includes("/packages/core/src/");
    return next(local && !/\.[a-z]+$/.test(specifier) ? specifier + ".ts" : specifier, context);
  },
});
const core = "../../packages/core/src/";
const { VaultStore, fragmentText } = await import(core + "vaults.ts");
const { VaultDocConnection } = await import(core + "vaultSync.ts");
const { Keyring, VaultKeys, sealTo, fingerprint } = await import(core + "keyring.ts");
const { openV1Snapshot } = await import(core + "vaultV1.ts");
const Y = await import("../../packages/core/node_modules/yjs/dist/yjs.mjs");
const { xchacha20poly1305 } = await import("../../packages/core/node_modules/@noble/ciphers/esm/chacha.js");

const api = process.env.API_URL ?? "http://127.0.0.1:4445";
const syncUrl = (process.env.SYNC_URL ?? "ws://127.0.0.1:4444").replace(/\/+$/, "") + "/ws";

const secrets = {
  passphrase: "correct horse " + crypto.randomUUID(),
  vaultName: "Secret vault " + crypto.randomUUID(),
  title: "Private title " + crypto.randomUUID(),
  text: "Caffè 🌱 needle " + crypto.randomUUID(),
};
const leak = (bytes) => {
  const hay = Buffer.from(bytes);
  for (const [name, value] of Object.entries(secrets)) {
    assert(!hay.includes(Buffer.from(value)), `${name} left the device in the clear`);
  }
};

function client(token) {
  return async (path, opts = {}) => {
    if (opts.body) leak(opts.body);
    const r = await fetch(api + path, {
      ...opts,
      headers: { "content-type": "application/json", ...(token && { authorization: "Bearer " + token }) },
    });
    if (!r.ok) throw Object.assign(new Error(`${opts.method ?? "GET"} ${path} ${r.status}`), { status: r.status });
    return r.status === 204 ? undefined : r.json();
  };
}

/** A WebSocket that checks what it sends. */
class CheckedSocket extends WebSocket {
  send(data) {
    leak(data);
    super.send(data);
  }
}

async function account() {
  const email = crypto.randomUUID() + "@test.local";
  const { access_token } = await client()("/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password: crypto.randomUUID() }),
  });
  const request = client(access_token);
  return {
    email,
    request,
    device: (cache = null) =>
      new VaultStore({ request, syncUrl, cache, WebSocketPolyfill: CheckedSocket }),
  };
}

async function until(what, check, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) assert.fail("timed out waiting for " + what);
    await new Promise((r) => setTimeout(r, 40));
  }
}

function write(conn, text) {
  const el = new Y.XmlElement("paragraph");
  const t = new Y.XmlText();
  t.insert(0, text);
  el.insert(0, [t]);
  conn.fragment.insert(conn.fragment.length, [el]);
}
const read = (conn) => fragmentText(conn.fragment);
const live = (store, id) => store.vault(id)?.pages.filter((p) => !p.trashed) ?? [];

/* ------------------------------------------------ keys, without a server --- */
{
  const { keyring, record, recoveryKey } = await Keyring.create(secrets.passphrase);
  await assert.rejects(Keyring.create("short"), /at least 12/);
  await assert.rejects(Keyring.unlock(record, "wrong passphrase!"), /Wrong passphrase/);
  const again = await Keyring.unlock(record, secrets.passphrase);
  assert.deepEqual(again.publicKey, keyring.publicKey);
  // Typed back from paper: lower case, spaces, and 0 for O.
  const typed = recoveryKey.toLowerCase().replaceAll("-", " ").replaceAll("o", "0");
  assert.deepEqual(Keyring.recover(record, typed).publicKey, keyring.publicKey);
  assert.throws(() => Keyring.recover(record, "AAAA-BBBB"), /not a recovery key/);
  assert.match(fingerprint(keyring.publicKey), /^([0-9A-F]{4} ){3}[0-9A-F]{4}$/);

  const sealed = sealTo(keyring.publicKey, new Uint8Array([1, 2, 3]), "a");
  assert.deepEqual(keyring.openSealed(sealed, "a"), new Uint8Array([1, 2, 3]));
  assert.throws(() => keyring.openSealed(sealed, "b"));
  const other = (await Keyring.create(secrets.passphrase)).keyring;
  assert.throws(() => other.openSealed(sealed, "a"));

  const keys = VaultKeys.create("v");
  const box = keys.seal("update", "doc", new Uint8Array([9]));
  assert.deepEqual(keys.open("update", "doc", box), new Uint8Array([9]));
  assert.throws(() => keys.open("snapshot", "doc", box), "a sealed update is not a snapshot");
  assert.throws(() => keys.open("update", "other-doc", box), "nor another document's update");
  const next = keys.rotated();
  assert.equal(next.epoch, 2);
  assert.deepEqual(next.open("update", "doc", box), new Uint8Array([9]), "old epochs stay readable");
  assert.throws(() => keys.open("update", "doc", next.seal("update", "doc", new Uint8Array([9]))), /key changed/);
  const reopened = VaultKeys.open("v", next.sealFor(keyring.publicKey), keyring);
  assert.equal(reopened.epoch, 2);
  assert.throws(() => VaultKeys.open("other", next.sealFor(keyring.publicKey), keyring));
  keyring.lock();
  assert.throws(() => keyring.openSealed(sealed, "a"), /locked/);
}

/* ------------------------------------------------------- v1 snapshot read --- */
{
  // Sealed the way the first vaults did it: PBKDF2 of the raw password,
  // XChaCha20-Poly1305, the id and revision as associated data.
  const id = crypto.randomUUID();
  const password = "pässword " + crypto.randomUUID();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const key = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 600_000 }, material, 256),
  );
  const nonce = crypto.getRandomValues(new Uint8Array(24));
  const contents = { name: "Old", notes: [{ title: "T", body: "B" }] };
  const sealed = xchacha20poly1305(key, nonce, new TextEncoder().encode(`selfnote:vault:v1:${id}:3`)).encrypt(
    new TextEncoder().encode(JSON.stringify(contents)),
  );
  const snapshot = {
    revision: 3,
    salt: Buffer.from(salt).toString("base64"),
    ciphertext: Buffer.concat([nonce, sealed]).toString("base64"),
  };
  assert.deepEqual(await openV1Snapshot(id, snapshot, password), contents);
  await assert.rejects(openV1Snapshot(id, snapshot, password + "x"), /Wrong password/);
  await assert.rejects(openV1Snapshot(id, { ...snapshot, revision: 4 }, password), /Wrong password/);
}

/* ------------------------------------------------------------- one person --- */
const owner = await account();
const guest = await account();
const first = owner.device();
await first.load();
assert.equal(first.state, "none");
const recoveryKey = await first.setup(secrets.passphrase);
assert.equal(first.state, "unlocked");
await assert.rejects(owner.device().setup("another passphrase"), { status: 409 }, "the key pair is set once");

const vaultId = await first.createVault(secrets.vaultName);
assert.equal(first.vault(vaultId).name, secrets.vaultName);
assert.equal(first.vault(vaultId).role, "owner");
await until("the tree", () => first.vault(vaultId).ready);

const folder = first.createPage(vaultId, null, "Folder");
const page = first.createPage(vaultId, folder, secrets.title);
const doc1 = first.openDoc(vaultId, page);
write(doc1, secrets.text);
await doc1.whenFlushed();

const fileBytes = new TextEncoder().encode(secrets.text);
const fileId = await first.putObject(vaultId, page, "file", fileBytes);
const checkpoint = await first.putObject(vaultId, page, "history", Y.encodeStateAsUpdate(doc1.doc));
assert.equal((await first.history(vaultId, page))[0].id, checkpoint);
await assert.rejects(first.getObject(vaultId, page, "history", fileId));
await assert.rejects(first.getObject(vaultId, folder, "file", fileId), { status: 404 });
write(doc1, "temporary text");
await doc1.whenFlushed();
await first.restoreCheckpoint(vaultId, page, checkpoint, doc1);
assert(!read(doc1).includes("temporary text"));
assert(read(doc1).includes(secrets.text));
assert.equal((await first.history(vaultId, page)).length, 2);

// A second device of the same person.
const second = owner.device();
await second.load();
assert.equal(second.state, "locked");
assert.equal(second.count, 1);
assert.deepEqual(second.vaults, [], "nothing is readable while locked");
await assert.rejects(second.unlock("not the passphrase"), /Wrong passphrase/);
await second.unlock(secrets.passphrase);
assert.equal(second.vault(vaultId).name, secrets.vaultName);
await until("the tree on the second device", () => live(second, vaultId).length === 2);
const seen = live(second, vaultId).find((p) => p.id === page);
assert.equal(seen.title, secrets.title);
assert.equal(seen.parent_id, folder);
const doc2 = second.openDoc(vaultId, page);
await until("the page on the second device", () => read(doc2).includes(secrets.text));

// Live, both ways, and concurrent edits merge.
write(doc2, "from the second device");
write(doc1, "from the first device");
await until("edits to merge", () =>
  [doc1, doc2].every((d) => read(d).includes("from the first device") && read(d).includes("from the second device")),
);
assert.equal(read(doc1), read(doc2));
second.updatePage(vaultId, page, { title: secrets.title + " renamed" });
await until("the rename", () => live(first, vaultId).find((p) => p.id === page).title.endsWith("renamed"));

/* ------------------------------------------------------ who may not look --- */
const path = "/vaults/" + vaultId;
for (const p of [path, path + "/content"]) {
  await assert.rejects(guest.request(p), { status: 404 });
  await assert.rejects(client()(p), { status: 401 });
}
await assert.rejects(guest.request(path + "/room-token", { method: "POST" }), { status: 404 });
const pat = await owner.request("/auth/tokens", { method: "POST", body: JSON.stringify({ name: "test" }) });
await assert.rejects(client(pat.token)(path), { status: 403 }, "integration tokens have no vault access");
await assert.rejects(client(pat.token)("/keys"), { status: 403 });

const socket = (token, doc = page) =>
  new Promise((resolve) => {
    const ws = new WebSocket(`${syncUrl}/vault/${vaultId}/${doc}?token=${encodeURIComponent(token)}`);
    ws.binaryType = "arraybuffer";
    const frames = [];
    ws.onmessage = (e) => frames.push(new Uint8Array(e.data));
    ws.onopen = () => resolve({ ws, frames, ok: true });
    ws.onerror = () => resolve({ ws, frames, ok: false });
  });
assert.equal((await socket("nonsense")).ok, false, "a vault room needs a real token");
// An ordinary page token is not a vault token, and a vault token opens no other vault.
const otherVault = await first.createVault("Another");
const otherToken = (await owner.request(`/vaults/${otherVault}/room-token`, { method: "POST" })).token;
assert.equal((await socket(otherToken)).ok, false);

// Nothing the server holds contains a secret.
const stored = JSON.stringify([
  await owner.request("/vaults"),
  await owner.request(path),
  await owner.request(path + "/content"),
  await owner.request("/keys"),
]);
leak(stored);
assert(stored.length > 500);

/* ---------------------------------------------------------------- sharing --- */
await assert.rejects(first.invite(vaultId, guest.email, "viewer"), /No vault keys/);
const theirs = guest.device();
await theirs.load();
await theirs.setup("guest passphrase " + crypto.randomUUID());
assert.deepEqual(theirs.vaults, []);
await first.invite(vaultId, guest.email, "viewer");
await assert.rejects(first.invite(vaultId, guest.email, "viewer"), { status: 409 });
await theirs.refresh();
assert.equal(theirs.vault(vaultId).name, secrets.vaultName, "no password changed hands");
assert.equal(theirs.vault(vaultId).role, "viewer");
assert.equal(first.vault(vaultId).members, 2);
const detail = await first.detail(vaultId);
assert.deepEqual(
  detail.members.map((m) => [m.email, m.role, m.you]),
  [
    [owner.email, "owner", true],
    [guest.email, "viewer", false],
  ],
);
assert.equal(detail.members[1].fingerprint, theirs.fingerprint);
await until("the shared tree", () => live(theirs, vaultId).length === 2);
const doc3 = theirs.openDoc(vaultId, page);
await until("the shared page", () => read(doc3).includes(secrets.text));

assert.deepEqual(await theirs.getObject(vaultId, page, "file", fileId), fileBytes);
await assert.rejects(theirs.putObject(vaultId, page, "file", fileBytes), /only view/);
// A viewer cannot write: not through the client, and not past it.
assert.throws(() => theirs.createPage(vaultId), /only view/);
await assert.rejects(theirs.invite(vaultId, owner.email, "editor"), { status: 403 });
await assert.rejects(theirs.rotate(vaultId), { status: 403 });
await assert.rejects(guest.request(`${path}/docs/${page}`, { method: "DELETE" }), { status: 403 });
{
  const token = (await guest.request(path + "/room-token", { method: "POST" })).token;
  const { ws, frames, ok } = await socket(token);
  assert(ok);
  ws.send(new Uint8Array([0, 0])); // hello, since 0
  await until("the backlog", () => frames.some((f) => f[0] === 4));
  ws.send(new Uint8Array([1, 1, 3, 1, 2, 3])); // update, tag 1, three bytes
  await until("the refusal", () => frames.some((f) => f[0] === 5));
  ws.close();
}

await first.setRole(vaultId, detail.members[1].user_id, "editor");
await theirs.refresh();
assert.equal(theirs.vault(vaultId).role, "editor");
const doc4 = theirs.openDoc(vaultId, page);
await until("the page as an editor", () => read(doc4).includes(secrets.text));
write(doc4, "from the guest");
await until("the guest's edit", () => read(doc1).includes("from the guest"));

/* ------------------------------------------------------------ compaction --- */
for (let i = 0; i < 60; i++) {
  write(doc1, "line " + i);
  await doc1.whenFlushed();
}
const before = (await owner.request(path + "/content")).docs[page];
assert(before.updates.length >= 60);
const late = first.openDoc(vaultId, page); // replays the log, then folds it
await until("the log to fold", async () => {
  const c = (await owner.request(path + "/content")).docs[page];
  return c.snapshot && c.updates.length < 10;
});
late.destroy();
const fresh = second.openDoc(vaultId, page);
await until("a page read from the snapshot", () => read(fresh).includes("line 59"));
assert.equal(read(fresh), read(doc1));
fresh.destroy();

/* --------------------------------------------------- removal and rotation --- */
await first.removeMember(vaultId, detail.members[1].user_id);
assert.equal(first.vault(vaultId).members, 1);
await theirs.refresh();
assert.equal(theirs.vault(vaultId), undefined, "the vault closes for a removed member");
await assert.rejects(guest.request(path + "/content"), { status: 404 });
await assert.rejects(guest.request(path + "/docs/" + page + "/objects/" + fileId), { status: 404 });
assert.deepEqual(await first.getObject(vaultId, page, "file", fileId), fileBytes);
// The second device still holds only the old key. A write under the new one
// makes it fetch the new keys by itself.
write(doc1, "after the rotation");
await until("the second device to follow the rotation", () => read(doc2).includes("after the rotation"));
leak(JSON.stringify(await owner.request(path + "/content")));

/* ----------------------------------------------------------------- search --- */
const hits = await first.search("needle");
assert.equal(hits.length, 1);
assert.equal(hits[0].pageId, page);
assert.equal(hits[0].path, `${secrets.vaultName} / Folder`);
assert(hits[0].snippet.includes("needle"));
assert.equal((await first.search("renamed"))[0].snippet, null, "a title match needs no snippet");
assert.deepEqual(await first.search("nowhere to be found"), []);
assert.deepEqual(
  Y.encodeStateAsUpdate(doc1.doc).length > 0 && (await first.docState(vaultId, page)).length > 0,
  true,
);

/* ---------------------------------------------- an imported page, offline --- */
const source = new Y.Doc();
source.getXmlFragment("document-store").insert(0, [new Y.XmlElement("paragraph")]);
source.getXmlFragment("document-store").get(0).insert(0, [new Y.XmlText("moved in")]);
const moved = await first.addPage(vaultId, { title: "Moved in", state: Y.encodeStateAsUpdate(source) });
assert.equal((await first.texts(vaultId)).get(moved).trim(), "moved in");

const memory = new Map();
const cache = {
  get: async (k) => memory.get(k) ?? null,
  set: async (k, v) => (leak(v), void memory.set(k, v)),
  delete: async (k) => void memory.delete(k),
};
const cached = owner.device(cache);
await cached.load();
await cached.unlock(secrets.passphrase);
await until("the cached tree", () => live(cached, vaultId).length === 3);
const doc5 = cached.openDoc(vaultId, page);
await until("the cached page", () => read(doc5).includes(secrets.text));
doc5.destroy();
await until("the sealed cache", () => memory.has(`${vaultId}/${page}`));
// The same cache with no network at all still opens the page.
const offlineOptions = {
  serverUrl: "ws://127.0.0.1:1",
  vaultId,
  docId: page,
  // The vault keys, opened the way a device does it.
  keys: ((keys) => () => keys)(
    VaultKeys.open(
      vaultId,
      (await owner.request("/vaults")).find((v) => v.id === vaultId).sealed_key,
      await Keyring.unlock(await owner.request("/keys"), secrets.passphrase),
    ),
  ),
  token: async () => {
    throw new Error("offline");
  },
  cache,
};
const offline = new VaultDocConnection(offlineOptions);
await offline.whenLoaded;
assert(read(offline).includes(secrets.text), "a cached page opens offline");
offline.doc.getText("draft").insert(0, "pending");
offline.destroy();
// A rapid mount/unmount must not overwrite edits before the cache read finishes.
const transient = new VaultDocConnection(offlineOptions);
transient.destroy();
await transient.whenLoaded;
const reopened = new VaultDocConnection(offlineOptions);
await reopened.whenLoaded;
assert.equal(reopened.doc.getText("draft").toString(), "pending", "offline draft survives rapid close");
reopened.destroy();
cached.lock();

/* ------------------------------------------------------------------ trash --- */
first.trashPage(vaultId, folder);
assert.equal(live(first, vaultId).length, 1, "a folder takes its pages to the trash");
first.restorePage(vaultId, folder);
assert.equal(live(first, vaultId).length, 3);
await first.deletePage(vaultId, moved);
assert.equal((await owner.request(path + "/content")).docs[moved], undefined);
await until("the deletion on the second device", () => live(second, vaultId).length === 2);

/* ----------------------------------------------- passphrase and recovery --- */
const changed = "a new passphrase " + crypto.randomUUID();
await first.changePassphrase(changed);
const third = owner.device();
await third.load();
await assert.rejects(third.unlock(secrets.passphrase), /Wrong passphrase/);
await third.unlock(changed);
assert.equal(third.vault(vaultId).name, secrets.vaultName);
third.lock();
assert.equal(third.state, "locked");
assert.deepEqual(third.vaults, []);

const forgot = owner.device();
await forgot.load();
await assert.rejects(forgot.recover("AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA", changed), /Wrong recovery key/);
const final = "the last passphrase " + crypto.randomUUID();
await forgot.recover(recoveryKey, final);
assert.equal(forgot.vault(vaultId).name, secrets.vaultName);
const renewed = await forgot.renewRecoveryKey();
const afterRenew = owner.device();
await afterRenew.load();
await assert.rejects(afterRenew.recover(recoveryKey, final), /Wrong recovery key/);
await afterRenew.recover(renewed, final);
const secret = afterRenew.deviceSecret();
const biometric = owner.device();
await biometric.load();
await biometric.unlockWithDeviceSecret(secret);
assert.equal(biometric.vault(vaultId).name, secrets.vaultName);

/* ------------------------------------------------------- leave and delete --- */
await first.invite(otherVault, guest.email, "editor");
await theirs.refresh();
assert(theirs.vault(otherVault));
await assert.rejects(guest.request("/vaults/" + otherVault, { method: "DELETE" }), { status: 404 });
await theirs.leaveVault(otherVault);
assert.equal(theirs.vault(otherVault), undefined);
await first.deleteVault(otherVault);
assert.equal(first.vault(otherVault), undefined);
assert.deepEqual(await owner.request("/vaults-v1"), []);

// Losing both secrets: start over. The vaults go with the keys.
await forgot.reset();
assert.equal(forgot.state, "none");
assert.deepEqual(await owner.request("/vaults"), []);
await assert.rejects(owner.request("/keys"), { status: 404 });

for (const s of [first, second, theirs, forgot, afterRenew, biometric]) s.lock();
await new Promise((r) => setTimeout(r, 50));
console.log("Vault keys, encrypted sync, sharing, rotation, recovery and search passed");
process.exit(0);
