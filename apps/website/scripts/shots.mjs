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
 * The account should hold a few pages with links and tasks. The screenshots
 * open "Website relaunch" (the hero, with "Weekly plan" and "Focaccia" open as
 * tabs), Tasks, Graph, and "Website relaunch" again for the slash menu under
 * its to-do list; a missing name falls back to the first page in the tree. The
 * demo seed gives that page label chips, a callout, to-dos with due dates, a
 * quote and a code block, which is what the website means to show. Page icons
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
const ROW = { width: 880, height: 720 };
const HERO_PAGE = "Website relaunch";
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
  // bare 127.0.0.1 origin would show. No saved tabs: the shots open their own.
  await page.evaluate((u) => {
    localStorage.setItem("selfnote.server", u);
    localStorage.setItem("selfnote_tabs", "[]");
  }, appUrl);
  await page.reload();
  // Playwright's error for a failed fill quotes the value, so a failure here
  // is reported without it.
  try {
    await page.fill("input[type=email]", email);
    await page.fill("input[type=password]", password);
  } catch {
    throw new Error("could not fill the sign-in form (is this the Selfnote sign-in page?)");
  }
  await page.click("button[type=submit]");
  await page.waitForSelector(".tree .row", { timeout: 60000 });
  await pause(page, 800);
}

/** Below 900px the sidebar is a drawer: open it before using it. */
async function showSidebar(page) {
  await pause(page, 400);
  const nav = page.locator('.nav-row:has-text("Tasks")');
  if (await nav.isVisible()) return;
  await page.locator('[aria-label="Show sidebar"]').first().click();
  await nav.waitFor({ state: "visible", timeout: 20000 });
  await pause(page, 400);
}

/** Open a page from the tree by its exact name. */
async function openPage(page, title) {
  await showSidebar(page);
  const exact = new RegExp("^" + title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$");
  const row = page.locator(".tree .row").filter({ has: page.locator(".row-title", { hasText: exact }) }).first();
  if (await row.count()) await row.click();
  else await page.locator(".tree .row").first().click();
  await page.waitForSelector(".bn-editor", { timeout: 60000 });
  await pause(page, 1500);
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
    page.setDefaultTimeout(60000);
    await signIn(page);

    // Hero: the showcase page in the full shell (sidebar, tabs, the sheet with
    // its title, label chips and callout), with two more pages open as tabs.
    await openPage(page, "Weekly plan");
    await openPage(page, "Focaccia");
    await openPage(page, HERO_PAGE);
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
    // The layout settles small in the middle of the sheet; three wheel steps
    // (1.1 each) toward the canvas centre let it fill the frame.
    const canvas = await page.locator("canvas.graph-canvas").first().boundingBox();
    if (canvas) {
      await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
      for (let i = 0; i < 3; i++) {
        await page.mouse.wheel(0, -100);
        await pause(page, 150);
      }
      await pause(page, 600);
    }
    await settle(page);
    await shoot(page, "graph", theme);

    // Writing: the slash menu on a new to-do under the page's first to-do list,
    // with the heading above it, the due chips beside it and the blocks below.
    await openPage(page, HERO_PAGE);
    frozen = true;
    // Bring the to-do list (and the heading above it) to the top of the sheet,
    // so the menu has room to open downwards.
    const toList = () => page.evaluate(() => {
      const blocks = [...document.querySelectorAll('.bn-editor [data-content-type="heading"], .bn-editor [data-content-type="checkListItem"]')];
      const first = blocks.findIndex((b) => b.dataset.contentType === "checkListItem");
      const heading = blocks.slice(0, Math.max(first, 0)).reverse().find((b) => b.dataset.contentType === "heading");
      (heading ?? blocks[first])?.scrollIntoView({ block: "start" });
    });
    await toList();
    await pause(page, 600);
    // Click just past the last word of the list's last item (or of the page,
    // when it has no to-do), then End: the caret lands at the end of that line
    // without clicking into a link or a due chip.
    const spot = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.bn-editor [data-content-type="checkListItem"]')];
      let target = null;
      for (let i = 0; i < items.length; i++) {
        target = items[i];
        const next = target.closest(".bn-block-outer")?.nextElementSibling;
        if (!next?.querySelector(':scope > .bn-block > [data-content-type="checkListItem"]')) break;
      }
      const ps = document.querySelectorAll(".bn-editor .bn-inline-content");
      const last = target?.querySelector(".bn-inline-content") ?? ps[ps.length - 1];
      const range = document.createRange();
      range.selectNodeContents(last);
      const rects = range.getClientRects();
      const r = rects[rects.length - 1] ?? last.getBoundingClientRect();
      return { x: r.right - 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(spot.x, spot.y);
    await page.keyboard.press("End");
    await pause(page, 400);
    await page.keyboard.press("Enter");
    await page.keyboard.type("/");
    await page.waitForSelector(".bn-suggestion-menu", { timeout: 15000 });
    await pause(page, 600);
    await page.mouse.move(2, ROW.height - 2);
    await shoot(page, "write", theme);

    await ctx.close();
  }
} finally {
  await browser.close();
}
