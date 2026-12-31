// Node 24+, disposable API with Postgres. Exercises the actual shared client.
import assert from "node:assert/strict";
import { VaultSession } from "../../packages/core/src/vault.ts";

const api = process.env.API_URL ?? "http://127.0.0.1:4445";
const password = crypto.randomUUID();
const title = "Private " + crypto.randomUUID();
const text = "Caffè 🌱 " + crypto.randomUUID();
const name = "Secret " + crypto.randomUUID();
function client(token) {
  return async (path, opts = {}) => {
    if (path.startsWith("/vaults") && opts.body) {
      for (const secret of [password, name, title, text]) assert(!opts.body.includes(secret));
    }
    const r = await fetch(api + path, { ...opts, headers: {
      "content-type": "application/json",
      ...(token && { authorization: "Bearer " + token }),
    } });
    if (!r.ok) throw Object.assign(new Error(path + " " + r.status), { status: r.status });
    return r.status === 204 ? undefined : r.json();
  };
}
async function account() {
  const email = crypto.randomUUID() + "@test.local";
  const { access_token } = await client()("/auth/register", {
    method: "POST", body: JSON.stringify({ email, password: crypto.randomUUID() }),
  });
  return { email, req: client(access_token) };
}

const owner = await account();
const guest = await account();
const first = new VaultSession(owner.req);
const second = new VaultSession(owner.req);
const shared = new VaultSession(guest.req);
await first.open(password, undefined, name);
first.contents.notes.push({ title, body: text });
await first.save();
const [vault] = await first.list();
const path = "/vaults/" + vault.id;
assert.deepEqual(await shared.list(), []);
await assert.rejects(guest.req(path), { status: 404 });
await assert.rejects(client()(path), { status: 401 });
const pat = await owner.req("/auth/tokens", { method: "POST", body: JSON.stringify({ name: "test" }) });
await assert.rejects(client(pat.token)(path), { status: 403 });
await assert.rejects(second.open(crypto.randomUUID(), vault), /Wrong password/);
await second.open(password, vault);
assert.deepEqual(second.contents, first.contents);
const damaged = await owner.req(path);
damaged.revision++;
await assert.rejects(new VaultSession(async () => damaged).open(password, vault), /damaged/);
await first.invite(guest.email);
await shared.open(password, (await shared.list())[0]);
assert.deepEqual(shared.contents, first.contents);
shared.contents.notes[0].body += " edit";
await shared.save();
await assert.rejects(first.save(), { status: 409 });
assert(await first.refresh());
assert.equal(first.contents.notes[0].body, text + " edit");
second.dirty = true;
assert.equal(await second.refresh(), false);
assert.equal(second.contents.notes[0].body, text);
await assert.rejects(first.save({ remove: guest.email, password }), /different password/);
const replacement = crypto.randomUUID();
await first.save({ remove: guest.email, password: replacement });
await assert.rejects(shared.save(), { status: 403 });
await assert.rejects(guest.req(path), { status: 404 });
await assert.rejects(second.open(password, vault), /Wrong password/);
await second.open(replacement, vault);
assert.deepEqual(second.contents, first.contents);
second.lock();
assert.equal(second.contents, undefined);
console.log("Vault sync, confidentiality, conflict handling and membership checks passed");
