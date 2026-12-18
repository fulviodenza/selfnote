# Selfnote Mobile: design system and feel

> Requirement document for the mobile UI. Implementation treats this as the spec.
> The foundations shared by every client (planes, type roles, spacing, control
> sizes, selection, layout, component set, colour rules, states, motion) live in
> [`docs/DESIGN.md`](../../../docs/DESIGN.md) at the repo root, as F1 to F10.
> This file is the mobile column of those rules plus what is specific to the
> phone. Companion: `FEATURES.md` (what we build).

## 1. What this app is, and how it should feel

Selfnote is a **private, self-hosted thinking space**: your documents, on your
own server, syncing live. The mobile client is where you capture a thought on the
move and where you read back what you (or you on the laptop) wrote. It is not a
team SaaS dashboard and should not feel like one.

The feel we are after, in three words: **calm, tactile, yours.**

- **Calm**: the content is the interface. Chrome recedes; the page you're writing
  is the brightest, most present thing on screen. No decorative gradients, no
  cards within cards, nothing competing with the words.
- **Tactile**: every control is unmistakably pressable and answers the finger.
  Generous, consistent hit areas; a real press state; nothing that makes you aim.
- **Yours**: a personal instrument, not a rented one. The one place we spend
  personality is **typography**.

Anti-goals: the SaaS card kit, all-caps eyebrow labels, gradient washes as
decoration, a `→` glued onto button text, a wall of bordered buttons.

## 2. Signature idea: spend boldness on the page and the type

**The document is the hero, and typography carries the identity.** The user's
words on the page plane are set in a text serif; everything the app says is a
clean sans. That contrast is the whole personality.

## 3. Design tokens

Tokens are defined once in `packages/core/tokens.json`; `src/theme.ts` keeps the
mobile copy (`node scripts/check-tokens.mjs` from the repo root keeps them in
step). Components read colours from `useTheme()` and never hard-code a hex.

### 3.1 Colour: "Ink & Paper"

| Token           | Light     | Role |
|-----------------|-----------|------|
| `paper`         | `#F3F3F0` | The desk: bars, the tab bar, controls above a list. |
| `surface`       | `#FFFFFF` | The page: the editor, list content, sheets. |
| `surfaceSunken` | `#ECECE8` | Pressed rows, input wells, skeleton bars. |
| `ink`           | `#1B1D22` | Primary text. |
| `inkSoft`       | `#606670` | Secondary text, icons in rows, the idle tab. |
| `inkFaint`      | `#9A9EA6` | Disabled text, chevrons. |
| `hairline`      | `#E2E1DC` | Dividers, and the line between desk and page. |
| `accent`        | `#2B44C7` | The primary action, focus, links, the current place. |
| `accentPressed` | `#22369E` | Accent, pressed. |
| `accentWash`    | `#EAEDFB` | The selection wash. |
| `live`, `warn`, `danger` | | Sync state and destructive actions only. |

The dark palette has the same keys (`darkColors` in `src/theme.ts`).

Rules (F8): accent is for the primary action, focus, links and the selection
wash, nothing decorative. Buttons inside bars are ghost. Borders are for inputs,
dialogs, panels and separators.

### 3.2 Typography

- **Serif (Newsreader)** for the user's words on the page plane: the editor body
  and headings, page names in the Pages list (it is the content of that screen),
  empty-state lines, and screen titles.
- **Sans (Inter Tight)** for everything the app says: tabs, buttons, sheet items,
  labels, metadata.

| Role         | Family      | Size / line | Weight | Use |
|--------------|-------------|-------------|--------|-----|
| `title`      | Newsreader  | 28 / 34     | 600    | ScreenHeader titles, sheet titles |
| `docTitle`   | Newsreader  | 18 / 24     | 500    | Page rows, pushed-bar titles |
| `body`       | Inter Tight | 16 / 24     | 400    | Sheet items, list rows, inputs |
| `button`     | Inter Tight | 16 / 20     | 600    | Buttons |
| `label`      | Inter Tight | 14 / 18     | 500    | Field and section labels |
| `meta`       | Inter Tight | 13 / 16     | 400    | Timestamps, counts, tab labels (500) |

Sentence case everywhere. No all-caps labels.

The editor document (the WebView in `src/editor/editorHtml.ts`) matches the web
editor: body 17/1.65, headings serif 600 in `ink` at 32/1.2, 24/1.3 and 19/1.4,
links in `accent`, and the custom checkbox (outline, then the accent fill with a
check).

### 3.3 Spacing, radius, elevation, motion

- **Spacing**: 4, 8, 12, 16, 24, 32, 48; the screen gutter is 20.
- **Radius**: `sm 8` (inputs, chips), `md 12` (buttons), `lg 20` (sheets),
  `full` (FAB, status dot).
- **Elevation**: hairlines separate planes. The one floating shadow is for things
  that float over a plane: sheets, toasts, the FAB.
- **Motion**: press tint is immediate; sheets 180 to 220ms ease-out. Nothing
  moves on its own.

