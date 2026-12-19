#!/usr/bin/env node
/*
 * Checks every client's copy of the design tokens (desk and sheet, v2) against
 * packages/core/tokens.json. The copies exist because the runtimes (Vite CSS,
 * Metro, two WebViews) cannot share one import; this check is what keeps them
 * from drifting. Run from the repo root: node scripts/check-tokens.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tokens = JSON.parse(readFileSync(join(root, "packages/core/tokens.json"), "utf8"));

/** Text of the first `{ ... }` block after `start` (blocks here are flat). */
function block(src, start, file) {
  const at = src.indexOf(start);
  if (at < 0) throw new Error(`${file}: block not found: ${start}`);
  const open = src.indexOf("{", at + start.length - 1);
  const close = src.indexOf("}", open);
  return src.slice(open + 1, close);
}

/** CSS custom property value, or a TS object key's string value. */
function read(body, name, style) {
  const re =
    style === "css"
      ? new RegExp(`(?:^|[\\s;{])${name}\\s*:\\s*([^;]+);`)
      : new RegExp(`(?:^|[\\s,{])${name}\\s*:\\s*"([^"]+)"`);
  const m = re.exec(body);
  return m ? m[1].trim() : undefined;
}

const norm = (v) => String(v).toLowerCase().replace(/\s+/g, "");

// Copy name -> token key, per naming convention.
const CSS_WEB = {
  "--paper": "paper",
  "--surface": "surface",
  "--sunken": "surfaceSunken",
  "--raised": "raised",
  "--hover": "hover",
  "--ink": "ink",
  "--ink-body": "inkBody",
  "--ink-soft": "inkSoft",
  "--ink-faint": "inkFaint",
  "--hairline": "hairline",
  "--hairline-soft": "hairlineSoft",
  "--accent": "accent",
  "--accent-press": "accentPressed",
  "--accent-wash": "accentWash",
  "--marker": "marker",
  "--marker-ink": "markerInk",
  "--live": "live",
  "--live-wash": "liveWash",
  "--warn": "warn",
  "--danger": "danger",
  "--danger-wash": "dangerWash",
  "--on-accent": "onAccent",
};
/*
 * Tints (labels, page icons, callouts, due chips) as --tint-<name>-<bg|ink|solid>,
 * checked in the same light and dark blocks as the palette. Only the copies
 * that draw tints list them.
 */
const TINT_FIELDS = ["bg", "ink", "solid"];
const tintMap = (theme) =>
  Object.fromEntries(
    Object.keys(tokens.tints[theme]).flatMap((name) =>
      TINT_FIELDS.map((f) => [`--tint-${name}-${f}`, `tints.${name}.${f}`]),
    ),
  );
const CSS_EDITOR = {
  "--paper": "paper",
  "--surface": "surface",
  "--raised": "raised",
  "--ink": "ink",
  "--ink-body": "inkBody",
  "--ink-soft": "inkSoft",
  "--ink-faint": "inkFaint",
  "--hairline": "hairline",
  "--hairline-soft": "hairlineSoft",
  "--accent": "accent",
  "--accent-wash": "accentWash",
  "--on-accent": "onAccent",
  "--marker": "marker",
  "--marker-ink": "markerInk",
  "--live": "live",
  "--warn": "warn",
  "--danger": "danger",
  "--danger-wash": "dangerWash",
  "--surface-sunken": "surfaceSunken",
};
const CSS_SITE = {
  "--paper": "paper",
  "--surface": "surface",
  "--surface-sunken": "surfaceSunken",
  "--raised": "raised",
  "--hover": "hover",
  "--ink": "ink",
  "--ink-body": "inkBody",
  "--ink-soft": "inkSoft",
  "--ink-faint": "inkFaint",
  "--hairline": "hairline",
  "--hairline-soft": "hairlineSoft",
  "--accent": "accent",
  "--accent-pressed": "accentPressed",
  "--accent-wash": "accentWash",
  "--marker": "marker",
  "--marker-ink": "markerInk",
  "--live": "live",
  "--on-accent": "onAccent",
};
const TS_KEYS = Object.fromEntries(Object.keys(tokens.light).map((k) => [k, k]));
// The mobile palette carries the tints as flat keys: violetBg, violetInk, violetSolid.
const TS_TINTS = Object.fromEntries(
  Object.keys(tokens.tints.light).flatMap((name) =>
    TINT_FIELDS.map((f) => [`${name}${f[0].toUpperCase()}${f.slice(1)}`, `tints.${name}.${f}`]),
  ),
);

