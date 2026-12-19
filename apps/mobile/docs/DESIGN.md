# Selfnote Mobile: design system (UI v2, "desk and sheet")

> Requirement document for the mobile UI. Implementation treats this as the spec.
> The foundations shared by every client (tokens, tints, type, the ink rule,
> states) live in [`docs/DESIGN.md`](../../../docs/DESIGN.md) at the repo root.
> This file is the phone column of those rules plus what is specific to the
> phone. Companion: `FEATURES.md` (what we build).

## 1. What this app is, and how it should feel

Selfnote is a **private, self-hosted thinking space**: your documents, on your
own server, syncing live. The phone is where you capture a thought on the move
and read back what you wrote elsewhere. It is not a team dashboard and should
not feel like one.

Four principles, the same on every client:

1. **Desk and sheet.** The screen is a quiet desk (`paper`). Content sits on one
   raised sheet (`surface`) with a hairline ring. Navigation lives on the desk;
   nothing on the desk has a border of its own.
2. **Ink only.** Everything the app says or does is ink: the primary button, the
   current tab, checked boxes, links, focus. There is no brand hue in chrome.
3. **Colour belongs to content.** Hue appears only in the user's things (labels,
   callouts, highlights, presence) and in status (synced, overdue).
4. **One loud thing per region.** One filled button per bar. The page title is
   the largest text on screen. Section labels are small and quiet.

## 2. Tokens

Tokens are defined once in `packages/core/tokens.json`. `src/theme.ts` keeps the
mobile copy and `src/editor/editorHtml.ts` the WebView's; run
`node scripts/check-tokens.mjs` from the repo root after any change. Components
read colours from `useTheme()` and never hard-code a hex.

### 2.1 Palette

| Token | Light | Dark | Role |
|---|---|---|---|
| `paper` | `#F1F0ED` | `#0F0F0E` | The desk: the top-level screen headers, pushed-screen bars |
| `surface` | `#FFFFFF` | `#181817` | The sheet: the page list, the editor, sheets, the tab bar |
| `surfaceSunken` | `#F6F5F2` | `#121211` | Wells: code blocks, the page icon tile, skeletons |
| `raised` | `#FFFFFF` | `#232321` | Lifted off the desk: the search field, the chosen segment |
| `hover` | `#E7E6E2` | `#1E1E1C` | The pressed fill of rows, buttons and tabs |
| `ink` | `#1A1918` | `#F0EFEC` | Titles, text in chrome |
| `inkBody` | `#2B2A28` | `#D6D4CF` | Document body text |
| `inkSoft` | `#6B6964` | `#A19F99` | Secondary text (4.5:1 on paper and surface) |
| `inkFaint` | `#85837E` | `#7F7D78` | Icons and chevrons only, never text |
| `hairline` | `#E2E0DB` | `#2A2A28` | Rings and separators on the desk, indent guides |
| `hairlineSoft` | `#ECEAE6` | `#292927` | Separators on the sheet, the tab bar's top line |
| `accent` | `#1A1918` | `#F0EFEC` | The primary action, focus, checked (it is ink) |
| `accentWash` | `#ECEBE7` | `#272725` | Neutral chips, the pressed format, inline code |
| `onAccent` | `#FFFFFF` | `#151514` | Text on an ink fill |
| `marker` / `markerInk` | `#FFE896` / `#1A1918` | `#4D4012` / `#FFE08A` | Highlight, search hits |
| `live`, `warn`, `danger` | | | Sync state and destructive actions only |

### 2.2 Tints

Five content tints, each with `bg`, `ink` and `solid` (in `theme.ts` as flat
keys such as `violetBg`; read them with `tint(colors, "violet")`): violet,
amber, blue, green, rose. `bg` with `ink` text is a chip; `solid` is a glyph or
a swatch.

A label's tint comes from `labelTint` in `@selfnote/core`, the same function
the web app uses: the stored colour when it names or is near a tint, else a
stable hash of the name. Use `labelColors(colors, label)`; never write a second
hash. Callouts: note blue, tip green, warning amber, important violet, caution
rose.

### 2.3 Type

Newsreader is for the user's words and screen titles; Inter is for the
interface, page names in rows included (they are navigation). Both are bundled
(`src/fonts.ts`), one family per weight. No mono face is bundled: code uses the
system one. Sentence case everywhere, no all-caps labels, text never below 12.