## 4. Control sizes (the load-bearing section)

The mobile column of F4, in `sizing` in `src/theme.ts`:

| Control | Size |
|---------|------|
| Row (page row, list row, sheet item) | 52 |
| Button | 48, primary 52 |
| Icon button | 44 visual, 48 hit |
| Input | 52 |
| Bar (screen header, pushed bar) | 56 |
| Tab bar | 56 plus the bottom safe area |
| FAB | 56 |
| Any touch target | at least 48 (smaller visuals get hit slop) |

## 5. Components

All in `src/ui/` and shown in Settings > Design > Component showcase. A screen
composes these and adds no one-off variants.

- **TabBar**: the four top-level places, Pages, Tasks, Graph and More, each an
  icon at 22 over a 13/500 label. On the desk with a hairline above. The current
  place is `accent`, the rest `inkSoft` (F5: one selection). Shown on those four
  screens only: not in the editor, not in a pushed screen, not while the keyboard
  is up, not under a sheet of the Pages list.
- **ScreenHeader**: a top-level screen's title in the serif at 28 on the left,
  at most two actions on the right. No border; the screen draws the hairline
  where its page plane begins (below the search field on Pages, below the filter
  chips on Tasks).
- **Pushed bar**: editor, shelves, Assets, Settings and history keep the 56 bar:
  back, title, actions.
- **Row**: the page-plane row, 52, with an optional indent, trailing slot and
  selected state.
- **SheetItem** and **SheetSeparator**: an action in a sheet. 52 high, icon 20,
  label 16, no border, pressed tint, `danger` when destructive. Action sheets are
  lists of these (`<Sheet list>`), in groups split by a separator, the
  destructive group last. A Button stays only for the one committing action of a
  form sheet (Save, Set due date, Create share link).
- **ListSection** and **ListRow**: grouped rows on More and Settings. The section
  title in the label style, then rows edge to edge between hairlines, no card.
  `padded` holds a form instead of rows.
- **Fab**: a 56 accent circle with a plus and the floating shadow.
- **SegmentedControl**: pick one of a few in place (theme, task status, 2D or
  3D). A hairline track 48 high; the chosen segment has the selection wash.
- **Checkbox**: 24 box, 48 hit; the accent fill with a check when ticked.
- **SkeletonRows**, **EmptyState**, **ErrorState**: the three states every list
  has (F9). Loading keeps the list's shape; empty is one line plus at most one
  action; error says what happened and offers Retry.
- **Button**, **IconButton**, **Input**, **Chip**, **Sheet**, **StatusDot**,
  **Toast**: as before.

## 6. Screens

- **Navigation**: four tabs. A page opens over the current tab and Back returns
  to it. The Pages list stays mounted (hidden) under every other screen, so it
  keeps its scroll, search and filter. Android back closes the top thing: a
  sheet, Settings, the tab switcher, the page, a shelf, then steps back to Pages
  from another tab, then leaves the app.
- **Pages**: header "Pages" with the labels switch and a "more" button whose
  sheet holds Expand all and Collapse all. The search field under it, then the
  label chips when labels are on. Rows: a 24 chevron slot (parents only), the
  page icon at 20 (a file glyph when it has none), the name in the serif at 18.
  A parent row toggles on tap and opens from its trailing arrow; a leaf opens on
  tap; long-press opens the page's action sheet (Rename, Add subpage | Move to,
  Move up, Move down, Archive | Move to trash). New page is the FAB, bottom
  right, 16 above the tab bar, hidden while the keyboard is up; the list is
  padded by what it covers.
- **Tasks**: header with Refresh, the status chips, then the grouped list. Task
  rows are 52 with the Checkbox.
- **Graph**: header with the 2D and 3D switch; the canvas full bleed.
- **More**: grouped rows. Library (Assets, Archive, Trash), App (Settings),
  Account (the signed-in email, Log out).
- **Settings**: a pushed screen in sections: Server, Appearance (segmented
  control), Voice, Calendar feed, Design (Component showcase), This device
  (Delete all data on this phone, in `danger`, last).
- **Editor**: the 56 bar (back, the title that opens rename, presence, status,
  tab count, page actions). The page actions sheet is SheetItems in groups.
- **Wide screens**: on a tablet, list screens centre their content in a 720
  column (`layout.column`); the graph stays full bleed.

## 7. Quality floor (non-negotiable)

Every interactive element has an accessibility label and a 48 target. Both
themes use theme colours only. Text never below 13. Nothing floats over the
last row of a list without the list being padded for it. Loading never blanks a
list that had content.

## 8. Implementation notes

- Tokens in `src/theme.ts`; primitives in `src/ui/`. Adding a primitive means
  adding it to `src/ui/index.ts` and to `src/screens/ShowcaseScreen.tsx`.
- `src/editor/editorHtml.ts` is one template literal holding a whole JS program.
  After touching it, run `node scripts/check-editor-html.mjs` here.
- Press feedback via `Pressable`'s `style` callback reading `pressed`.