const COPIES = [
  {
    file: "apps/web/src/styles.css",
    style: "css",
    blocks: [
      { start: ":root {", theme: "light", map: { ...CSS_WEB, ...tintMap("light") } },
      { start: ':root[data-theme="dark"] {', theme: "dark", map: { ...CSS_WEB, ...tintMap("dark") } },
    ],
    extra: [
      { start: ":root {", name: "--scrim", value: tokens.scrim },
      { start: ":root {", name: "--shadow-floating", value: tokens.shadowFloating },
      ...Object.entries(tokens.radius).map(([k, v]) => ({ start: ":root {", name: `--radius-${k}`, value: `${v}px` })),
    ],
  },
  {
    // The website follows the system theme, so its dark set sits in a media query.
    file: "apps/website/assets/site.css",
    style: "css",
    blocks: [
      { start: ":root {", theme: "light", map: { ...CSS_SITE, ...tintMap("light") } },
      { start: "@media (prefers-color-scheme: dark) {\n  :root {", theme: "dark", map: { ...CSS_SITE, ...tintMap("dark") } },
    ],
    extra: [
      { start: ":root {", name: "--scrim", value: tokens.scrim },
      { start: ":root {", name: "--shadow-floating", value: tokens.shadowFloating },
      ...Object.entries(tokens.radius).map(([k, v]) => ({ start: ":root {", name: `--radius-${k}`, value: `${v}px` })),
    ],
  },
  {
    file: "apps/mobile/src/theme.ts",
    style: "ts",
    blocks: [
      { start: "export const colors = {", theme: "light", map: { ...TS_KEYS, ...TS_TINTS } },
      { start: "export const darkColors: Palette = {", theme: "dark", map: { ...TS_KEYS, ...TS_TINTS } },
    ],
  },
  {
    file: "apps/mobile/src/editor/editorHtml.ts",
    style: "css",
    blocks: [
      { start: ":root {", theme: "light", map: { ...CSS_EDITOR, ...tintMap("light") } },
      { start: ':root[data-theme="dark"] {', theme: "dark", map: { ...CSS_EDITOR, ...tintMap("dark") } },
    ],
  },
  {
    file: "apps/ereader/src/theme.ts",
    style: "ts",
    blocks: [
      { start: "export const colors = {", theme: "light", map: TS_KEYS },
      { start: "export const darkColors: Palette = {", theme: "dark", map: TS_KEYS },
    ],
  },
];

// Single values that live outside a token block. packages/reader/build.mjs
// reads tokens.json itself, so it needs no entry here.
const L = tokens.light;
const D = tokens.dark;
const LITERALS = [
  { file: "apps/mobile/src/theme.ts", re: /export const scrim = "([^"]+)"/, want: tokens.scrim },
  { file: "apps/ereader/src/theme.ts", re: /export const scrim = "([^"]+)"/, want: tokens.scrim },
  { file: "apps/mobile/src/editor/editorHtml.ts", re: /name: "Guest", color: "([^"]+)"/, want: tokens.presence[0] },
  { file: "packages/reader/src/webview/reader.ts", re: /themes\.override\("color", dark \? "([^"]+)"/, want: D.ink },
  { file: "packages/reader/src/webview/reader.ts", re: /themes\.override\("color", dark \? "[^"]+" : "([^"]+)"/, want: L.ink },
  { file: "packages/reader/src/webview/reader.ts", re: /themes\.override\("background", dark \? "([^"]+)"/, want: D.paper },
  { file: "packages/reader/src/webview/reader.ts", re: /themes\.override\("background", dark \? "[^"]+" : "([^"]+)"/, want: L.paper },
];

// The tint solids packages/core/src/index.ts maps back to a tint name (labelTint).
for (const theme of ["light", "dark"]) {
  for (const [name, t] of Object.entries(tokens.tints[theme])) {
    LITERALS.push({
      file: "packages/core/src/index.ts",
      re: new RegExp(`"(${t.solid.toLowerCase()})": "${name}"`),
      want: t.solid,
    });
  }
}

let failures = 0;
for (const copy of COPIES) {
  let src;
  try {
    src = readFileSync(join(root, copy.file), "utf8");
  } catch {
    console.error(`FAIL ${copy.file}: file not found`);
    failures++;
    continue;
  }
  for (const b of copy.blocks) {
    let body;
    try {
      body = block(src, b.start, copy.file);
    } catch (e) {
      console.error(`FAIL ${e.message}`);
      failures++;
      continue;
    }
    for (const [name, key] of Object.entries(b.map)) {
      // "tints.<name>.<field>" reads the theme's tint; anything else is a palette key.
      const want = key.startsWith("tints.")
        ? key.split(".").slice(1).reduce((o, k) => o?.[k], tokens.tints[b.theme])
        : tokens[b.theme][key];
      const got = read(body, name, copy.style);
      if (got === undefined) {
        console.error(`FAIL ${copy.file} (${b.theme}): ${name} missing, want ${want}`);
        failures++;
      } else if (norm(got) !== norm(want)) {
        console.error(`FAIL ${copy.file} (${b.theme}): ${name} is ${got}, want ${want} (${key})`);
        failures++;
      }
    }
  }
  for (const x of copy.extra ?? []) {
    let got;
    try {
      got = read(block(src, x.start, copy.file), x.name, copy.style);
    } catch (e) {
      got = undefined;
    }
    if (got === undefined || norm(got) !== norm(x.value)) {
      console.error(`FAIL ${copy.file}: ${x.name} is ${got}, want ${x.value}`);
      failures++;
    }
  }
}

for (const lit of LITERALS) {
  let got;
  try {
    got = lit.re.exec(readFileSync(join(root, lit.file), "utf8"))?.[1];
  } catch {
    got = undefined;
  }
  if (got === undefined || norm(got) !== norm(lit.want)) {
    console.error(`FAIL ${lit.file}: ${lit.re} found ${got}, want ${lit.want}`);
    failures++;
  }
}

if (failures) {
  console.error(`\n${failures} token mismatch(es). packages/core/tokens.json is the source of truth.`);
  process.exit(1);
}
console.log(`tokens OK (${COPIES.length} copies, ${LITERALS.length} single values)`);
