/**
 * HTML document hosted inside the WebView. It runs BlockNote bound to a local Yjs
 * doc and bridges binary CRDT updates to/from the React Native side over
 * `postMessage`. Because both sides speak Yjs updates, the bridge is lossless and
 * the RN side stays the authoritative doc (synced to the server + SQLite).
 *
 * NOTE: for production/offline this should be a locally-bundled asset instead of
 * importing from a CDN. Kept as an ESM/CDN document here so the bridge is readable
 * and self-contained; swap the imports for a bundled build (vite) when packaging.
 */
/**
 * Build the editor document for a theme. The initial theme is baked into
 * \`data-theme\` so the first paint is already correct (no white flash in dark
 * mode); later "config" messages can swap it live without a reload.
 */
export function editorHtml(theme: "light" | "dark"): string {
  return /* html */ `<!doctype html>
<html data-theme="${theme}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
    <link rel="stylesheet" href="https://esm.sh/@blocknote/core@0.54.0/style.css" />
    <link rel="stylesheet" href="https://esm.sh/katex@0.16.47/dist/katex.min.css" />
    <!--
      Force a SINGLE shared copy of the CRDT libs. Without this, esm.sh gives our
      direct yjs/lib0/y-protocols imports a different instance than the copies
      bundled inside @blocknote/core, so BlockNote's Yjs !== our Yjs → "Not same
      Y.Doc" and the editor renders blank. The import map pins one URL each (at the
      versions BlockNote 0.54 resolves), and \`?external=\` below makes BlockNote's
      bundled y-prosemirror import these same shared instances.
    -->
    <script type="importmap">
    { "imports": { "yjs": "https://esm.sh/yjs@13.6.32" } }
    </script>
    <!--
      The document's two faces, as on web (docs/DESIGN.md, Type): Newsreader for
      what you wrote, Inter for the page head's chips. The WebView cannot see
      the fonts bundled into the app, so they come from the same CDN as the
      editor itself; offline, the stacks below fall back to the system faces.
    -->
    <link rel="stylesheet" href="https://esm.sh/@fontsource-variable/newsreader@5.2.10/opsz.css" />
    <link rel="stylesheet" href="https://esm.sh/@fontsource-variable/newsreader@5.2.10/opsz-italic.css" />
    <link rel="stylesheet" href="https://esm.sh/@fontsource/inter@5.2.8/latin-400.css" />
    <link rel="stylesheet" href="https://esm.sh/@fontsource/inter@5.2.8/latin-500.css" />
    <link rel="stylesheet" href="https://esm.sh/@fontsource/inter@5.2.8/latin-600.css" />
    <style>
      /*
        Desk and sheet tokens (a copy of packages/core/tokens.json, the same
        values as apps/mobile/src/theme.ts; scripts/check-tokens.mjs checks
        both). data-theme on <html> selects the palette; the RN side bakes the
        initial value into the document and can swap it live via "config".
      */
      :root {
        --paper: #F1F0ED;
        --surface: #FFFFFF;
        --surface-sunken: #F6F5F2;
        --raised: #FFFFFF;
        --ink: #1A1918;
        --ink-body: #2B2A28;
        --ink-soft: #6B6964;
        --ink-faint: #85837E;
        --hairline: #E2E0DB;
        --hairline-soft: #ECEAE6;
        --accent: #1A1918;
        --accent-wash: #ECEBE7;
        --on-accent: #FFFFFF;
        --marker: #FFE896;
        --marker-ink: #1A1918;
        --live: #2E9E6B;
        --warn: #A26A00;
        --danger: #C4392B;
        --danger-wash: #F8E7E4;
        --tint-violet-bg: #ECE5FA;
        --tint-violet-ink: #5B3BA8;
        --tint-violet-solid: #6E4FC9;
        --tint-amber-bg: #FBEBC8;
        --tint-amber-ink: #7A5200;
        --tint-amber-solid: #A26A00;
        --tint-blue-bg: #EAF1FB;
        --tint-blue-ink: #1D4F91;
        --tint-blue-solid: #2F6BBF;
        --tint-green-bg: #DDF1E4;
        --tint-green-ink: #1F6B43;
        --tint-green-solid: #2F7D55;
        --tint-rose-bg: #FBE1E6;
        --tint-rose-ink: #9B2C47;
        --tint-rose-solid: #B5415C;
        --scrim: rgba(15, 15, 14, 0.45);
        --shadow-floating: 0 12px 32px -16px rgba(26, 25, 24, 0.18), 0 1px 2px rgba(26, 25, 24, 0.06);
        color-scheme: light;
      }
      :root[data-theme="dark"] {
        --paper: #0F0F0E;
        --surface: #181817;
        --surface-sunken: #121211;
        --raised: #232321;
        --ink: #F0EFEC;
        --ink-body: #D6D4CF;
        --ink-soft: #A19F99;
        --ink-faint: #7F7D78;
        --hairline: #2A2A28;
        --hairline-soft: #292927;
        --accent: #F0EFEC;
        --accent-wash: #272725;
        --on-accent: #151514;
        --marker: #4D4012;
        --marker-ink: #FFE08A;
        --live: #3FBF8A;
        --warn: #E2B24D;
        --danger: #E06456;
        --danger-wash: #2E2020;
        --tint-violet-bg: #2A2145;
        --tint-violet-ink: #C3AEF5;
        --tint-violet-solid: #A58BF0;
        --tint-amber-bg: #3A2D0E;
        --tint-amber-ink: #F0C766;
        --tint-amber-solid: #E2B24D;
        --tint-blue-bg: #18263C;
        --tint-blue-ink: #A9CBF5;
        --tint-blue-solid: #7FB0F0;
        --tint-green-bg: #17301F;
        --tint-green-ink: #8FD3A8;
        --tint-green-solid: #6FC494;
        --tint-rose-bg: #3D1A23;
        --tint-rose-ink: #F2A3B5;
        --tint-rose-solid: #EE8FA5;
        --shadow-floating: 0 12px 32px -16px rgba(0, 0, 0, 0.6), 0 1px 2px rgba(0, 0, 0, 0.4);
        color-scheme: dark;
      }
      :root {
        --font-serif: "Newsreader Variable", "Newsreader", Georgia, "Iowan Old Style", "Noto Serif", serif;
        --font-sans: "Inter", -apple-system, system-ui, "Segoe UI", Roboto, sans-serif;
        --font-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
        /* The text column's left and right edge, shared by the page head and
           the editor so the title, the chips and the body line up. */
        --gutter: 20px;
        /* BlockNote's own variables, so its menus speak the app's sans and
           colours (mirrors .bn-container in apps/web/src/styles.css). */
        --bn-font-family: var(--font-sans);
        --bn-colors-editor-text: var(--ink-body);
        --bn-colors-editor-background: var(--surface);
        --bn-colors-menu-text: var(--ink);
        --bn-colors-menu-background: var(--surface);
        --bn-colors-hovered-text: var(--ink);
        --bn-colors-hovered-background: var(--accent-wash);
        --bn-colors-selected-text: var(--ink);
        --bn-colors-selected-background: var(--accent-wash);
        --bn-colors-disabled-text: var(--ink-faint);
        --bn-colors-disabled-background: var(--surface-sunken);
        --bn-colors-side-menu: var(--ink-faint);
        --bn-colors-border: var(--hairline);
        --bn-colors-shadow: transparent;
        --bn-colors-highlights-yellow-background: var(--marker);
        --bn-colors-highlights-yellow-text: var(--marker-ink);
      }
      /*
        One scrolling box, and it is #root. The editor used to mount into a
        height:100% #root with overflow:visible, which gives ProseMirror a
        scroll-into-view target that passes its scrollHeight > clientHeight
        test but silently ignores scrollTop, while the document did the real
        scrolling. Placing the caret then resolved against a box that believed
        it was at offset 0 and threw the view back to the top of the note.
        Mirrors .editor-scroll in apps/web/src/styles.css, which is why web
        never had this. The page head scrolls inside it with the document.
      */
      html, body { margin: 0; height: 100%; overflow: hidden; }
      #root {
        height: 100%; overflow-y: auto; -webkit-overflow-scrolling: touch;
        /* Room to scroll the last line clear of the soft keyboard (web: 96px). */
        padding-bottom: 96px; box-sizing: border-box;
      }
      body {
        font-family: var(--font-sans);
        background: var(--surface); color: var(--ink);
        -webkit-font-smoothing: antialiased;
      }
      ::selection { background: var(--marker); color: var(--marker-ink); }

      /* ------------------------------------------------ the page head --- */
      /* The page's icon, title and meta row, at the top of the document so
         they scroll with it (docs/DESIGN.md, Editor). RN sends their content
         in a "page" message; taps on the meta row go back as "pageAction". */
      #pagehead { padding: 10px var(--gutter) 0; }
      #pagehead[hidden] { display: none; }
      .page-icon-tile {
        display: flex; align-items: center; justify-content: center;
        width: 44px; height: 44px; margin-bottom: 16px; border-radius: 12px;
        background: var(--surface-sunken); font-size: 24px; line-height: 1;
      }
      .page-icon-tile[hidden] { display: none; }
      .page-title-h { margin: 0; font: inherit; }
      #pagetitle {
        display: block; width: 100%; margin: 0; padding: 0;
        border: none; outline: none; resize: none; overflow: hidden;
        background: transparent; color: var(--ink);
        font: 600 35px/1.12 var(--font-serif);
        letter-spacing: -0.02em;
        -webkit-appearance: none; appearance: none; border-radius: 0;
      }
      #pagetitle::placeholder { color: var(--ink-soft); opacity: 1; }
      .page-meta {
        display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
        margin: 12px 0 22px; color: var(--ink-soft);
        font: 400 13px/1.4 var(--font-sans);
      }
      .page-meta:empty { margin: 0 0 22px; }
      /* A label or task chip: 24 high, radius 7, Inter 13 / 500 in its tint.
         A button: the chips are how the label and task sheets open. */
      .tint-chip {
        display: inline-flex; align-items: center; gap: 6px; height: 24px;
        padding: 0 9px; border: none; border-radius: 7px;
        background: var(--t-bg, var(--accent-wash)); color: var(--t-ink, var(--ink-body));
        font: 500 13px/1 var(--font-sans); white-space: nowrap; cursor: pointer;
        /* A 44 target without a 44 chip: the hit area grows, the chip does not. */
        position: relative;
      }
      .tint-chip::after, .meta-btn::after { content: ""; position: absolute; inset: -10px -4px; }
      .tint-violet { --t-bg: var(--tint-violet-bg); --t-ink: var(--tint-violet-ink); --t-solid: var(--tint-violet-solid); }
      .tint-amber { --t-bg: var(--tint-amber-bg); --t-ink: var(--tint-amber-ink); --t-solid: var(--tint-amber-solid); }
      .tint-blue { --t-bg: var(--tint-blue-bg); --t-ink: var(--tint-blue-ink); --t-solid: var(--tint-blue-solid); }
      .tint-green { --t-bg: var(--tint-green-bg); --t-ink: var(--tint-green-ink); --t-solid: var(--tint-green-solid); }
      .tint-rose { --t-bg: var(--tint-rose-bg); --t-ink: var(--tint-rose-ink); --t-solid: var(--tint-rose-solid); }
      .tint-chip svg { flex: none; }
      /* The quiet actions in the meta row (add a label, make it a task). */
      .meta-btn {
        position: relative; display: inline-flex; align-items: center; gap: 5px;
        height: 24px; padding: 0 6px; border: none; border-radius: 7px;
        background: transparent; color: var(--ink-soft);
        font: 500 13px/1 var(--font-sans); cursor: pointer;
      }
      .tint-chip:active, .meta-btn:active { filter: brightness(0.94); }
      .meta-btn:active { background: var(--accent-wash); }
      .tint-chip:focus-visible, .meta-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

      /* --------------------------------------------------- the document --- */
      /* Mirrors "the document (W7)" in apps/web/src/styles.css at the phone
         scale (docs/DESIGN.md, Type): body 18.5 / 1.6 in ink body, H1 30,
         H2 25, H3 20, all serif 600 in ink. */
      .bn-editor { background: var(--surface); color: var(--ink-body); }
      #root .bn-editor { padding-inline: var(--gutter); }
      #root .bn-default-styles {
        font-family: var(--font-serif);
        font-size: 18.5px;
        color: var(--ink-body);
      }
      /* BlockNote sets line-height on each block, between the root and the
         text, so the body leading has to be set there to take effect. */
      #root .bn-block-outer { line-height: 1.6; }
      /* BlockNote sizes headings through --level, so both are set. It also
         leaves data-level off a level 1 heading (the default value of a prop
         is not written to the DOM), so level 1 is matched by its absence. */
      #root .bn-block-content[data-content-type="heading"] .bn-inline-content {
        color: var(--ink); font-weight: 600;
      }
      #root .bn-block-content[data-content-type="heading"]:not([data-level]),
      #root .bn-block-content[data-content-type="heading"][data-level="1"] { --level: 30px; }
      #root .bn-block-content[data-content-type="heading"]:not([data-level]) .bn-inline-content,
      #root .bn-block-content[data-content-type="heading"][data-level="1"] .bn-inline-content {
        font-size: 30px; line-height: 1.2; letter-spacing: -0.015em;
      }
      #root .bn-block-content[data-content-type="heading"][data-level="2"] { --level: 25px; }
      #root .bn-block-content[data-content-type="heading"][data-level="2"] .bn-inline-content {
        font-size: 25px; line-height: 1.25; letter-spacing: -0.012em;
      }
      #root .bn-block-content[data-content-type="heading"][data-level="3"] { --level: 20px; }
      #root .bn-block-content[data-content-type="heading"][data-level="3"] .bn-inline-content {
        font-size: 20px; line-height: 1.35;
      }
      /* Room above a heading, net of the 3px BlockNote pads every block with. */
      #root .bn-block-outer:has(> .bn-block > [data-content-type="heading"]:not([data-level="3"])) {
        margin-top: 24px; margin-bottom: 2px;
      }
      #root .bn-block-outer:has(> .bn-block > [data-content-type="heading"][data-level="3"]) {
        margin-top: 20px; margin-bottom: 2px;
      }
      #root .bn-block-group > .bn-block-outer:first-child { margin-top: 0; }
      /* Links and page links: ink 500 with a faint 1px underline at 4px. No blue. */
      #root .bn-editor a, #root .bn-editor a:visited {
        color: var(--ink); font-weight: 500;
        text-decoration: underline; text-decoration-color: var(--ink-faint);
        text-decoration-thickness: 1px; text-underline-offset: 4px;
      }
      /* Inline code: accent wash, radius 5, mono 15.5 in ink. */
      #root .bn-editor code {
        padding: 2px 5px; border-radius: 5px;
        background: var(--accent-wash); color: var(--ink);
        font-family: var(--font-mono); font-size: 15.5px;
      }
      /* Highlight: the marker, with its own ink, radius 4. */
      #root .bn-editor mark,
      #root .bn-editor [data-style-type="backgroundColor"][data-value="yellow"] {
        padding: 1px 3px; border-radius: 4px;
        background: var(--marker); color: var(--marker-ink);
      }
      /* To-dos: an 18 box (the app's Checkbox, in CSS) in a 44 row. Unchecked
         is a 1.5px ink faint outline; checked is an ink fill with an
         on-accent tick; done text is ink soft with a faint line through. */
      #root .bn-block-content[data-content-type="checkListItem"] { min-height: 40px; align-items: center; }
      #root .bn-block-content[data-content-type="checkListItem"] > div:first-child {
        display: flex; align-items: center; height: auto; margin-inline-end: 12px;
      }
      #root .bn-block-content[data-content-type="checkListItem"] input[type="checkbox"] {
        -webkit-appearance: none; appearance: none; position: relative;
        width: 20px; height: 20px; margin: 0; box-sizing: border-box; flex: none;
        border: 1.5px solid var(--ink-faint); border-radius: 5px;
        background: transparent; cursor: pointer;
      }
      #root .bn-block-content[data-content-type="checkListItem"] input[type="checkbox"]:checked {
        background: var(--accent); border-color: var(--accent);
      }
      #root .bn-block-content[data-content-type="checkListItem"] input[type="checkbox"]:checked::after {
        content: ""; position: absolute; left: 5.5px; top: 2px; width: 5px; height: 10px;
        border: solid var(--on-accent); border-width: 0 2px 2px 0;
        transform: rotate(45deg);
      }
      #root .bn-block-content[data-content-type="checkListItem"] input[type="checkbox"]:focus-visible {
        outline: 2px solid var(--accent); outline-offset: 2px;
      }
      #root .bn-block-content[data-content-type="checkListItem"][data-checked="true"] .bn-inline-content {
        color: var(--ink-soft); text-decoration: line-through; text-decoration-color: var(--ink-faint);
      }
      /* Quote: a 2px ink rule, italic 20 / 1.45 in ink. */
      #root .bn-editor [data-content-type="quote"] blockquote,
      #root .bn-editor blockquote {
        margin: 0; padding: 2px 0 2px 18px;
        border: none; border-left: 2px solid var(--ink); border-radius: 0;
        background: none; color: var(--ink);
        font-size: 20px; line-height: 1.45; font-style: italic;
      }
      /* Code block: a sunken well with a soft line, radius 12, its language
         over the code in Inter (BlockNote's own picker, restyled). */
      #root .bn-block-content[data-content-type="codeBlock"] {
        position: relative; margin: 4px 0; padding: 32px 16px 14px; box-sizing: border-box; max-width: 100%;
        border: 1px solid var(--hairline-soft); border-radius: 12px;
        background: var(--surface-sunken); color: var(--ink-body);
      }
      #root .bn-block-content[data-content-type="codeBlock"]::before {
        content: "Code"; position: absolute; top: 10px; left: 16px;
        color: var(--ink-soft); font: 400 12px/1 var(--font-sans); pointer-events: none;
      }
      #root .bn-block-content[data-content-type="codeBlock"][data-language]::before { content: attr(data-language); }
      #root .bn-block-content[data-content-type="codeBlock"]:has(select)::before { content: none; }
      #root .bn-block-content[data-content-type="codeBlock"] > div > select {
        top: 6px; left: 12px; height: 24px; padding: 0 4px; border-radius: 6px;
        color: var(--ink-soft); font: 400 12px/1 var(--font-sans); opacity: 1;
      }
      #root .bn-block-content[data-content-type="codeBlock"] > pre {
        margin: 0; padding: 0; border: none; background: transparent; color: inherit;
        font-family: var(--font-mono); font-size: 14px; line-height: 1.65; white-space: pre-wrap;
      }
      #root .bn-block-content[data-content-type="codeBlock"] pre code {
        padding: 0; background: none; font: inherit; color: inherit;
      }
      /* Table: no outer box; header cells Inter 13 / 500 ink soft, soft row lines. */
      #root .bn-editor [data-content-type="table"] table { border-collapse: collapse; border: none; }
      #root .bn-editor [data-content-type="table"] .tableWrapper { padding-left: 0; padding-right: 0; margin-left: 0; overflow-x: auto; }
      #root .bn-editor [data-content-type="table"] th,
      #root .bn-editor [data-content-type="table"] td {
        border: none; border-bottom: 1px solid var(--hairline-soft); padding: 8px 12px 8px 0;
      }
      #root .bn-editor [data-content-type="table"] th {
        color: var(--ink-soft); font: 500 13px/1.4 var(--font-sans); text-align: left;
      }
      /* Divider: one soft line. Image: radius 10. */
      #root .bn-editor [data-content-type="divider"] hr,
      #root .bn-editor hr { border: none; border-top: 1px solid var(--hairline-soft); }
      #root .bn-editor [data-content-type="image"] img { border-radius: 10px; }

      /* Math (mirrors MATH_CSS in packages/editor/src/math.tsx). */
      .math-block { margin: 10px 0; padding: 8px 12px; border-radius: 12px; overflow-x: auto; text-align: center; }
      .math-inline { display: inline; }
      .math-render { cursor: pointer; border-radius: 4px; }
      .math-empty { cursor: pointer; color: var(--ink-faint); font-style: italic; }
      .math-source {
        width: 100%; min-height: 64px; box-sizing: border-box;
        border: 1px solid var(--hairline); border-radius: 8px; padding: 8px 10px;
        background: var(--surface-sunken); color: var(--ink);
        font-family: var(--font-mono); font-size: 16px;
      }
      .math-inline .math-source { width: auto; min-height: 0; padding: 1px 6px; display: inline-block; }
      .katex-error { color: var(--danger); font-family: var(--font-mono); }
      #fallback {
        position: fixed; inset: 0; display: flex; flex-direction: column;
        align-items: center; justify-content: center; gap: 14px; padding: 24px;
        text-align: center; color: var(--ink-soft); background: var(--surface);
        font: 400 16px/1.4 var(--font-sans);
      }
      #fallback button {
        min-height: 48px; padding: 12px 20px; font: 500 16px/1 var(--font-sans);
        border: none; border-radius: 12px; background: var(--accent); color: var(--on-accent);
      }
      /*
        Slash menu + link-note picker (mobile parity for docs/features/
        editor-slash-commands.md): the shared menu look (surface, radius 12,
        hairline ring, the floating shadow), 48 rows in Inter.
      */
      #slash {
        /* fixed, not absolute: this menu is positioned from referencePos, a
           viewport-relative getBoundingClientRect, and clamped to the visible
           band, both of which are layout-viewport coordinates and so are what
           fixed means. As absolute it was placed scrollY too high on any
           scrolled note. */
        position: fixed; z-index: 20; min-width: 220px; max-width: 320px;
        max-height: 280px; overflow-y: auto; background: var(--surface); color: var(--ink);
        border: 1px solid var(--hairline); border-radius: 12px; padding: 6px;
        box-shadow: var(--shadow-floating);
        font-family: var(--font-sans);
        -webkit-overflow-scrolling: touch;
      }
      #slash .item {
        display: flex; align-items: center; gap: 10px; width: 100%;
        min-height: 48px; padding: 8px 12px; border-radius: 8px; cursor: pointer;
        font-size: 16px; font-weight: 500; box-sizing: border-box;
      }
      #slash .item.active, #slash .item:active { background: var(--accent-wash); }
      #slash .item .title { flex: 1; }
      #slash .item .sub { color: var(--ink-soft); font-size: 13px; font-weight: 400; }
      #slash .group { padding: 8px 12px 4px; font-size: 13px; font-weight: 500; color: var(--ink-soft); }
      #slash .empty { padding: 12px; color: var(--ink-soft); font-size: 15px; }
      /* Link-note picker as a bottom sheet, mirroring the RN Sheet. */
      #linkpick-scrim { position: fixed; inset: 0; z-index: 30; background: var(--scrim); }
      #linkpick {
        position: fixed; left: 0; right: 0; bottom: 0; z-index: 31;
        background: var(--surface); color: var(--ink); border-top-left-radius: 20px;
        border-top-right-radius: 20px; padding: 20px; padding-bottom: 32px;
        max-height: 70%; display: flex; flex-direction: column; gap: 12px;
        box-shadow: var(--shadow-floating); font-family: var(--font-sans);
      }
      #linkpick .grabber { align-self: center; width: 40px; height: 4px; border-radius: 999px; background: var(--hairline); margin-bottom: 4px; }
      #linkpick .head { font-family: var(--font-serif); font-size: 24px; font-weight: 600; }
      #linkpick input {
        min-height: 48px; border: 1px solid var(--hairline); border-radius: 12px;
        padding: 8px 12px; font: 400 16px/1.3 var(--font-sans); color: var(--ink); background: var(--raised);
        box-sizing: border-box; width: 100%;
      }
      #linkpick input:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
      #linkpick .list { overflow-y: auto; -webkit-overflow-scrolling: touch; }
      #linkpick .lbl { font-size: 13px; font-weight: 500; color: var(--ink-soft); margin: 4px 0; }
      #linkpick .row {
        display: flex; align-items: center; gap: 10px; min-height: 48px;
        padding: 8px; border-radius: 8px; cursor: pointer; font-size: 16px; font-weight: 500;
      }
      #linkpick .row:active { background: var(--accent-wash); }
      #linkpick .row .ricon { width: 22px; text-align: center; color: var(--ink-faint); }
      #linkpick .row .ricon svg { vertical-align: middle; }
      #linkpick .row .rtitle { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      #linkpick .state { padding: 12px 4px; color: var(--ink-soft); font-size: 15px; }
      /*
        Read-only version-history preview (docs/features/version-history.md §5).
        A full-cover overlay hosting a throwaway BlockNote editor bound to the
        checkpoint's state; it never touches the live doc/fragment underneath.
      */
      #preview {
        position: fixed; inset: 0; z-index: 40; background: var(--surface); overflow-y: auto;
        -webkit-overflow-scrolling: touch;
      }
      #preview-root { min-height: 100%; }
      #preview .bn-editor { padding-inline: var(--gutter); }
      /* Suppress editing affordances so the preview reads as read-only. */
      #preview .bn-side-menu, #preview [data-content-type] .bn-drag-handle { display: none !important; }

      /*
        Callout block (Notion/GitHub-alert). Mirrors packages/editor CALLOUT_CSS
        against this document's own token block (the WebView has no CSS vars from
        the RN theme): a tint fill, the text in the tint's ink, an 18 icon in its
        solid, radius 12, no border. Note is blue, tip green, warning amber,
        important violet, caution rose. Config parity with web is what matters
        for CRDT sync; styling is per-platform.
      */
      .callout {
        display: flex; gap: 12px; align-items: flex-start;
        margin: 6px 0; padding: 13px 16px; border: none; border-radius: 12px;
        background: var(--t-bg); color: var(--t-ink);
        font-size: 17px; line-height: 1.5;
      }
      .callout .callout-icon-wrap {
        flex: none; display: flex; align-items: center; justify-content: center;
        height: 25.5px; color: var(--t-solid); user-select: none;
      }
      .callout .callout-icon { display: block; width: 18px; height: 18px; }
      .callout .callout-body { flex: 1; min-width: 0; }
      .callout .callout-body > * { margin: 0; }
      .callout-note { --t-bg: var(--tint-blue-bg); --t-ink: var(--tint-blue-ink); --t-solid: var(--tint-blue-solid); }
      .callout-tip { --t-bg: var(--tint-green-bg); --t-ink: var(--tint-green-ink); --t-solid: var(--tint-green-solid); }
      .callout-warning { --t-bg: var(--tint-amber-bg); --t-ink: var(--tint-amber-ink); --t-solid: var(--tint-amber-solid); }
      .callout-important { --t-bg: var(--tint-violet-bg); --t-ink: var(--tint-violet-ink); --t-solid: var(--tint-violet-solid); }
      .callout-caution { --t-bg: var(--tint-rose-bg); --t-ink: var(--tint-rose-ink); --t-solid: var(--tint-rose-solid); }

      /*
        Selection action bar (mobile stand-in for the web formatting toolbar):
        a raised strip with 44 targets in Inter. A choice the selection already
        has (it is already a quote) is pressed: the accent wash fill.
      */
      #selbar {
        position: fixed;
        left: 50%;
        bottom: 14px;
        transform: translateX(-50%);
        display: none;
        gap: 2px;
        padding: 4px;
        border: 1px solid var(--hairline);
        border-radius: 14px;
        background: var(--raised);
        box-shadow: var(--shadow-floating);
        z-index: 40;
      }
      #selbar.show { display: flex; }
      #selbar button {
        min-width: 44px;
        height: 44px;
        border: none;
        background: none;
        color: var(--ink);
        font: 500 14px/1 var(--font-sans);
        padding: 0 12px;
        border-radius: 10px;
        white-space: nowrap;
      }
      #selbar button:active, #selbar button[aria-pressed="true"] { background: var(--accent-wash); }
    </style>
  </head>
  <body>
    <div id="root">
      <header id="pagehead" hidden>
        <div id="pageicon" class="page-icon-tile" aria-hidden="true" hidden></div>
        <h1 class="page-title-h"><textarea id="pagetitle" rows="1" placeholder="Untitled" aria-label="Page title" spellcheck="true" enterkeyhint="next"></textarea></h1>
        <div id="pagemeta" class="page-meta"></div>
      </header>
      <div id="editor-host"></div>
    </div>
    <div id="preview" style="display:none"><div id="preview-root"></div></div>
    <div id="slash" style="display:none"></div>
    <div id="fallback"><span id="fbmsg">Loading editor…</span><button id="retry" style="display:none" onclick="location.reload()">Retry</button></div>
    <script>
      // Classic (non-module) script: if the module below fails to load its
      // esm.sh assets (offline / CDN hiccup), the module body never runs — so this
      // timeout swaps the overlay to a Retry prompt instead of a blank screen.
      window.__editorMounted = false;
      setTimeout(function () {
        if (window.__editorMounted) return;
        var msg = document.getElementById("fbmsg");
        var btn = document.getElementById("retry");
        if (msg) msg.textContent = "Couldn't load the editor. Check your connection.";
        if (btn) btn.style.display = "block";
      }, 12000);
    </script>
    <script type="module">
      import * as Y from "yjs";
      import { fromBase64, toBase64 } from "https://esm.sh/lib0@0.2.117/buffer";
      import {
        BlockNoteEditor,
        BlockNoteSchema,
        createBlockSpec,
        createInlineContentSpec,
        defaultBlockSpecs,
        defaultInlineContentSpecs,
        SuggestionMenu,
        getDefaultSlashMenuItems,
        filterSuggestionItems,
      } from "https://esm.sh/@blocknote/core@0.54.0?external=yjs";
      import katex from "https://esm.sh/katex@0.16.47";
      import { withCollaboration } from "https://esm.sh/@blocknote/core@0.54.0/yjs?external=yjs";
      import { Awareness } from "https://esm.sh/y-protocols@1.0.7/awareness?external=yjs";

      /* ------------------------------------------------------- Callout ---- */
      // Notion/GitHub-alert callout block. Its CONFIG (type, propSchema, content)
      // MUST match the web editor byte-for-byte (packages/editor/src/callout.tsx
      // CALLOUT_CONFIG) or the shared Yjs schema desyncs across web/mobile.
      const CALLOUT_KINDS = ["note", "tip", "warning", "important", "caution"];
      const CALLOUT_CONFIG = {
        type: "callout",
        propSchema: { kind: { default: "note", values: CALLOUT_KINDS } },
        content: "inline",
      };
      // Feather-style icon inner-paths per kind (mirror callout.tsx CALLOUT_ICON_PATHS).
      const CALLOUT_ICONS = {
        note: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
        tip: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4 12 14.01l-3-3"/>',
        warning: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4M12 17h.01"/>',
        important: '<path d="M7.86 2h8.28L22 7.86v8.28L16.14 22H7.86L2 16.14V7.86L7.86 2Z"/><path d="M12 8v4M12 16h.01"/>',
        caution: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
      };
      function calloutIconSvg(kind) {
        const paths = CALLOUT_ICONS[kind] || CALLOUT_ICONS.note;
        return '<svg class="callout-icon" viewBox="0 0 24 24" width="20" height="20" ' +
          'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
          'stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
      }
      // Vanilla block spec: render returns { dom, contentDOM }. createBlockSpec
      // returns a factory (options?) => BlockSpec in 0.54, so we invoke it below.
      const calloutBlockFactory = createBlockSpec(CALLOUT_CONFIG, {
        render: (block) => {
          const kind = (block.props && block.props.kind) || "note";
          const dom = document.createElement("div");
          dom.className = "callout callout-" + kind;
          dom.setAttribute("data-kind", kind);
          const iconWrap = document.createElement("div");
          iconWrap.className = "callout-icon-wrap";
          iconWrap.setAttribute("contenteditable", "false");
          iconWrap.innerHTML = calloutIconSvg(kind);
          const body = document.createElement("div");
          body.className = "callout-body";
          dom.appendChild(iconWrap);
          dom.appendChild(body);
          return { dom, contentDOM: body };
        },
      });
      /* ---------------------------------------------------------- Math ---- */
      // KaTeX-rendered display blocks and inline math. Both CONFIGS must match
      // the web editor byte-for-byte (packages/editor/src/math.tsx
      // MATH_BLOCK_CONFIG / MATH_INLINE_CONFIG) or the shared Yjs schema
      // desyncs across web/mobile.
      const MATH_BLOCK_CONFIG = {
        type: "math",
        propSchema: { latex: { default: "" } },
        content: "none",
      };
      const MATH_INLINE_CONFIG = {
        type: "inlineMath",
        propSchema: { latex: { default: "" } },
        content: "none",
      };

      // throwOnError:false is load-bearing, not defensive: pasted math is often
      // malformed and must degrade to visible red source, never take the editor
      // down. Mirrors renderMathHtml in math.tsx.
      function renderMathHtml(latex, displayMode) {
        try {
          return katex.renderToString(latex || "", {
            displayMode: displayMode,
            throwOnError: false,
            errorColor: "#c4392b",
            strict: false,
          });
        } catch (e) {
          const span = document.createElement("span");
          span.textContent = latex || "";
          return span.outerHTML;
        }
      }

      /*
       * Set by the insertion sites (the /math item and the "$$" input rule) just
       * before they create a block, and consumed by that block's first render,
       * which is the only one that should open its source field. Without it,
       * every existing empty formula (one synced from a peer, one re-rendered on
       * load) would raise the soft keyboard and steal the caret.
       */
      let mathJustInserted = false;
      function markMathInserted() { mathJustInserted = true; }
      function consumeMathInsertion() {
        const was = mathJustInserted;
        mathJustInserted = false;
        return was;
      }

      // Tapping a formula opens its LaTeX in a field; blur commits. Shared by
      // the block and the inline spec so the two behave identically.
      function mathDom(latex, displayMode, commit) {
        const dom = document.createElement(displayMode ? "div" : "span");
        dom.className = displayMode ? "math-block" : "math-inline";
        dom.setAttribute("contenteditable", "false");

        const show = () => {
          dom.innerHTML = "";
          const view = document.createElement("span");
          if (latex) {
            view.className = "math-render";
            view.innerHTML = renderMathHtml(latex, displayMode);
          } else {
            view.className = "math-empty";
            view.textContent = "Empty formula";
          }
          view.addEventListener("click", (e) => { e.stopPropagation(); edit(); });
          dom.appendChild(view);
        };

        const edit = () => {
          dom.innerHTML = "";
          const field = document.createElement(displayMode ? "textarea" : "input");
          field.className = "math-source";
          field.value = latex;
          field.setAttribute("aria-label", "LaTeX source");
          field.addEventListener("blur", () => {
            const next = field.value.trim();
            latex = next;
            commit(next);
            show();
          });
          dom.appendChild(field);
          field.focus();
        };

        show();
        // Only the formula this client just inserted opens straight into its
        // source field, and never in a read-only render.
        if (!latex && editable && consumeMathInsertion()) edit();
        return dom;
      }

      const mathBlockFactory = createBlockSpec(MATH_BLOCK_CONFIG, {
        render: (block, editor) => {
          const latex = (block.props && block.props.latex) || "";
          const dom = mathDom(latex, true, (next) => {
            try {
              if (!next) editor.removeBlocks([block]);
              else editor.updateBlock(block, { props: { latex: next } });
            } catch {}
          });
          return { dom };
        },
      });

      const inlineMathSpec = createInlineContentSpec(MATH_INLINE_CONFIG, {
        render: (inlineContent, updateInlineContent) => {
          const latex = (inlineContent.props && inlineContent.props.latex) || "";
          const dom = mathDom(latex, false, (next) => {
            // An inline node cannot delete itself through updateInlineContent,
            // so committing "" would strand an "Empty formula" chip that tapping
            // only reopens. Refuse it; backspace removes the node as usual.
            if (!next) return;
            try {
              updateInlineContent({ type: "inlineMath", props: { latex: next } });
            } catch {}
          });
          return { dom };
        },
      });

      // Shared schema: default blocks + our callout + math (matches web
      // schema.ts). Every entry here is part of the CRDT contract.
      const bnSchema = BlockNoteSchema.create({
        blockSpecs: {
          ...defaultBlockSpecs,
          callout: calloutBlockFactory(),
          math: mathBlockFactory(),
        },
        inlineContentSpecs: {
          ...defaultInlineContentSpecs,
          inlineMath: inlineMathSpec,
        },
      });

      // GitHub-alert marker helpers, mirroring callout.tsx parseCalloutMarker
      // (including the Obsidian alias vocabulary and fold suffix tolerance).
      const CALLOUT_ALIASES = {
        info: "note", todo: "note", abstract: "note", summary: "note",
        tldr: "note", quote: "note", cite: "note", example: "note",
        hint: "tip", success: "tip", check: "tip", done: "tip",
        attention: "warning", question: "warning", help: "warning", faq: "warning",
        danger: "caution", error: "caution", failure: "caution", fail: "caution",
        missing: "caution", bug: "caution",
      };
      const CALLOUT_MARKER_RE = /^(?:>\\s*)?\\[!(\\w+)\\][+-]?\\s$/i;
      function calloutKindFromText(text) {
        const m = CALLOUT_MARKER_RE.exec(text);
        if (!m) return null;
        const k = m[1].toLowerCase();
        if (CALLOUT_KINDS.indexOf(k) !== -1) return k;
        // Own-property check so "[!constructor]" can't walk the prototype chain.
        return Object.prototype.hasOwnProperty.call(CALLOUT_ALIASES, k) ? CALLOUT_ALIASES[k] : null;
      }

      // The editor's contenteditable root, or null if the view is not ready.
      function editorDom(editor) {
        try {
          return (editor._tiptapEditor && editor._tiptapEditor.view && editor._tiptapEditor.view.dom) || null;
        } catch {
          return null;
        }
      }

      // Input rule: on the trailing space after "[!kind]" at the start of an
      // empty paragraph, convert it to a callout. Implemented as a keydown on the
      // editor DOM (the WebView bundle has no prosemirror-inputrules import), so
      // it mirrors the web editor's behavior closely without extra deps.
      function setupCalloutInputRule(editor) {
        const dom = editorDom(editor);
        if (!dom) return;
        dom.addEventListener("keydown", (e) => {
          if (e.key !== " " && e.key !== "Spacebar") return;
          let block;
          try { block = editor.getTextCursorPosition().block; } catch { return; }
          if (block.type && block.type !== "paragraph") return;
          let text = "";
          try {
            const c = block.content;
            if (Array.isArray(c)) text = c.map((n) => (n && n.text) || "").join("");
          } catch {}
          const kind = calloutKindFromText(text + " ");
          if (!kind) return;
          e.preventDefault();
          try { editor.updateBlock(block, { type: "callout", props: { kind: kind } }); } catch {}
        }, true);
      }

      // Input rule: "$$" then a space at the start of an empty paragraph makes
      // it a math block. Same keydown approach as the callout rule, for the same
      // reason (no prosemirror-inputrules in the WebView bundle).
      //
      // The web editor also has an inline "$ … $" rule; that one rewrites a text
      // range, which needs the ProseMirror transaction, so it has no keydown
      // equivalent. Inline math still reaches mobile through pasted or synced
      // Markdown, and renders and edits identically once there.
      function setupMathInputRule(editor) {
        const dom = editorDom(editor);
        if (!dom) return;
        dom.addEventListener("keydown", (e) => {
          if (e.key !== " " && e.key !== "Spacebar") return;
          let block;
          try { block = editor.getTextCursorPosition().block; } catch { return; }
          if (block.type && block.type !== "paragraph") return;
          let text = "";
          try {
            const c = block.content;
            if (Array.isArray(c)) text = c.map((n) => (n && n.text) || "").join("");
          } catch {}
          if (text !== "$$") return;
          e.preventDefault();
          markMathInserted();
          try { editor.updateBlock(block, { type: "math", props: { latex: "" } }); } catch {}
        }, true);
      }

      // Typing "---" on an empty line: divider, with the caret on a new line
      // below it. BlockNote's own rule leaves a node selection on the divider and
      // no block after it, so the caret disappears and the view jumps to the top.
      // This takes the third dash first (beforeinput, which software keyboards
      // fire where keydown says Unidentified) and builds the final state in one
      // transaction. Anything but a paragraph holding exactly "--" with the caret
      // at its end falls through to BlockNote. Mirrors
      // packages/editor/src/dividerInputRule.ts.
      function setupDividerInputRule(editor) {
        const dom = editorDom(editor);
        if (!dom) return;
        const tiptap = editor._tiptapEditor;
        dom.addEventListener("beforeinput", (e) => {
          if (e.inputType !== "insertText" || e.data !== "-" || e.isComposing) return;
          // Writes below bypass ProseMirror's editable guard, and a
          // non-cancelable event would insert the dash after the caret moved.
          if (!e.cancelable || editor.isEditable === false) return;
          try {
            if (!editor.schema.blockSchema.divider) return;
            const sel = tiptap.state.selection;
            if (!sel.empty || sel.$from.parentOffset !== sel.$from.parent.content.size) return;
            const block = editor.getTextCursorPosition().block;
            if (block.type !== "paragraph" || !Array.isArray(block.content)) return;
            // A parent's new line would land after its subtree, not below the divider.
            if (block.children && block.children.length) return;
            if (!block.content.every((n) => n && n.type === "text")) return;
            if (block.content.map((n) => n.text || "").join("") !== "--") return;
            // Dispatches once, when the callback returns: a throw leaves the
            // document untouched and the dash falls through to BlockNote.
            editor.transact(() => {
              const inserted = editor.insertBlocks([{ type: "paragraph" }], block, "after");
              editor.updateBlock(block, { type: "divider", content: [] });
              if (inserted[0]) editor.setTextCursorPosition(inserted[0], "start");
            });
            e.preventDefault();
          } catch {}
        }, true);
      }

      // iPad Return while autocorrect or predictive text is pending arrives as
      // keydown keyCode 229. ProseMirror ignores that keydown, so WebKit runs its
      // native contenteditable split: an empty line above, caret left at the
      // start of the line. This catches that default insertParagraph and runs
      // the editor's own Enter instead, so lists, checklists and other block
      // specific Enter behavior stay the same.
      //
      // It must stay out of the plain Return path. On iOS ProseMirror does not
      // handle Enter at keydown either: for keyCode 13 it lets the native split
      // happen, recognizes it in the DOM observer and replaces it with its own
      // Enter, with a 200ms fallback (view.input.lastIOSEnter) that replays
      // Enter if no split was seen. Cancelling that split and replaying here
      // would make the fallback fire too and insert two paragraphs. So the shim
      // only engages when the last keydown was 229 or there was no keydown.
      function setupParagraphInputShim(editor) {
        const dom = editorDom(editor);
        if (!dom) return;
        const view = editor._tiptapEditor.view;
        let lastKeyCode = null;
        dom.addEventListener("keydown", (e) => { lastKeyCode = e.keyCode; }, true);
        dom.addEventListener("beforeinput", (e) => {
          if (e.inputType !== "insertParagraph") return;
          if (!editable) return;
          if (lastKeyCode !== null && lastKeyCode !== 229) return;
          // A non-cancelable event would still run WebKit's own split after
          // ours, inserting the paragraph twice. Leave those to WebKit.
          if (!e.cancelable) return;
          // Never dispatch mid-composition: that can duplicate or drop the word
          // being composed. WebKit keeps its native behavior in that case.
          if (view.composing) return;
          let handled = false;
          try {
            // The same call ProseMirror's own iOS Enter fallback makes. Unlike
            // tiptap's keyboardShortcut command, it reports whether a handler
            // took the key, so an unclaimed Return is never swallowed.
            const enter = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true });
            handled = !!view.someProp("handleKeyDown", (f) => f(view, enter));
          } catch (err) {
            send({ type: "console", level: "error", text: "enter shim failed: " + err });
          }
          if (!handled) return;
          e.preventDefault();
          // Internal ProseMirror state: make sure no pending iOS Enter fallback
          // replays on top of ours. Skipped when the field does not exist.
          try {
            if (view.input && "lastIOSEnter" in view.input) view.input.lastIOSEnter = 0;
          } catch {}
        }, true);
      }

      /*
       * Markdown paste, for the nodes BlockNote does not know about. Mirrors
       * packages/editor/src/markdownPaste.ts.
       *
       * Not a general takeover: BlockNote's own markdown paste stays in charge
       * and this only intervenes when the clipboard holds "$$ … $$", an inline
       * "$ … $" run, or a "> [!kind]" marker, which it would otherwise land as
       * literal text. Pasting is how a formula-heavy note usually arrives.
       */
      // What, if anything, in this text needs our converter. Inline is reported
      // separately from the block-level constructs because the two justify
      // different amounts of interference (see the handler). The inline test
      // asks the importer's own predicate, per line, so it cannot match a run
      // spanning a newline that the importer would never convert.
      function classifyPaste(text) {
        if (!text) return "none";
        if (/^[ \\t]*\\$\\$/m.test(text)) return "block";
        if (/^[ \\t]*>[ \\t]*\\[!\\w+\\]/m.test(text)) return "block";
        for (const line of text.split("\\n")) {
          MATH_INLINE_RE.lastIndex = 0;
          for (let m = MATH_INLINE_RE.exec(line); m; m = MATH_INLINE_RE.exec(line)) {
            if (!MATH_NOT_RE.test(m[2])) return "inline";
          }
        }
        return "none";
      }

      function setupMarkdownPaste(editor) {
        const dom = editorDom(editor);
        if (!dom) return;
        dom.addEventListener("paste", (e) => {
          // Writes through replaceBlocks/insertBlocks rather than ProseMirror,
          // so BlockNote's own editable guard does not cover it.
          if (!editable) return;
          let text = "";
          try { text = (e.clipboardData && e.clipboardData.getData("text/plain")) || ""; } catch {}
          const kind = classifyPaste(text);
          if (kind === "none") return; // BlockNote handles it

          let current = null;
          try { current = editor.getTextCursorPosition().block; } catch { return; }
          // Never take over a paste into code: "export PATH=$PATH:$HOME/bin"
          // looks like inline math by any delimiter rule, and the point of a
          // code block is that its contents are not interpreted.
          if (current && current.type === "codeBlock") return;

          // Inline math alone is not worth discarding a rich paste for:
          // preventing the default throws away the text/html flavour.
          let types = [];
          try { types = (e.clipboardData && e.clipboardData.types) || []; } catch {}
          if (kind === "inline" && Array.prototype.indexOf.call(types, "text/html") !== -1) return;

          // The parse is async and the default cannot be prevented once the
          // event returns, so commit here; a failed parse leaves the document
          // unchanged rather than half-pasted.
          e.preventDefault();
          (async () => {
            try {
              const blocks = await calloutMarkdownToBlocks(editor, text);
              if (!blocks || !blocks.length) return;

              // One paragraph is inline content, and belongs at the caret
              // rather than as a new block after it. Also what keeps a
              // mid-sentence paste from jumping to the end of the paragraph.
              const sole = blocks.length === 1 ? blocks[0] : null;
              if (sole && sole.type === "paragraph" && Array.isArray(sole.content) && editor.insertInlineContent) {
                editor.insertInlineContent(sole.content);
                return;
              }

              // Pasting over a selection replaces it, as BlockNote would have.
              let selected = null;
              try { selected = editor.getSelection() && editor.getSelection().blocks; } catch {}
              if (Array.isArray(selected) && selected.length > 0) {
                editor.replaceBlocks(selected, blocks);
                return;
              }

              let empty = false;
              try {
                const md = await calloutBlocksToMarkdown(editor, [current]);
                empty = md.trim() === "";
              } catch {}
              if (empty) editor.replaceBlocks([current], blocks);
              else editor.insertBlocks(blocks, current, "after");
            } catch (err) {
              send({ type: "console", level: "error", text: "markdown paste failed: " + err });
            }
          })();
        }, true);
      }

      // Ctrl/Cmd+A, Notion-style: first press selects the current block's
      // content; when the block is already fully selected (or empty), select
      // the whole document. Capture-phase so it beats ProseMirror's handler.
      // Mirrors packages/editor/src/selectAll.ts.
      function setupSelectAll(editor) {
        const dom = editorDom(editor);
        if (!dom) return;
        const tiptap = editor._tiptapEditor;
        dom.addEventListener("keydown", (e) => {
          if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
          if (e.key !== "a" && e.key !== "A") return;
          let sel;
          try { sel = tiptap.state.selection; } catch { return; }
          e.preventDefault();
          try {
            const start = sel.$from.start();
            const end = sel.$from.end();
            const emptyBlock = start === end;
            const coversBlock = sel.from <= start && sel.to >= end && sel.to > sel.from;
            if (emptyBlock || coversBlock) tiptap.commands.selectAll();
            else tiptap.commands.setTextSelection({ from: start, to: end });
          } catch {
            try { tiptap.commands.selectAll(); } catch {}
          }
        }, true);
      }

      // Global Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z / Ctrl/Cmd+Y redo (hardware
      // keyboards / iPad). Window-level capture so it works regardless of
      // focus; routes to the Yjs UndoManager (only LOCAL changes are undone).
      // Mirrors packages/editor/src/undoShortcut.ts.
      function setupUndoShortcut(editor) {
        // Drive the UndoManager directly: editor.undo() goes through
        // BlockNote's extension registry, which looks up yUndo then history and
        // throws when neither is found, and withCollaboration deliberately
        // disables history. That path has one point of failure and no fallback.
        const viewOf = () => {
          try { return editor.prosemirrorView || (editor._tiptapEditor && editor._tiptapEditor.view); } catch { return null; }
        };
        /*
         * Find the UndoManager by scanning plugin states, not via
         * yUndoPluginKey. A PluginKey matches by identity, and importing
         * y-prosemirror from the CDN alongside the copy BlockNote bundles would
         * give us a different instance whose key never matches: the same class
         * of bug as the "single shared yjs" note at the top of this file, and
         * the failure mode is exactly the silent no-op this change removes.
         */
        const undoManagerOf = (view) => {
          const plugins = view && view.state && view.state.plugins;
          if (!Array.isArray(plugins)) return null;
          for (const plugin of plugins) {
            try {
              const st = plugin && plugin.getState && plugin.getState(view.state);
              if (st && st.undoManager && typeof st.undoManager.undo === "function") return st.undoManager;
            } catch {}
          }
          return null;
        };
        window.addEventListener("keydown", (e) => {
          if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
          if (e.target && e.target.id === "pagetitle") return;
          const key = String(e.key || "").toLowerCase();
          const isUndo = key === "z" && !e.shiftKey;
          const isRedo = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
          if (!isUndo && !isRedo) return;
          e.preventDefault();
          try {
            const manager = undoManagerOf(viewOf());
            if (manager) {
              if (isUndo) manager.undo();
              else manager.redo();
              return;
            }
            if (isUndo) editor.undo && editor.undo();
            else editor.redo && editor.redo();
          } catch (err) {
            // Reported rather than swallowed: a silent catch on a user-facing
            // shortcut is how "Ctrl+Z does nothing" stayed undiagnosable.
            send({ type: "console", level: "error", text: "undo failed: " + err });
          }
        }, true);
      }

      // Selection action bar: shown while a non-empty text selection exists.
      // Turn into callout/quote in place, copy the selection as Markdown (via
      // RN's clipboard), or hand the selected text to the Assist drawer.
      // Mobile parity for packages/editor/src/formattingToolbar.tsx.
      function setupSelectionToolbar(editor) {
        const tiptap = editor._tiptapEditor;
        if (!tiptap) return;

        const bar = document.createElement("div");
        bar.id = "selbar";
        const mkBtn = (label, fn) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = label;
          // mousedown so the tap doesn't collapse the selection first.
          b.addEventListener("mousedown", (e) => { e.preventDefault(); fn(); });
          bar.appendChild(b);
          return b;
        };

        const selectedBlocks = () => {
          try {
            const sel = editor.getSelection && editor.getSelection();
            if (sel && Array.isArray(sel.blocks) && sel.blocks.length) return sel.blocks;
          } catch {}
          try { return [editor.getTextCursorPosition().block]; } catch { return []; }
        };
        const turnInto = (type, props) => {
          for (const block of selectedBlocks()) {
            try { editor.updateBlock(block, props ? { type, props } : { type }); } catch {}
          }
        };

        const calloutBtn = mkBtn("Callout", () => turnInto("callout", { kind: "note" }));
        const quoteBtn = mkBtn("Quote", () => turnInto("quote"));
        // The format the selection already has shows pressed (the accent wash).
        const markPressed = () => {
          const blocks = selectedBlocks();
          const all = (type) => blocks.length > 0 && blocks.every((b) => b && b.type === type);
          calloutBtn.setAttribute("aria-pressed", all("callout") ? "true" : "false");
          quoteBtn.setAttribute("aria-pressed", all("quote") ? "true" : "false");
        };
        mkBtn("Copy MD", () => {
          (async () => {
            try {
              const md = await calloutBlocksToMarkdown(editor, selectedBlocks());
              send({ type: "copyMarkdown", text: String(md || "").trim() });
            } catch {}
          })();
        });
        // Always created; shown only when the server reports an AI provider
        // (aiAvailable arrives from RN after mount).
        const aiBtn = document.createElement("button");
        aiBtn.textContent = "Ask AI";
        aiBtn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          let text = "";
          try { text = String(window.getSelection() || ""); } catch {}
          send({ type: "askAi", text: text.trim() });
        });
        bar.appendChild(aiBtn);
        document.body.appendChild(bar);

        let timer = null;
        document.addEventListener("selectionchange", () => {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            let show = false;
            try {
              const sel = tiptap.state.selection;
              show = editable && sel && sel.to > sel.from;
            } catch {}
            aiBtn.style.display = aiAvailable ? "" : "none";
            if (show) { try { markPressed(); } catch {} }
            bar.className = show ? "show" : "";
          }, 150);
        });
      }

      // Uppercase GitHub label for a kind (mirrors callout.tsx calloutLabel).
      function calloutLabel(kind) { return String(kind || "note").toUpperCase(); }

      /* ------------------------------------------ math markdown port ---- */
      // Mirrors packages/editor/src/mathMarkdown.ts; keep the two in sync.
      // Sentinels rather than raw "$…$" text because the markdown serializer
      // escapes backslashes, and a LaTeX body is mostly backslashes.
      const mathBlockSentinel = (i) => "@@MATHB-" + i + "@@";
      const mathInlineSentinel = (i) => "@@MATHI-" + i + "@@";
      // A fenced code block opens or closes here.
      const MATH_FENCE_RE = /^\\s*(?:\`\`\`|~~~)/;
      const mathSentinelRe = (kind, i) =>
        new RegExp("\\\\\\\\?@\\\\\\\\?@MATH" + kind + "-" + i + "\\\\\\\\?@\\\\\\\\?@", "g");

      // Body must open and close on a non-space (the remark-math rule), which is
      // why "$5 for lunch and $10 for dinner" survives.
      const MATH_INLINE_RE = /(^|[^\\\\$])\\$([^\\s$][^$]*?[^\\s$]|[^\\s$])\\$/g;
      // …and a body of only digits and arithmetic punctuation is money, not
      // mathematics ("$5-$10 range").
      const MATH_NOT_RE = /^[\\d.,\\-+/*\\s]*$/;
      // Blocks whose content model is "plain" (text* only) cannot hold an
      // inlineMath node, and code is where "$VAR" is routine. Mirrors
      // PLAIN_CONTENT_TYPES in mathMarkdown.ts.
      const MATH_PLAIN_TYPES = ["codeBlock"];
      // Math nested under a list item or toggle must be handled like any other.
      function mapMathBlocks(blocks, fn) {
        return (blocks || []).map((block) => {
          const mapped = fn(block);
          const kids = block && block.children;
          if (!Array.isArray(kids) || kids.length === 0) return mapped;
          return Object.assign({}, mapped, { children: mapMathBlocks(kids, fn) });
        });
      }

      function stripMathForExport(blocks) {
        const blockMath = [];
        const inlineMath = [];
        const stripInline = (content) => {
          if (!Array.isArray(content)) return content;
          return content.map((n) => {
            if (!n || n.type !== "inlineMath") return n;
            const i = inlineMath.length;
            inlineMath.push((n.props && n.props.latex) || "");
            return { type: "text", text: mathInlineSentinel(i), styles: {} };
          });
        };
        const out = mapMathBlocks(blocks, (b) => {
          if (b && b.type === "math") {
            const i = blockMath.length;
            blockMath.push((b.props && b.props.latex) || "");
            return { type: "paragraph", content: [{ type: "text", text: mathBlockSentinel(i), styles: {} }] };
          }
          const content = stripInline(b && b.content);
          return b && content !== b.content ? Object.assign({}, b, { content: content }) : b;
        });
        const restore = (markdown) => {
          let md = markdown;
          for (let i = 0; i < blockMath.length; i++) {
            md = md.replace(mathSentinelRe("B", i), () => "$$\\n" + blockMath[i] + "\\n$$");
          }
          for (let i = 0; i < inlineMath.length; i++) {
            md = md.replace(mathSentinelRe("I", i), () => "$" + inlineMath[i] + "$");
          }
          return md;
        };
        return { blocks: out, restore: restore };
      }

      function splitInlineMath(node) {
        const text = node && node.text;
        if (typeof text !== "string" || text.indexOf("$") === -1) return [node];
        const out = [];
        let last = 0;
        MATH_INLINE_RE.lastIndex = 0;
        for (let m = MATH_INLINE_RE.exec(text); m; m = MATH_INLINE_RE.exec(text)) {
          // Checked before anything is emitted, so a rejected match leaves
          // "last" where it was and its text is written out exactly once.
          if (MATH_NOT_RE.test(m[2])) continue;
          const start = m.index + m[1].length;
          if (start > last) out.push(Object.assign({}, node, { text: text.slice(last, start) }));
          out.push({ type: "inlineMath", props: { latex: m[2] } });
          last = m.index + m[0].length;
        }
        if (out.length === 0) return [node];
        if (last < text.length) out.push(Object.assign({}, node, { text: text.slice(last) }));
        return out;
      }

      function withInlineMath(content) {
        if (!Array.isArray(content)) return content;
        let changed = false;
        const out = [];
        for (const n of content) {
          if (!n || n.type !== "text" || typeof n.text !== "string") { out.push(n); continue; }
          const split = splitInlineMath(n);
          if (split.length !== 1) changed = true;
          for (const x of split) out.push(x);
        }
        return changed ? out : content;
      }

      // Lift "$$ … $$" runs (line-leading, not inside a blockquote) out of raw
      // markdown into sentinel paragraphs, and restore them afterwards.
      function prepareMathForImport(markdown) {
        const lines = String(markdown || "").split("\\n");
        const out = [];
        const found = [];
        const push = (raw) => {
          const latex = raw.trim();
          if (!latex) return; // "$$ $$" produces nothing rather than an empty box
          out.push("", mathBlockSentinel(found.length), "");
          found.push(latex);
        };
        let inFence = false;
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (MATH_FENCE_RE.test(line)) { inFence = !inFence; out.push(line); continue; }
          const opener = inFence ? null : /^\\s*\\$\\$(.*)$/.exec(line);
          if (!opener || /^\\s*>/.test(line)) { out.push(line); continue; }
          const oneLine = /^(.*?)\\$\\$\\s*$/.exec(opener[1]);
          if (oneLine) { push(oneLine[1]); continue; }
          const body = opener[1].trim() ? [opener[1]] : [];
          let j = i + 1;
          let closed = false;
          for (; j < lines.length; j++) {
            // Stop at a fence so a run can never swallow one.
            if (MATH_FENCE_RE.test(lines[j])) break;
            const close = /^(.*?)\\$\\$\\s*$/.exec(lines[j]);
            if (close) { if (close[1].trim()) body.push(close[1]); closed = true; break; }
            body.push(lines[j]);
          }
          // An unterminated "$$" is just text; do not swallow the rest of the note.
          if (!closed) { out.push(line); continue; }
          push(body.join("\\n"));
          i = j;
        }
        const restore = (blocks) =>
          mapMathBlocks(blocks, (b) => {
            if (b && b.type === "paragraph" && Array.isArray(b.content) && b.content.length === 1) {
              const t = ((b.content[0] && b.content[0].text) || "").trim();
              for (let i = 0; i < found.length; i++) {
                if (t === mathBlockSentinel(i)) return { type: "math", props: { latex: found[i] } };
              }
            }
            // Code holds "$VAR" legitimately, and cannot hold an inline node.
            if (b && b.type && MATH_PLAIN_TYPES.indexOf(b.type) !== -1) return b;
            const content = withInlineMath(b && b.content);
            return b && content !== b.content ? Object.assign({}, b, { content: content }) : b;
          });
        return { markdown: out.join("\\n"), restore: restore };
      }

      /*
       * In-place conversion of literal math, for pages written before the
       * feature existed. Mirrors findLiteralMathEdits in mathMarkdown.ts.
       *
       * Deliberately not a markdown round-trip: blocksToMarkdownLossy goes
       * through external HTML, so file/audio/video blocks, colours and
       * highlights do not survive it. A "Render math" action must not delete a
       * note's attachments, so only the blocks holding literal math are
       * replaced and everything else is never converted at all.
       */
      function mathSoleText(block) {
        if (!block || block.type !== "paragraph") return null;
        const c = block.content;
        if (!Array.isArray(c) || c.length !== 1) return null;
        return typeof c[0].text === "string" ? c[0].text.trim() : null;
      }
      function mathBlockText(block) {
        const c = block && block.content;
        if (!Array.isArray(c)) return "";
        return c.map((n) => (n && typeof n.text === "string" ? n.text : "")).join("");
      }
      function findLiteralMathEdits(blocks) {
        const edits = [];
        const walk = (list) => {
          for (let i = 0; i < list.length; i++) {
            const b = list[i];
            if (b && Array.isArray(b.children) && b.children.length) walk(b.children);
            if (!b || b.type === "math") continue;
            if (b.type && MATH_PLAIN_TYPES.indexOf(b.type) !== -1) continue;
            if (mathSoleText(b) === "$$") {
              // Collect to the closing fence. An unclosed run is not a formula;
              // rewriting it would eat the rest of the note.
              let j = i + 1;
              const body = [];
              for (; j < list.length; j++) {
                if (mathSoleText(list[j]) === "$$") break;
                body.push(mathBlockText(list[j]));
              }
              if (j < list.length) {
                const latex = body.join("\\n").trim();
                if (latex) {
                  edits.push({ target: list.slice(i, j + 1), replacement: [{ type: "math", props: { latex: latex } }] });
                }
                i = j;
                continue;
              }
            }
            const content = withInlineMath(b.content);
            if (content !== b.content) {
              edits.push({ target: [b], replacement: [Object.assign({}, b, { content: content })] });
            }
          }
        };
        walk(blocks || []);
        return edits.reverse();
      }
      function countEditedMath(edits) {
        let n = 0;
        for (const edit of edits) {
          for (const b of edit.replacement) {
            if (b && b.type === "math") n++;
            if (b && Array.isArray(b.content)) {
              for (const c of b.content) if (c && c.type === "inlineMath") n++;
            }
          }
        }
        return n;
      }

      // Export blocks to markdown, emitting callouts as GitHub alerts. Callout
      // blocks are swapped for a sentinel paragraph so BlockNote lays them out in
      // order; each sentinel is then replaced with the rendered alert. Mirrors
      // packages/editor/src/calloutMarkdown.ts.
      // Sentinel free of markdown-escapable chars (underscore came back as
      // "CALLOUT\\_0" from the serializer, so the replace never matched).
      const calloutSentinel = (i) => "@@CALLOUT-" + i + "@@";

      async function calloutBlocksToMarkdown(editor, blocks) {
        // Math first: the callout pass re-serializes a callout's own inline
        // content, so inline math inside one must already be a sentinel by then.
        const math = stripMathForExport(blocks || editor.document || []);
        const list = math.blocks;
        const alerts = [];
        const patched = [];
        for (const block of list) {
          if (block && block.type === "callout") {
            const i = alerts.length;
            const kind = (block.props && block.props.kind) || "note";
            let inner = "";
            try {
              inner = await editor.blocksToMarkdownLossy([
                { type: "paragraph", content: block.content },
              ]);
            } catch {}
            const body = inner.replace(/\\s+$/, "");
            const lines = body.length ? body.split("\\n") : [""];
            const quoted = lines.map((l) => (l ? "> " + l : ">")).join("\\n");
            alerts.push("> [!" + calloutLabel(kind) + "]\\n" + quoted);
            patched.push({ type: "paragraph", content: [{ type: "text", text: calloutSentinel(i), styles: {} }] });
          } else {
            patched.push(block);
          }
        }
        let md = await editor.blocksToMarkdownLossy(patched);
        for (let i = 0; i < alerts.length; i++) {
          // Tolerate serializer escaping around the sentinel characters.
          md = md.replace(new RegExp("\\\\\\\\?@\\\\\\\\?@CALLOUT-" + i + "\\\\\\\\?@\\\\\\\\?@"), () => alerts[i]);
        }
        return math.restore(md);
      }

      // Flatten a multi-line alert body into ONE markdown paragraph joined by
      // hard line breaks, so the whole body fits the callout's inline content.
      function calloutBodyAsParagraph(body) {
        const lines = [];
        for (const raw of String(body).split("\\n")) {
          let l = raw.trim();
          if (!l) continue;
          const h = /^#{1,6}\\s+(.*)$/.exec(l);
          if (h) l = "**" + h[1] + "**";
          else l = l.replace(/^[-*+]\\s+/, "• ");
          lines.push(l);
        }
        return lines.join("  \\n");
      }

      // Parse markdown into blocks, converting "> [!kind]" alerts into callouts.
      // The WHOLE alert body lands inside the callout; a bodyless marker
      // produces nothing (no empty box). Mirrors calloutMarkdown.ts.
      async function calloutMarkdownToBlocks(editor, markdown) {
        // Lift display math out first, so a "$$ … $$" run is never handed to
        // the alert scanner or to BlockNote as prose.
        const math = prepareMathForImport(markdown);
        const lines = String(math.markdown).split("\\n");
        const out = [];
        const alerts = [];
        // Marker line, optionally with trailing text ("> [!NOTE] Title …").
        const alertMarker = (line) => {
          if (!/^\\s*>/.test(line)) return null;
          const inner = line.replace(/^\\s*>\\s?/, "").trim();
          const k = calloutKindFromText(inner.replace(/^(\\[!\\w+\\][+-]?).*/s, "$1 "));
          if (!k) return null;
          // Match the raw marker token (aliases + fold suffix), not the label.
          const m = /^\\[!\\w+\\][+-]?\\s*(.*)$/.exec(inner);
          if (!m) return null;
          return { kind: k, rest: m[1].trim() };
        };
        for (let i = 0; i < lines.length; i++) {
          const marker = alertMarker(lines[i]);
          if (!marker) { out.push(lines[i]); continue; }
          const body = marker.rest ? [marker.rest] : [];
          let j = i + 1;
          for (; j < lines.length; j++) {
            const l = lines[j];
            if (/^\\s*>/.test(l)) body.push(l.replace(/^\\s*>\\s?/, ""));
            else break;
          }
          const joined = body.join("\\n").trim();
          if (joined) {
            out.push("", calloutSentinel(alerts.length), "");
            alerts.push({ kind: marker.kind, body: joined });
          }
          i = j - 1;
        }
        const blocks = await editor.tryParseMarkdownToBlocks(out.join("\\n"));
        if (alerts.length === 0) return math.restore(blocks);
        // Parse each flattened body for inline content (styling survives).
        const bodyContent = [];
        for (const a of alerts) {
          let content = [{ type: "text", text: a.body, styles: {} }];
          try {
            const parsed = await editor.tryParseMarkdownToBlocks(calloutBodyAsParagraph(a.body));
            if (parsed[0] && Array.isArray(parsed[0].content) && parsed[0].content.length) {
              content = parsed[0].content;
            }
          } catch {}
          bodyContent.push(content);
        }
        const withCallouts = blocks.map((block) => {
          if (!block || block.type !== "paragraph") return block;
          const c = block.content;
          if (!Array.isArray(c) || c.length !== 1) return block;
          const t = (c[0] && c[0].text ? c[0].text : "").trim();
          for (let i = 0; i < alerts.length; i++) {
            if (t === calloutSentinel(i)) {
              return { type: "callout", props: { kind: alerts[i].kind }, content: bodyContent[i] };
            }
          }
          return block;
        });
        // Restore math into whatever is left, including the callout bodies
        // just built.
        return math.restore(withCallouts);
      }

      const RN = window.ReactNativeWebView;
      const send = (o) => RN && RN.postMessage(JSON.stringify(o));

      // Swap the Ink & Paper palette live (RN sends theme in init/config).
      function applyTheme(theme) {
        if (theme === "light" || theme === "dark") {
          document.documentElement.setAttribute("data-theme", theme);
        }
      }

      // Forward the WebView's console + uncaught errors to the RN side, which
      // logs them — the WebView's JS console is otherwise invisible in release.
      ["log", "warn", "error"].forEach((level) => {
        const orig = console[level] && console[level].bind(console);
        console[level] = (...args) => {
          try { send({ type: "console", level, text: args.map((a) => (a && a.stack) || String(a)).join(" ") }); } catch {}
          if (orig) orig(...args);
        };
      });
      window.addEventListener("error", (e) => send({ type: "console", level: "error", text: "onerror: " + (e.message || e) + " @" + (e.filename || "") + ":" + (e.lineno || "") }));
      window.addEventListener("unhandledrejection", (e) => send({ type: "console", level: "error", text: "unhandledrejection: " + ((e.reason && (e.reason.stack || e.reason.message)) || String(e.reason)) }));

      const doc = new Y.Doc();
      const awareness = new Awareness(doc);
      let ready = false;
      let bnEditor = null; // the BlockNote instance, for AI getText/insert
      // Set by setupSlashMenu; called when the visible viewport changes.
      let repositionSlash = null;
      // Read-only version-history preview: a throwaway doc + editor mounted over
      // the live one, torn down on clear. Never mutates the live fragment.
      let previewEditor = null;

      // Slash-command config, sent by RN on init (docs/features/
      // editor-slash-commands.md §5). Network + auth live on the RN side, so the
      // WebView bridges link-note search and AI summarize over postMessage.
      let editable = true;      // hide insert commands in read-only mode
      let aiAvailable = false;  // gate /ai-summarize on GET /ai/status
      let aiFeatures = [];      // must include "summarize" for /ai-summarize to show
      let bridgeSeq = 0;        // request id for linkNoteQuery / aiSummarize
      // requestId -> resolver, for RN replies to WebView-initiated bridge calls.
      const bridgePending = new Map();

      // Local doc changes -> RN (skip echoes of updates we applied from RN).
      doc.on("update", (update, origin) => {
        if (origin === "rn") return;
        send({ type: "update", update: toBase64(update) });
      });

      // Backlinks (docs/features/backlinks-graph.md §5): whenever content
      // changes, re-scan the document for inline "selfnote:<id>" links and report
      // the full outgoing set to RN, which PUTs /documents/:id/links (debounced).
      // The scan runs on any update (local or remote) so the stored set converges.
      let linkScanTimer = null;
      doc.on("update", () => {
        if (linkScanTimer) clearTimeout(linkScanTimer);
        linkScanTimer = setTimeout(scanAndReportLinks, 1000);
      });

      const SELFNOTE_PREFIX = "selfnote:";

      // Walk BlockNote content collecting inline links with the selfnote: scheme.
      // One edge per target (last-seen anchor text wins as the label), matching
      // the server's dedupe. Returns [{ target_id, label }].
      function extractLinks() {
        const byTarget = new Map();
        if (!bnEditor) return [];
        const visitInline = (inline) => {
          if (!inline) return;
          if (Array.isArray(inline)) { inline.forEach(visitInline); return; }
          if (inline.type === "link" && typeof inline.href === "string" &&
              inline.href.indexOf(SELFNOTE_PREFIX) === 0) {
            const targetId = inline.href.slice(SELFNOTE_PREFIX.length);
            if (targetId) {
              let label = "";
              try {
                const c = inline.content;
                if (Array.isArray(c)) label = c.map((n) => (n && n.text) || "").join("");
                else if (c && c.text) label = c.text;
              } catch {}
              byTarget.set(targetId, label || null);
            }
          }
          // Recurse into nested content (link content is itself inline).
          if (inline.content) visitInline(inline.content);
        };
        const visitBlock = (block) => {
          if (!block) return;
          if (block.content) visitInline(block.content);
          if (Array.isArray(block.children)) block.children.forEach(visitBlock);
        };
        try { (bnEditor.document || []).forEach(visitBlock); } catch (e) {
          send({ type: "console", level: "error", text: "extractLinks failed: " + e });
        }
        const links = [];
        byTarget.forEach((label, target_id) => links.push({ target_id, label }));
        return links;
      }

      // Plain text of the first block when it is a heading, else "". The host
      // uses it to name an "Untitled" page, as the web editor does.
      function firstHeadingText() {
        try {
          const first = (bnEditor.document || [])[0];
          if (!first || first.type !== "heading" || !Array.isArray(first.content)) return "";
          const textOf = (items) =>
            items
              .map((c) => {
                if (!c) return "";
                if (typeof c.text === "string") return c.text;
                return Array.isArray(c.content) ? textOf(c.content) : "";
              })
              .join("");
          return textOf(first.content).trim();
        } catch (e) {
          return "";
        }
      }

      function scanAndReportLinks() {
        linkScanTimer = null;
        if (!ready || !bnEditor) return;
        send({ type: "linksChanged", links: extractLinks(), firstHeading: firstHeadingText() });
      }

      /* ------------------------------------------------ The page head --- */
      // The page's icon tile, title and meta row sit at the top of #root, so
      // they scroll with the document (docs/DESIGN.md, Editor). RN owns what
      // they show and sends it as a "page" message whenever it changes. The
      // title is edited here and goes back as "titleChange" (after a pause,
      // and at once on blur or Enter); RN saves it with the same call as a
      // rename. A chip or button in the meta row goes back as "pageAction",
      // and RN opens its own sheet for it. Mirrors PageTitle in apps/web.
      const pageHead = document.getElementById("pagehead");
      const pageIcon = document.getElementById("pageicon");
      const pageTitle = document.getElementById("pagetitle");
      const pageMeta = document.getElementById("pagemeta");
      // Typed since the field was focused: focusing and leaving it must not
      // rename, and a title from the app must not replace what is being typed.
      let titleDirty = false;
      let titleEditing = false;
      let canRename = false;
      const NEWLINES = /\\s*[\\r\\n]+\\s*/g;

      // The title wraps, so the field grows with it.
      function fitTitle() {
        pageTitle.style.height = "0px";
        pageTitle.style.height = pageTitle.scrollHeight + "px";
      }
      // Every change goes to the app as it is typed, composition included
      // (Android keyboards compose every word). The app debounces the rename
      // and sends the last value when the editor closes; a timer in here
      // could not, because this document is destroyed with the screen.
      function commitTitle() {
        if (!titleDirty || !canRename) return;
        send({ type: "titleChange", title: pageTitle.value.trim() });
      }
      function scheduleTitle() {
        titleDirty = true;
        commitTitle();
      }
      // Enter in the title moves the caret to the start of the body.
      function enterBody() {
        commitTitle();
        try {
          pageTitle.blur();
          if (!bnEditor) return;
          const first = (bnEditor.document || [])[0];
          if (first) bnEditor.setTextCursorPosition(first, "start");
          bnEditor.focus();
        } catch (e) {
          send({ type: "console", level: "error", text: "enterBody failed: " + e });
        }
      }
      pageTitle.addEventListener("focus", () => { titleEditing = true; });
      pageTitle.addEventListener("blur", () => { titleEditing = false; commitTitle(); titleDirty = false; });
      pageTitle.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); enterBody(); }
      });
      // Android keyboards often send Enter as keyCode 229 with no key, so the
      // line break is caught again as an input type, and as a last resort in
      // the value itself (which is also how a pasted newline is flattened).
      pageTitle.addEventListener("beforeinput", (e) => {
        if (e.inputType === "insertLineBreak" || e.inputType === "insertParagraph") {
          e.preventDefault();
          enterBody();
        }
      });
      pageTitle.addEventListener("input", (e) => {
        const v = pageTitle.value;
        const flat = v.replace(NEWLINES, " ");
        const typedEnter = flat !== v && e.inputType !== "insertFromPaste";
        if (flat !== v) pageTitle.value = typedEnter ? flat.trimEnd() : flat;
        fitTitle();
        scheduleTitle();
        if (typedEnter) enterBody();
      });
      pageTitle.addEventListener("compositionend", scheduleTitle);
      window.addEventListener("resize", fitTitle);
      try { document.fonts.ready.then(fitTitle); } catch {}

      // Feather glyphs for the meta row's quiet buttons. Trusted static markup.
      const META_ICONS = {
        plus: '<path d="M12 5v14M5 12h14"/>',
        square: '<rect x="3" y="3" width="18" height="18" rx="2"/>',
      };
      function metaIcon(name) {
        return '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" ' +
          'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
          META_ICONS[name] + '</svg>';
      }
      function metaButton(className, text, action, label, icon) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = className;
        if (icon) b.innerHTML = metaIcon(icon);
        b.appendChild(document.createTextNode(text));
        b.setAttribute("aria-label", label || text);
        // mousedown: a tap must not take the caret out of the body first.
        b.addEventListener("mousedown", (e) => e.preventDefault());
        b.addEventListener("click", () => send({ type: "pageAction", action: action }));
        return b;
      }
      const TINTS = ["violet", "amber", "blue", "green", "rose"];

      /*
       * page: {
       *   title, icon, canRename,
       *   labels: [{ name, tint }], addLabel: boolean,
       *   task: [{ text, tint?, label }] (chips for a task page), makeTask: "idle" | "busy" | null
       * }
       */
      function renderPage(page) {
        if (!page) return;
        pageHead.hidden = false;
        canRename = !!page.canRename;
        pageTitle.readOnly = !canRename;
        // A rename from elsewhere shows up here, but never over what is being typed.
        if (!titleEditing && !titleDirty) {
          const t = page.title && page.title !== "Untitled" ? String(page.title) : "";
          if (pageTitle.value !== t) pageTitle.value = t;
        }
        fitTitle();
        try { document.fonts.ready.then(fitTitle); } catch {}
        if (page.icon) {
          pageIcon.textContent = String(page.icon);
          pageIcon.hidden = false;
        } else {
          pageIcon.textContent = "";
          pageIcon.hidden = true;
        }
        pageMeta.textContent = "";
        (Array.isArray(page.labels) ? page.labels : []).forEach((l) => {
          const tint = TINTS.indexOf(l.tint) >= 0 ? " tint-" + l.tint : "";
          pageMeta.appendChild(metaButton("tint-chip" + tint, String(l.name || ""), "labels", "Label " + (l.name || "") + ", edit labels"));
        });
        if (page.addLabel) pageMeta.appendChild(metaButton("meta-btn", "Label", "labels", "Add label", "plus"));
        (Array.isArray(page.task) ? page.task : []).forEach((c) => {
          const tint = TINTS.indexOf(c.tint) >= 0 ? " tint-" + c.tint : "";
          pageMeta.appendChild(metaButton("tint-chip" + tint, String(c.text || ""), "task", c.label));
        });
        if (page.makeTask) {
          const b = metaButton("meta-btn", page.makeTask === "busy" ? "Making task…" : "Make task", "makeTask", "Make task", "square");
          b.disabled = page.makeTask === "busy";
          pageMeta.appendChild(b);
        }
      }

      function handleFromRN(raw) {
        let msg;
        try { msg = JSON.parse(raw); } catch { return; }
        if (msg.type === "init") {
          // Slash-command gating from RN (defaults keep the menu safe if absent).
          editable = msg.editable !== false;
          aiAvailable = !!msg.aiAvailable;
          aiFeatures = Array.isArray(msg.aiFeatures) ? msg.aiFeatures : [];
          applyTheme(msg.theme);
          // Mount the editor FIRST (on the empty doc), THEN apply the server's
          // state as a remote update. BlockNote's Yjs binding renders content
          // that arrives after mount; mounting onto an already-populated fragment
          // left the editor blank.
          if (!ready) { mountEditor(msg.user); ready = true; }
          if (msg.state) Y.applyUpdate(doc, fromBase64(msg.state), "rn");
        } else if (msg.type === "config") {
          // AI status resolves after the editor mounts, so RN re-sends the
          // slash-command gating; the next "/" reflects it (matches web props).
          editable = msg.editable !== false;
          aiAvailable = !!msg.aiAvailable;
          aiFeatures = Array.isArray(msg.aiFeatures) ? msg.aiFeatures : [];
          applyTheme(msg.theme);
        } else if (msg.type === "page") {
          renderPage(msg.page);
        } else if (msg.type === "linkNoteResults" || msg.type === "aiSummarizeResult" || msg.type === "aiSummarizeError") {
          // A reply to a WebView-initiated bridge call (link search / summarize).
          const fn = bridgePending.get(msg.requestId);
          if (fn) { bridgePending.delete(msg.requestId); fn(msg); }
        } else if (msg.type === "renderMath") {
          /*
           * Convert literal math in a page written before the feature existed.
           * Those notes hold their "$$" as ordinary paragraph text, and nothing
           * migrates them. Export to markdown and re-import: the round-trip is
           * already the code that understands "$$" runs and inline "$ … $", and
           * leaves everything else byte-identical. A page with nothing to
           * convert is left completely alone.
           */
          const reqId = msg.reqId;
          (() => {
            let count = 0;
            try {
              const edits = findLiteralMathEdits(bnEditor.document);
              count = countEditedMath(edits);
              // Reverse document order, so each replace leaves later targets valid.
              for (const edit of edits) bnEditor.replaceBlocks(edit.target, edit.replacement);
            } catch (err) {
              send({ type: "console", level: "error", text: "renderMath failed: " + err });
              count = -1;
            }
            send({ type: "renderMathResult", reqId: reqId, count: count });
          })();
        } else if (msg.type === "update" && msg.update) {
          Y.applyUpdate(doc, fromBase64(msg.update), "rn");
        } else if (msg.type === "getText") {
          // Reply with the document as markdown, for AI context.
          const reqId = msg.reqId;
          (async () => {
            let text = "";
            try {
              if (bnEditor) text = await calloutBlocksToMarkdown(bnEditor);
            } catch (e) {
              send({ type: "console", level: "error", text: "getText failed: " + e });
            }
            send({ type: "text", reqId, text });
          })();
        } else if (msg.type === "getSelection") {
          // Reply with the note's full markdown plus the currently-selected text
          // (if any), so a note-level AI action can default to selection scope.
          const reqId = msg.reqId;
          (async () => {
            let text = "";
            let selection = "";
            try {
              if (bnEditor) {
                text = await calloutBlocksToMarkdown(bnEditor);
                try {
                  selection = bnEditor.getSelectedText ? bnEditor.getSelectedText() : "";
                } catch { selection = ""; }
              }
            } catch (e) {
              send({ type: "console", level: "error", text: "getSelection failed: " + e });
            }
            send({ type: "text", reqId, text, selection });
          })();
        } else if (msg.type === "replace") {
          // Replace the current selection (when present) or the whole document
          // with the AI result, parsed from markdown. Flows through Yjs.
          (async () => {
            try {
              if (!bnEditor) return;
              const blocks = await calloutMarkdownToBlocks(bnEditor, msg.text || "");
              bnEditor.replaceBlocks(bnEditor.document, blocks);
            } catch (e) {
              send({ type: "console", level: "error", text: "replace failed: " + e });
            }
          })();
        } else if (msg.type === "renderMarkdown") {
          // Render an *other* doc's Yjs state to markdown headlessly, without
          // disturbing the mounted editor — used to resolve extra-context notes.
          // Mirrors getText's blocksToMarkdownLossy path on a throwaway doc.
          const reqId = msg.reqId;
          (async () => {
            let text = "";
            try {
              if (msg.state) {
                const tmp = new Y.Doc();
                Y.applyUpdate(tmp, fromBase64(msg.state));
                const ed = BlockNoteEditor.create(
                  withCollaboration({
                    schema: bnSchema,
                    collaboration: {
                      fragment: tmp.getXmlFragment("document-store"),
                      user: { name: "render", color: "#000000" },
                      provider: { awareness: new Awareness(tmp) },
                    },
                  }),
                );
                text = await calloutBlocksToMarkdown(ed);
              }
            } catch (e) {
              send({ type: "console", level: "error", text: "renderMarkdown failed: " + e });
            }
            send({ type: "text", reqId, text });
          })();
        } else if (msg.type === "preview") {
          // Render a version-history checkpoint read-only in an overlay. Apply the
          // base64 state into a fresh throwaway Y.Doc and mount a non-editable
          // BlockNote bound to its "document-store" fragment. The live doc below
          // is untouched, so editing continues underneath until Restore is pressed.
          (async () => {
            try {
              teardownPreview();
              const tmp = new Y.Doc();
              if (msg.state) Y.applyUpdate(tmp, fromBase64(msg.state));
              const ed = BlockNoteEditor.create(
                withCollaboration({
                  schema: bnSchema,
                  collaboration: {
                    fragment: tmp.getXmlFragment("document-store"),
                    user: { name: "preview", color: "#606670" },
                    provider: { awareness: new Awareness(tmp) },
                  },
                }),
              );
              try { ed.isEditable = false; } catch {}
              previewEditor = ed;
              const overlay = document.getElementById("preview");
              const host = document.getElementById("preview-root");
              if (host) { host.innerHTML = ""; ed.mount(host); }
              try { ed.isEditable = false; } catch {}
              if (overlay) overlay.style.display = "block";
            } catch (e) {
              send({ type: "console", level: "error", text: "preview failed: " + ((e && e.stack) || e) });
            }
          })();
        } else if (msg.type === "clearPreview") {
          teardownPreview();
        } else if (msg.type === "insert" && msg.text) {
          // Append an AI suggestion; it flows through Yjs to the server.
          (async () => {
            try {
              if (!bnEditor) return;
              const blocks = await calloutMarkdownToBlocks(bnEditor, msg.text);
              const docBlocks = bnEditor.document;
              const ref = docBlocks[docBlocks.length - 1];
              if (ref) bnEditor.insertBlocks(blocks, ref, "after");
              else bnEditor.replaceBlocks(bnEditor.document, blocks);
            } catch (e) {
              send({ type: "console", level: "error", text: "insert failed: " + e });
            }
          })();
        } else if (msg.type === "insertFile" && msg.url) {
          // An uploaded attachment from RN: insert the matching media block at
          // the cursor (image/video/audio by mime, generic file otherwise).
          try {
            if (!bnEditor) return;
            const mime = String(msg.mime || "");
            const name = String(msg.name || "file");
            const block =
              mime.indexOf("image/") === 0
                ? { type: "image", props: { url: msg.url, caption: "" } }
                : mime.indexOf("video/") === 0
                  ? { type: "video", props: { url: msg.url, caption: "" } }
                  : mime.indexOf("audio/") === 0
                    ? { type: "audio", props: { url: msg.url, caption: "" } }
                    : { type: "file", props: { url: msg.url, name: name, caption: "" } };
            let ref = null;
            try { ref = bnEditor.getTextCursorPosition().block; } catch {}
            if (!ref) {
              const docBlocks = bnEditor.document;
              ref = docBlocks[docBlocks.length - 1];
            }
            if (ref) bnEditor.insertBlocks([block], ref, "after");
            else bnEditor.replaceBlocks(bnEditor.document, [block]);
          } catch (e) {
            send({ type: "console", level: "error", text: "insertFile failed: " + e });
          }
        }
      }

      // RN delivers messages on window (iOS) and document (Android).
      window.addEventListener("message", (e) => handleFromRN(e.data));
      document.addEventListener("message", (e) => handleFromRN(e.data));

      // Tear down the read-only version-history preview overlay + its throwaway
      // editor, revealing the live editor untouched underneath.
      function teardownPreview() {
        try { if (previewEditor) previewEditor.mount(undefined); } catch {}
        previewEditor = null;
        const overlay = document.getElementById("preview");
        const host = document.getElementById("preview-root");
        if (host) host.innerHTML = "";
        if (overlay) overlay.style.display = "none";
      }

      function mountEditor(user) {
        try {
          const editor = BlockNoteEditor.create(
            withCollaboration({
              schema: bnSchema,
              collaboration: {
                fragment: doc.getXmlFragment("document-store"),
                user: user || { name: "Guest", color: "#6E4FC9" },
                provider: { awareness },
              },
            }),
          );
          bnEditor = editor;
          editor.mount(document.getElementById("editor-host"));
          setupSlashMenu(editor);
          setupCalloutInputRule(editor);
          setupMathInputRule(editor);
          setupDividerInputRule(editor);
          setupParagraphInputShim(editor);
          setupMarkdownPaste(editor);
          setupSelectAll(editor);
          setupSelectionToolbar(editor);
          setupUndoShortcut(editor);
          window.__editorMounted = true;
          const fb = document.getElementById("fallback");
          if (fb) fb.style.display = "none";
        } catch (e) {
          send({ type: "console", level: "error", text: "mountEditor failed: " + ((e && e.stack) || e) });
        }
      }

      /* ------------------------------------------------- Slash commands --- */
      // Mobile parity for docs/features/editor-slash-commands.md. We reuse
      // BlockNote's core suggestion-menu plugin (the same one web's React
      // SuggestionMenuController wraps) but render the menu with vanilla DOM,
      // since the WebView bundle has no React. Items: the default blocks plus
      // Table, Link note, and (gated) AI summarize.

      // Feather "file-text" icon as inline SVG (stroke = currentColor), used as
      // the fallback when a note has no custom icon. Trusted static markup.
      const FILE_ICON_SVG =
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
        'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>' +
        '<polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/>' +
        '<line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>';

      // Escape untrusted text before injecting it into innerHTML.
      function esc(s) {
        return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
          { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
        ));
      }

      // Ask RN to run a network+auth call (link search or AI summarize) and
      // resolve with its reply. Mirrors the web network calls (§5).
      function bridge(type, payload) {
        const requestId = ++bridgeSeq;
        return new Promise((resolve) => {
          bridgePending.set(requestId, resolve);
          send(Object.assign({ type, requestId }, payload));
        });
      }

      // Insert an inline link to a note at the cursor: text = title, href =
      // the "selfnote:<id>" scheme (docs/features/backlinks-graph.md §4/§5).
      // Tapping it posts navigateToDoc back to RN; the link scan reports the
      // edge to the server via PUT /documents/:id/links.
      function insertNoteLink(id, title) {
        try {
          if (!bnEditor) return;
          bnEditor.insertInlineContent([
            { type: "link", href: SELFNOTE_PREFIX + id, content: title || "Untitled" },
            " ",
          ]);
          // Report immediately (don't wait for the debounce) so the edge lands.
          if (linkScanTimer) clearTimeout(linkScanTimer);
          linkScanTimer = setTimeout(scanAndReportLinks, 1000);
        } catch (e) {
          send({ type: "console", level: "error", text: "insertNoteLink failed: " + e });
        }
      }

      // Run /ai-summarize: extract the note as markdown, ask RN to POST
      // /ai/complete, then parse the summary markdown and insert it as block(s)
      // below the current block. On error insert nothing (RN surfaces a toast).
      async function runSummarize(block) {
        if (!bnEditor) return;
        let context = "";
        try { context = await calloutBlocksToMarkdown(bnEditor); } catch {}
        const reply = await bridge("aiSummarize", { context });
        if (!reply || reply.type !== "aiSummarizeResult" || !reply.text) return;
        try {
          const blocks = await calloutMarkdownToBlocks(bnEditor, reply.text);
          const ref = block || bnEditor.getTextCursorPosition().block;
          bnEditor.insertBlocks(blocks, ref, "after");
        } catch (e) {
          send({ type: "console", level: "error", text: "summarize insert failed: " + e });
        }
      }

      // Build the custom items, appended to the default slash items. Each item
      // is { title, aliases, group, onItemClick }. Gating matches web exactly.
      function customSlashItems(editor) {
        const items = [];
        // /table — pure client-side native table block, no network (§3.1).
        items.push({
          title: "Table",
          aliases: ["table", "grid"],
          group: "Blocks",
          onItemClick: () => {
            editor.insertBlocks(
              [{ type: "table", content: { type: "tableContent", rows: [
                { cells: ["", "", ""] },
                { cells: ["", "", ""] },
              ] } }],
              editor.getTextCursorPosition().block,
              "after",
            );
          },
        });
        // /link-note — opens the picker (§3.2).
        items.push({
          title: "Link note",
          aliases: ["link", "note", "mention"],
          group: "Blocks",
          onItemClick: () => openLinkPicker(),
        });
        // Callout: a default (note) plus one per kind, matching the web editor.
        const insertCallout = (kind) => {
          const block = editor.getTextCursorPosition().block;
          const content = block.content;
          const isEmpty = block.type === "paragraph" && (!Array.isArray(content) || content.length === 0);
          if (isEmpty) {
            editor.updateBlock(block, { type: "callout", props: { kind: kind } });
            try { editor.setTextCursorPosition(block, "end"); } catch {}
          } else {
            const created = editor.insertBlocks(
              [{ type: "callout", props: { kind: kind }, content: [] }], block, "after");
            try { if (created && created[0]) editor.setTextCursorPosition(created[0], "end"); } catch {}
          }
        };
        items.push({
          title: "Callout",
          aliases: ["callout", "note", "admonition", "alert"],
          group: "Blocks",
          onItemClick: () => insertCallout("note"),
        });
        // /math: a display formula. Created empty, so it opens straight into
        // its source field (mirrors the web "Math block" item).
        items.push({
          title: "Math block",
          aliases: ["math", "latex", "formula", "equation", "katex"],
          group: "Blocks",
          onItemClick: () => {
            const block = editor.getTextCursorPosition().block;
            const content = block.content;
            const isEmpty = block.type === "paragraph" && (!Array.isArray(content) || content.length === 0);
            markMathInserted();
            if (isEmpty) {
              editor.updateBlock(block, { type: "math", props: { latex: "" } });
            } else {
              editor.insertBlocks([{ type: "math", props: { latex: "" } }], block, "after");
            }
          },
        });
        CALLOUT_KINDS.forEach((kind) => {
          items.push({
            title: "Callout: " + kind.charAt(0).toUpperCase() + kind.slice(1),
            aliases: ["callout " + kind, kind],
            group: "Blocks",
            onItemClick: () => insertCallout(kind),
          });
        });
        // /ai-summarize — only when AI is available with the "summarize" feature.
        if (aiAvailable && aiFeatures.indexOf("summarize") !== -1) {
          items.push({
            title: "AI summarize",
            aliases: ["ai", "summary", "summarize"],
            group: "AI",
            onItemClick: () => {
              const block = editor.getTextCursorPosition().block;
              void runSummarize(block);
            },
          });
        }
        return items;
      }

      function getSlashItems(editor, query) {
        // In read-only mode, offer no insert commands at all.
        if (!editable) return [];
        // Drop the built-in "table" item so our custom Table (grouped "Blocks",
        // matching web) is the single table command — no duplicate entry.
        const defaults = getDefaultSlashMenuItems(editor).filter((it) => it.key !== "table");
        const all = defaults.concat(customSlashItems(editor));
        return filterSuggestionItems(all, query || "");
      }

      function setupSlashMenu(editor) {
        const ext = editor.getExtension(SuggestionMenu);
        if (!ext || !ext.store) {
          send({ type: "console", level: "error", text: "no suggestion menu extension" });
          return;
        }
        const el = document.getElementById("slash");
        let items = [];
        let activeIndex = 0;

        const close = () => {
          el.style.display = "none";
          // Cleared here too: a menu hidden because its trigger scrolled off
          // screen must not stay invisible the next time it opens.
          el.style.visibility = "";
          el.innerHTML = "";
          items = [];
        };

        const choose = (i) => {
          const it = items[i];
          if (!it) return;
          // Match web's SuggestionMenuController: close, delete the "/query"
          // trigger text (clearQuery), then run the command.
          try { ext.closeMenu(); } catch {}
          try { ext.clearQuery(); } catch {}
          try { it.onItemClick(); } catch (e) {
            send({ type: "console", level: "error", text: "slash item failed: " + e });
          }
          close();
        };

        const render = (state) => {
          if (!state || !state.show || state.triggerCharacter !== "/") { close(); return; }
          items = getSlashItems(editor, state.query);
          activeIndex = 0;
          if (items.length === 0) {
            el.innerHTML = '<div class="empty">No matching commands.</div>';
          } else {
            let html = "";
            let lastGroup = null;
            items.forEach((it, i) => {
              if (it.group && it.group !== lastGroup) {
                html += '<div class="group">' + esc(it.group) + "</div>";
                lastGroup = it.group;
              }
              html += '<div class="item' + (i === 0 ? " active" : "") + '" data-i="' + i + '">' +
                '<span class="title">' + esc(it.title) + "</span>" +
                (it.subtext ? '<span class="sub">' + esc(it.subtext) + "</span>" : "") +
                "</div>";
            });
            el.innerHTML = html;
            el.querySelectorAll(".item").forEach((node) => {
              // pointerdown (not click) so the menu acts before the editor blurs.
              node.addEventListener("pointerdown", (e) => {
                e.preventDefault();
                choose(parseInt(node.getAttribute("data-i"), 10));
              });
            });
          }
          el.style.display = "block";
          position(state);
        };

        /*
         * Anchor to the trigger in viewport coordinates, which is what #slash
         * being fixed requires. referencePos is the rect of the "/" decoration,
         * so it stays put as the query is typed, and BlockNote refreshes it on
         * its own capture-phase scroll listener on view.root, so it survives
         * #root scrolling. Deliberately NOT the live caret rect: that walks
         * right one character per keystroke.
         */
        const position = (state) => {
          const r = state && state.referencePos;
          if (!r) return;
          // The trigger scrolled out of sight. Hide rather than clamp, which
          // would park the menu at the edge, detached from its caret.
          const band = viewportBand();
          if (r.bottom < band.top || r.top > band.bottom) {
            el.style.visibility = "hidden";
            return;
          }
          el.style.visibility = "";
          /*
           * Cap the height to the band FIRST, because the clamp below measures
           * offsetHeight. Moving only the top edge cannot keep a menu that is
           * taller than the band clear of the keyboard; it would just hang off
           * the bottom. 280 is the max-height in this document's #slash rule,
           * the ceiling when there is room for it. It scrolls past that.
           */
          const room = Math.max(96, band.bottom - band.top - 16);
          el.style.maxHeight = Math.min(280, room) + "px";
          // Clamp inside the band, so the keyboard cannot cover the menu.
          const top = Math.min(r.bottom + 4, band.bottom - el.offsetHeight - 8);
          let left = r.left;
          left = Math.max(8, Math.min(left, window.innerWidth - el.offsetWidth - 8));
          el.style.top = Math.max(band.top + 8, top) + "px";
          el.style.left = left + "px";
        };

        let last = null;
        ext.store.subscribe(({ currentVal }) => { last = currentVal; render(currentVal); });
        render(ext.store.state);

        /*
         * The clamp above is relative to the visible band, and the keyboard
         * opening or closing moves that band without touching editor state, so
         * BlockNote does not re-emit and the menu would stay parked a keyboard
         * height away from its trigger. Only needed for viewport changes:
         * scrolling is already covered by BlockNote refreshing referencePos.
         */
        repositionSlash = () => {
          if (el.style.display === "block") position(last);
        };
      }

      /*
       * The visible band, in LAYOUT viewport coordinates.
       *
       * This is the only safe way to compare against a getBoundingClientRect
       * or to set a position:fixed offset, since both of those are layout
       * coordinates while visualViewport.height is a visual-viewport *length*.
       * The two agree only while offsetTop is 0, so mixing them silently works
       * until iOS pans the visual viewport and then is wrong by offsetTop.
       * innerHeight is the fallback because it does not shrink for the iOS
       * keyboard.
       */
      function viewportBand() {
        const vv = window.visualViewport;
        if (!vv) return { top: 0, bottom: window.innerHeight };
        const top = vv.offsetTop || 0;
        return { top: top, bottom: top + vv.height };
      }

      /*
       * What needs to be visible right now, as a viewport rect, or null when
       * nothing in #root has focus. Only #root can be scrolled to help, so a
       * focused control in a fixed overlay (the link picker) deliberately
       * returns null rather than scrolling the note behind it.
       */
      function revealRect(scroller) {
        const active = document.activeElement;
        if (!active || !scroller.contains(active)) return null;
        // A math LaTeX field: its own box is the thing to reveal.
        if (active.tagName === "TEXTAREA" || active.tagName === "INPUT") {
          return active.getBoundingClientRect();
        }
        // The editor. Ask ProseMirror rather than the DOM selection: a
        // collapsed Range can report an all-zero rect in WebKit, and coordsAtPos
        // is the measurement PM itself scrolls by.
        try {
          const view = bnEditor && bnEditor._tiptapEditor && bnEditor._tiptapEditor.view;
          if (view && view.hasFocus()) {
            const c = view.coordsAtPos(view.state.selection.head);
            if (c) return { top: c.top, bottom: c.bottom };
          }
        } catch {}
        return null;
      }

      /* --------------------------------------------- Link-note picker --- */
      // Bottom sheet (§5 touch adaptation). Empty query -> recents via RN's
      // api.listDocuments; typing -> RN's api.searchDocuments, debounced ~200ms.
      let linkDebounce = null;
      let linkSeq = 0; // guards against out-of-order search replies

      function closeLinkPicker() {
        const scrim = document.getElementById("linkpick-scrim");
        const sheet = document.getElementById("linkpick");
        if (scrim) scrim.remove();
        if (sheet) sheet.remove();
        if (linkDebounce) { clearTimeout(linkDebounce); linkDebounce = null; }
      }

      function renderLinkResults(listEl, docs, label) {
        if (!docs || docs.length === 0) {
          listEl.innerHTML = '<div class="state">No matching notes.</div>';
          return;
        }
        let html = '<div class="lbl">' + esc(label) + "</div>";
        docs.forEach((d) => {
          const iconHtml = d.icon ? esc(d.icon) : FILE_ICON_SVG;
          html += '<div class="row" data-id="' + esc(d.id) + '" data-title="' + esc(d.title || "") + '">' +
            '<span class="ricon">' + iconHtml + "</span>" +
            '<span class="rtitle">' + esc(d.title || "Untitled") + "</span>" +
            "</div>";
        });
        listEl.innerHTML = html;
        listEl.querySelectorAll(".row").forEach((node) => {
          node.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            insertNoteLink(node.getAttribute("data-id"), node.getAttribute("data-title"));
            closeLinkPicker();
          });
        });
      }

      async function queryLinks(listEl, q) {
        const seq = ++linkSeq;
        listEl.innerHTML = '<div class="state">Searching…</div>';
        const reply = await bridge("linkNoteQuery", { q: q });
        if (seq !== linkSeq) return; // a newer query superseded this one
        if (!reply || reply.type !== "linkNoteResults") {
          listEl.innerHTML = '<div class="state">Couldn\\'t load notes.</div>';
          return;
        }
        renderLinkResults(listEl, reply.docs || [], q ? "Search" : "Recent");
      }

      function openLinkPicker() {
        if (!editable) return;
        closeLinkPicker();
        const scrim = document.createElement("div");
        scrim.id = "linkpick-scrim";
        scrim.addEventListener("pointerdown", (e) => { e.preventDefault(); closeLinkPicker(); });
        const sheet = document.createElement("div");
        sheet.id = "linkpick";
        sheet.innerHTML =
          '<div class="grabber"></div>' +
          '<div class="head">Link a note</div>' +
          '<input id="linkpick-q" placeholder="Search notes…" autocomplete="off" autocapitalize="none" autocorrect="off" />' +
          '<div class="list" id="linkpick-list"></div>';
        document.body.appendChild(scrim);
        document.body.appendChild(sheet);
        const input = document.getElementById("linkpick-q");
        const listEl = document.getElementById("linkpick-list");
        input.addEventListener("input", () => {
          if (linkDebounce) clearTimeout(linkDebounce);
          const q = input.value.trim();
          linkDebounce = setTimeout(() => { void queryLinks(listEl, q); }, 200);
        });
        input.focus();
        // Empty query on open -> recents.
        void queryLinks(listEl, "");
      }

      // Intercept taps on inserted note links: navigate in-app instead of the
      // WebView trying to follow the "selfnote:<id>" href (which the OS/shell
      // would otherwise try to open as an external scheme).
      document.addEventListener("click", (e) => {
        const a = e.target && e.target.closest ? e.target.closest('a[href^="selfnote:"]') : null;
        if (a) {
          e.preventDefault();
          const id = a.getAttribute("href").slice(SELFNOTE_PREFIX.length);
          if (id) send({ type: "navigateToDoc", id });
        }
      }, true);

      /*
       * Keyboard room. #root is now the only scroller, which means the
       * document-level scroll that WKWebView drives natively to reveal a
       * focused element is gone, and on iOS the layout viewport does not
       * shrink for the keyboard either: without this, #root stays full-height,
       * its bottom edge sits behind the keyboard, and ProseMirror measures the
       * caret as visible while the user cannot see it.
       *
       * visualViewport reports the part of the viewport the keyboard leaves
       * behind, on both platforms. Sizing #root to it means the box PM measures
       * against is the box the user can actually see, so its own scroll-into-view
       * does the right thing. On Android, where the window is already resized,
       * vv.height equals the inner height and this changes nothing.
       */
      function setupKeyboardRoom() {
        const vv = window.visualViewport;
        const scroller = document.getElementById("root");
        // No visualViewport: leave the CSS height:100% in place rather than
        // guessing an inset.
        if (!vv || !scroller) return;

        // Pull the focused thing back into view after the box shrinks. PM only
        // reveals the caret on selection changes, and the keyboard appearing is
        // not one, so the line being typed would otherwise stay hidden.
        const reveal = () => {
          const r = revealRect(scroller);
          if (!r) return;
          // What is both inside the scroller and not covered by the keyboard,
          // in the same layout coordinates as r. Scrolling #root (rather than
          // relying on the viewport pan) is what keeps the top of the band
          // reachable when iOS has shifted it.
          const box = scroller.getBoundingClientRect();
          const band = viewportBand();
          const top = Math.max(box.top, band.top);
          const bottom = Math.min(box.bottom, band.bottom);
          const margin = 24;
          if (bottom - top < margin * 2) return; // nothing usable to reveal into
          if (r.bottom > bottom - margin) {
            scroller.scrollTop += r.bottom - (bottom - margin);
          } else if (r.top < top + margin) {
            scroller.scrollTop -= top + margin - r.top;
          }
        };

        let frame = null;
        let lastHeight = null;
        const apply = () => {
          if (frame) cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            frame = null;
            /*
             * Put the scroller ON the band, not merely at its size. Sizing to
             * vv.height alone spans [0, height] while the band is
             * [offsetTop, offsetTop + height], so once iOS pans the viewport
             * the scroller would leave a strip above the keyboard and its
             * intersection with the band would shrink from both ends.
             */
            const band = viewportBand();
            const height = band.bottom - band.top;
            scroller.style.marginTop = band.top + "px";
            scroller.style.height = height + "px";
            // Reveal only when there is less room than before. A growing band
            // is the keyboard going away, and re-revealing then would undo a
            // scroll the user just made deliberately.
            const shrank = lastHeight !== null && height < lastHeight - 1;
            lastHeight = height;
            if (shrank) reveal();
            // The slash menu is clamped to the band this just moved.
            try { if (repositionSlash) repositionSlash(); } catch {}
          });
        };
        // resize covers Android (the window shrinks) and the iOS keyboard
        // appearing; scroll covers iOS panning the visual viewport afterwards,
        // which moves the visible region without resizing it.
        vv.addEventListener("resize", apply);
        vv.addEventListener("scroll", apply);
        apply();
      }
      setupKeyboardRoom();

      send({ type: "ready" });
    </script>
  </body>
</html>`;
}