| Role (`type.*`) | Family | Size / line | Use |
|---|---|---|---|
| `screenTitle` | Newsreader 600 | 34 / 38, -0.02em | Pages, Tasks, Graph, More |
| `pageTitle` | Newsreader 600 | 35 / 39 | A page's title (drawn in the WebView; native copy for the showcase) |
| `title` | Newsreader 600 | 26 / 32 | Sheet titles, the sign-in wordmark |
| `barTitle` | Newsreader 600 | 20 / 26 | Pushed-screen bars (Settings, History, Assets) |
| `emptyLine` | Newsreader 500 | 18 / 24 | The line of an empty state |
| `rowTitle` | Inter 500 | 16 / 22 | Page names in rows |
| `body` | Inter 400 | 16 / 24 | Sheet items, list rows, inputs |
| `button` | Inter 500 | 16 / 20 | Buttons |
| `label` | Inter 500 | 14 / 18 | Field and section labels, chips |
| `meta` | Inter 400 | 13 / 17 | Meta lines, counts, sync state |

Tab labels are Inter 12 (500, the current one 600).

The editor document (`editorHtml.ts`) is the phone scale of the web document:
title 35 / 1.12, body Newsreader 18.5 / 1.6 in `inkBody`, H1 30, H2 25, H3 20
(serif 600 in `ink`). The WebView cannot see the app's bundled fonts, so it
loads Newsreader and Inter from the same CDN as the editor and falls back to
the system faces offline.

### 2.4 Spacing, radius, elevation, motion

- **Spacing**: 4, 8, 12, 16, 20, 24, 32, 48; the screen gutter is 20.
- **Radius**: `sm 8`, `md 12` (buttons, inputs, the search field, rows on the
  sheet, icon buttons), `lg 20` (bottom sheets), `sheet 22` (the Pages list
  sheet), chips 9 (7 in the page head), `full` (the FAB, dots).
- **Elevation**: hairlines separate planes. `shadow.floating` is for the FAB,
  bottom sheets and the toast; `shadow.raised` is the faint lift of the search
  field and the chosen segment.
- **Motion**: press feedback is immediate; sheets 180 to 220ms. Nothing moves
  on its own.

## 3. Sizes

In `sizing` in `src/theme.ts`:

| Control | Size |
|---|---|
| Row (page row, list row, sheet item) | 52 |
| Button | 48, primary 52 |
| Icon button | 44 visual, 48 hit |
| Input | 52; the desk search field 46 |
| Chip | 30 on the desk, 24 in the page head (hit area grown to 44) |
| Bar (screen header, pushed bar, editor bar) | 56 |
| Tab bar | 56 plus the bottom safe area |
| FAB | 56 |
| Formatting targets (selection bar) | 44 |
| Any touch target | at least 44, most 48 (smaller visuals get hit slop) |

## 4. Components

All in `src/ui/` and shown in Settings > Design > Component showcase
(`src/screens/ShowcaseScreen.tsx`). A screen composes these and adds no one-off
variants.

- **Screen**: the desk (`paper`) or, for the editor, `surface`. `bottomColor`
  paints the iOS bottom inset, so the tab bar on `surface` reaches the edge.
- **ScreenHeader**: a top-level screen's title (`screenTitle`) on the desk, with
  at most a sync state and two actions on the right. No border.
- **SearchField**: 46, radius 12, `raised` with a hairline ring and the raised
  shadow, a search glyph, Inter 16, a clear button once there is text.
- **Chip**: 30, radius 9, Inter 13.5 / 500. Idle is neutral (`raised` with a
  hairline ring) or a label's tint; chosen is always the ink chip (ink fill,
  `onAccent` text).
- **Button**: primary is ink with `onAccent` text; secondary is `surface` with a
  hairline ring; ghost is ink text; destructive is danger text. Pressed is
  `accentPressed` or `hover`.
- **IconButton**: 44 square, radius 12, `hover` when pressed.
- **Checkbox**: a 22 box, radius 6, a 1.5 `inkFaint` outline; checked is an ink
  fill with an `onAccent` check. The editor's to-dos draw the same box in CSS.
- **SegmentedControl**: an `accentWash` track 48 high; the chosen segment is
  `raised` with ink text at 600, the rest `inkSoft`.
- **TabBar**: Pages, Tasks, Graph, More, each an icon 22 over a 12 label, on
  `surface` with a `hairlineSoft` line above. The current tab is ink 600, the
  rest `inkSoft` 500. Shown on those four screens only: not in the editor, not
  in a pushed screen, not while the keyboard is up, not under a Pages sheet.
- **Fab**: a 56 ink circle with an `onAccent` plus and the floating shadow.
- **StatusDot**: a 6 dot in the state's colour and the word in `inkSoft` 13:
  "Saved" in the editor, "Synced" on Pages, "Syncing", "Offline".
- **Row**, **ListSection** and **ListRow**: rows on the sheet, 52, `hover` when
  pressed, `hairlineSoft` separators.
- **Sheet**, **SheetItem**, **SheetSeparator**: bottom sheets on `surface`,
  radius 20, the scrim behind; items 52 with an icon 20, `hover` when pressed,
  `danger` when destructive, the destructive group last.
- **SkeletonRows**, **EmptyState**, **ErrorState**: the three states every list
  has. Loading keeps the list's shape; empty is one serif line plus at most one
  action; error says what happened and offers Retry.
