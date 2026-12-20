/**
 * Server resolution for the web client, shared by the browser and the desktop
 * (Tauri) build:
 *  - Browser (served BY an instance): same-origin — `/api` for HTTP and
 *    `wss://<host>/ws` for sync, derived from the page origin. Works on any domain
 *    with nothing baked in.
 *  - Desktop / explicit override: a saved base URL (collected via onboarding),
 *    since a native app has no serving origin to derive from.
 */
const KEY = "selfnote.server";

function savedBase(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

// "Served by an instance" = a real http(s) origin. Desktop (Tauri) loads over
// tauri:// or a localhost/tauri.localhost host, which has no API to talk to.
const host = typeof location !== "undefined" ? location.hostname : "";
const isServedOrigin =
  typeof location !== "undefined" &&
  (location.protocol === "http:" || location.protocol === "https:") &&
  host !== "" &&
  host !== "localhost" &&
  host !== "127.0.0.1" &&
  host !== "tauri.localhost";

/** Desktop (no served origin) with no configured server needs onboarding. */
export function needsOnboarding(): boolean {
  return !savedBase() && !isServedOrigin;
}

export function deriveFromBase(input: string): { base: string; api: string; ws: string } {
  let base = input.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(base)) base = `https://${base}`;
  const ws = base.replace(/^http/i, "ws"); // http→ws, https→wss
  return { base, api: `${base}/api`, ws: `${ws}/ws` };
}

export function saveServer(input: string): void {
  localStorage.setItem(KEY, deriveFromBase(input).base);
}

/**
 * The saved server, when the user picked one at onboarding (desktop). A
 * browser served by an instance never has one, so it never offers to change.
 */
export function chosenServer(): string | null {
  return isServedOrigin ? null : savedBase();
}

/** Forget the saved server so the next load shows onboarding again. */
export function forgetServer(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: nothing saved to forget */
  }
}

/** HTTP API base — same-origin `/api` in the browser, absolute when configured. */
export function apiBase(): string {
  const b = savedBase();
  return b ? `${b}/api` : "/api";
}

/**
 * The link to hand to someone for a share. The API returns an absolute `url`
 * when the instance has a public share address (SHARE_BASE_URL); that one is
 * used as is. A relative `url` is joined to the server this client talks to:
 * the saved server on desktop (whose own origin is tauri://, which opens
 * nowhere), the page origin in a browser.
 */
export function shareLink(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${savedBase() ?? location.origin}${url}`;
}

/** Sync WebSocket URL — derived from origin in the browser, absolute when configured. */
export function syncUrl(): string {
  const b = savedBase();
  if (b) return `${b.replace(/^http/i, "ws")}/ws`;
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/ws`;
}
