// Run against a disposable API + authenticated sync server sharing a Postgres database.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import WebSocket from "ws";

const api = process.env.API_URL ?? "http://127.0.0.1:4445";
const sync = process.env.SYNC_URL ?? "ws://127.0.0.1:4444";
async function request(path, token, body, method = body ? "POST" : "GET", status = 200) {
  const res = await fetch(api + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token && { Authorization: "Bearer " + token }),
    },
    body: JSON.stringify(body),
  });
  assert.equal(res.status, status, method + " " + path + " returned " + res.status);
  if (status === 200) return res.json();
}

const register = () => request("/auth/register", null, {
  email: randomUUID() + "@test.local", password: randomUUID(),
});
const { access_token: owner } = await register();
const viewer = await register();
const { id: workspace_id } = await request("/workspaces", owner, { name: "Revoke" });
await request("/workspaces/" + workspace_id + "/members", owner, { email: viewer.email, role: "viewer" });
const { id } = await request("/documents", owner, { workspace_id });
const links = "/documents/" + id + "/shares";
const first = await request(links, owner, { mode: "rw" });
const second = await request(links, owner, { mode: "ro" });
const link = "/shares/" + first.id;
const { token } = await request(link);
const url = sync + "/ws/" + id + "?token=" + encodeURIComponent(token);
const socket = new WebSocket(url);
await once(socket, "open");
try {
  for (const path of [link, links]) {
    await request(path, viewer.access_token, undefined, "DELETE", 403);
    await request(path, null, undefined, "DELETE", 401);
  }
  const closed = once(socket, "close", { signal: AbortSignal.timeout(12000) });
  await request(link, owner, undefined, "DELETE", 204);
  await request(link, null, undefined, "GET", 404);
  await closed;
  const retry = new WebSocket(url);
  const [err] = await once(retry, "error");
  assert.match(err.message, /403/);
  await request("/shares/" + second.id);
  await request(links, owner, undefined, "DELETE", 204);
  assert.deepEqual((await request(links, owner)).shares, []);
  await request("/shares/" + second.id, null, undefined, "GET", 404);
  console.log("Share revocation passed");
} finally {
  socket.terminate();
}
