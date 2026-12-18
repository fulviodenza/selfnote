#!/usr/bin/env node
/*
 * Captures the product screenshots the website shows, in light and dark, from a
 * running Selfnote web app. Writes PNGs to apps/website/assets/shots/.
 *
 *   SELFNOTE_URL=http://127.0.0.1:5174 SELFNOTE_EMAIL=you@example.com \
 *     SELFNOTE_PASSWORD=... node apps/website/scripts/shots.mjs
 *
 * --url, --email and --password do the same, but a password given as an
 * argument is visible in the process list and the shell history. PLAYWRIGHT may
 * point at a Playwright entry file when the package is not resolvable from
 * here (for example /path/to/node_modules/playwright/index.mjs).
 *
 * The account should hold a few pages with links and tasks; the screenshots
 * open "Weekly plan" (hero), "Ideas inbox" (slash menu), Tasks and Graph, and
 * fall back to the first page in the tree when a name is missing. Page icons
 * are stripped from API responses on the way in, because emoji depend on the
 * fonts of the machine that captures them. No page content is changed: before
 * the slash menu is typed, the script stops passing the page's own sync
 * messages and API writes on to the server, so the edit stays in the throwaway
 * browser context. Signing in and opening pages do leave their usual traces (a
 * session, the recently viewed list).
 */
import { mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const appUrl = (arg("url") ?? process.env.SELFNOTE_URL ?? "").replace(/\/$/, "");
const email = arg("email") ?? process.env.SELFNOTE_EMAIL;
const password = arg("password") ?? process.env.SELFNOTE_PASSWORD;
if (!appUrl || !email || !password) {
  console.error("usage: SELFNOTE_URL=<web app url> SELFNOTE_EMAIL=<email> SELFNOTE_PASSWORD=<password> shots.mjs");
  console.error("   or: shots.mjs --url <web app url> --email <email> --password <password>");
  process.exit(2);
}

const pw = process.env.PLAYWRIGHT;
const { chromium } = await import(pw ? (pw.startsWith("/") ? pathToFileURL(pw).href : pw) : "playwright");

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "shots");
mkdirSync(out, { recursive: true });

const HERO = { width: 1280, height: 800 };
const ROW = { width: 880, height: 640 };
const pause = (page, ms) => page.waitForTimeout(ms);

/** Replace every string `icon` field in a JSON value with null. */
function stripIcons(v) {
  if (Array.isArray(v)) return v.map(stripIcons);
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = k === "icon" && typeof x === "string" ? null : stripIcons(x);
    return o;
  }
  return v;
}

/** Set once the script starts typing: from then on nothing leaves the page. */
let frozen = false;

async function signIn(page) {
  frozen = false;
  await page.routeWebSocket(/\/ws/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => {
      if (!frozen) server.send(m);
    });
    server.onMessage((m) => ws.send(m));
    ws.onClose((code, reason) => server.close({ code, reason }));
    server.onClose((code, reason) => ws.close({ code, reason }));
  });
  await page.route("**/api/**", async (route) => {
    if (frozen && route.request().method() !== "GET") return route.abort();
    const res = await route.fetch();
    const type = res.headers()["content-type"] ?? "";
    if (!type.includes("application/json")) return route.fulfill({ response: res });
    let body;
    try {
      body = JSON.stringify(stripIcons(await res.json()));
    } catch {
      return route.fulfill({ response: res });
    }
    return route.fulfill({ response: res, body });
  });
  await page.goto(appUrl + "/");
  // A server address saved ahead skips the desktop-style onboarding that a
  // bare 127.0.0.1 origin would show.
  await page.evaluate((u) => localStorage.setItem("selfnote.server", u), appUrl);
  await page.reload();
  await page.fill("input[type=email]", email);
  await page.fill("input[type=password]", password);
  await page.click("button[type=submit]");
  await page.waitForSelector(".row", { timeout: 20000 });
  await pause(page, 800);
}

/** Below 900px the sidebar is a drawer: open it before using it. */
async function showSidebar(page) {
  await pause(page, 400);
  const nav = page.locator('.nav-row:has-text("Tasks")');
  if (await nav.isVisible()) return;
  await page.locator('[aria-label="Show sidebar"]').first().click();
  await nav.waitFor({ state: "visible" });
  await pause(page, 400);
}

async function openPage(page, title) {
  await showSidebar(page);
  const row = page.locator(`.row:has-text("${title}")`).first();
  if (await row.count()) await row.click();
  else await page.locator(".row").first().click();
  await page.waitForSelector(".bn-editor", { timeout: 15000 });
  await pause(page, 1200);
}

async function openView(page, name) {
  await showSidebar(page);
  await page.click(`.nav-row:has-text("${name}")`);
  await pause(page, 1500);
}

/** Park the pointer where it hovers nothing and settle. */
async function settle(page) {
  await page.mouse.move(2, page.viewportSize().height - 2);
  await page.evaluate(() => document.activeElement?.blur?.());
  await pause(page, 400);
}

async function shoot(page, name, theme) {
  const file = join(out, `${name}-${theme}.png`);
  await page.screenshot({ path: file });
  console.log(`${file}  ${Math.round(statSync(file).size / 1024)} KB`);
}

const browser = await chromium.launch();
try {
  for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport: HERO, deviceScaleFactor: 2, colorScheme: theme });
    const page = await ctx.newPage();
    await signIn(page);

    // Hero: a page open in the full shell, with a few tabs.
    await openPage(page, "Website relaunch kickoff");
    await openPage(page, "Focaccia");
    await openPage(page, "Weekly plan");
    await settle(page);
    await shoot(page, "hero", theme);

    // The feature rows, at a smaller window where the sidebar is a drawer.
    await page.setViewportSize(ROW);
    await openView(page, "Tasks");
    await settle(page);
    await shoot(page, "tasks", theme);

    await openView(page, "Graph");
    const flat = page.locator('.seg-btn:has-text("2D")');
    if (await flat.count()) await flat.click();
    await pause(page, 3000);
    await settle(page);
    await shoot(page, "graph", theme);

    // Writing: the slash menu on a new line at the end of a short page.
    await openPage(page, "Ideas inbox");
    frozen = true;
    // A click could land inside a link; put the caret after the last word instead.
    await page.locator(".bn-editor").focus();
    await page.evaluate(() => {
      const ps = document.querySelectorAll(".bn-editor .bn-inline-content");
      const last = ps[ps.length - 1];
      const range = document.createRange();
      range.selectNodeContents(last);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    });
    await pause(page, 200);
    await page.keyboard.press("Enter");
    await page.keyboard.type("/");
    await page.waitForSelector(".bn-suggestion-menu", { timeout: 5000 });
    await pause(page, 500);
    await page.mouse.move(2, ROW.height - 2);
    await shoot(page, "write", theme);

    await ctx.close();
  }
} finally {
  await browser.close();
}