- **Input**, **Toast**: `raised` field with a hairline ring and an ink focus
  ring; the toast is ink with `surface` text.

## 5. Screens

- **Navigation**: four tabs. A page opens over the current tab and Back returns
  to it. The Pages list stays mounted (hidden) under every other screen, so it
  keeps its scroll, search and filter. Android back closes the top thing first.
- **Pages**: the header area is the desk. "Pages" in `screenTitle`, then on the
  right the list's sync state ("Synced" once the list has loaded from the
  server, "Syncing" while it first loads, "Offline" when it could not) and the
  more button. Its sheet holds Show labels (the labels switch), Expand all and
  Collapse all. Below, the search field, then, when labels are on (or a filter
  is active), the label chips: "All" first as the ink chip, each label in its
  tint, the chosen one ink. Then the list as a sheet: `surface`, top corners
  22, a hairline ring, running down behind the tab bar.
  - Rows are 52, radius 12: a chevron 18 (a spacer on a leaf whose siblings
    have one, and on every top-level leaf), the page icon at 20 (the emoji, or a
    file glyph in `inkFaint`), the name in `rowTitle`. Nested rows step in 30,
    with a 1px `hairline` guide per level under the parent's chevron.
  - A parent shows its child count on the right and an open button after it: a
    tap on a parent toggles it (it is a container), the button opens it. A leaf
    opens on tap. Long press opens the page's action sheet.
  - There is no meta line under page names: the only time the client has is
    `updated_at`, and it does not move when a page's content is edited (only on
    rename and move), so an "Edited" time would be wrong.
  - New page is the FAB, 20 from the right and 16 above the tab bar.
- **Editor**: the whole screen is the sheet (`surface`).
  - Bar, 56, no line under it: back, the parent page's name in `inkSoft` 15
    ("Pages" for a top-level page), presence, the sync state, **Share** as a
    small ink pill (34 high, radius 10), the open-tab count and the page menu.
  - The page head is the first thing in the document (`#pagehead` in
    `editorHtml.ts`), so it scrolls with it: the icon tile (44, radius 12, the
    emoji on `surfaceSunken`; nothing when the page has no icon), the title
    (Newsreader 35, editable, placeholder "Untitled"), then the meta row: the
    page's labels as tint chips (when labels are on) and a quiet "Label" button,
    the task chips of a task page (status, priority, due; the due chip rose with
    "Overdue" when past due), or a quiet "Make task" button.
  - Editing the title renames the page with the same call as a rename from the
    list, after a pause and at once on blur or Enter; Enter moves the caret to
    the start of the body. A rename from elsewhere shows up when the title is
    not being edited. A typed title ends the naming from the first heading.
  - A tap on a label chip or "Label" opens the Labels sheet (add, remove,
    rename, delete, Suggest); a tap on a task chip opens the Task sheet
    (status, priority, due, remove). Both are native sheets over the WebView.
  - Blocks follow the web styles: callout in its tint (radius 12, no border),
    quote with a 2px ink rule in italic 20, to-dos with the 20 box and done text
    in `inkSoft` struck through, code block as a `surfaceSunken` well with its
    language in Inter 12, inline code on `accentWash`, highlight in `marker`,
    links in ink 500 with a faint underline, tables with Inter headers and soft
    row lines, a soft divider, images radius 10.
  - The selection bar (shown while text is selected) is a raised strip of 44
    targets in Inter; a format the selection already has (it is already a
    quote or a callout) is pressed, with the `accentWash` fill.
- **Tasks, Graph, More, Settings, Assets, Archive, Trash, sheets, sign-in and
  onboarding**: the same tokens and primitives (Inter, ink buttons, tint chips,
  the ink checkbox, raised segments), page names in `rowTitle`. Their layouts
  are as before.
- **Wide screens**: on a tablet, list screens centre their content in a 720
  column (`layout.column`); the graph stays full bleed.

## 6. Quality floor

Every interactive element has an accessibility label and a 44 target (most 48).
Both themes use theme colours only, and text passes 4.5:1 (`inkFaint` is never
text). Nothing floats over the last row of a list without the list being padded
for it. Loading never blanks a list that had content.

## 7. Implementation notes

- Tokens in `src/theme.ts`; primitives in `src/ui/`. Adding a primitive means
  adding it to `src/ui/index.ts` and to `src/screens/ShowcaseScreen.tsx`.
- `src/editor/editorHtml.ts` is one template literal holding a whole JS program:
  escape backslashes twice and never use a backtick in it. After touching it,
  run `node scripts/check-editor-html.mjs` here.
- The page head talks to React Native over the bridge: RN sends `page` (title,
  icon, labels, task chips) whenever it changes and again on `ready`; the
  WebView sends `titleChange` and `pageAction` (`labels`, `task`, `makeTask`).
- Press feedback via `Pressable`'s `style` callback reading `pressed`.
