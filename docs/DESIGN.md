# Selfnote design: desk and sheet (v2)

This is the design every Selfnote client follows. The foundations (F1 to F10)
are shared by web, desktop, mobile and the website. The web and desktop section
is W1 to W13; mobile has its own in `apps/mobile/docs/DESIGN.md`. The token
values live in `packages/core/tokens.json` and are not restated here, except
where a rule needs one.

The components are on show at `/showcase.html` (web) and under Settings >
Component showcase (mobile). If something here and the showcase disagree, one
of them is a bug.

## Foundations

### F1. Desk and sheet

- **The desk** (`paper`) is the window: navigation and controls. The sidebar
  and the tab strip sit on it with no border and no fill of their own.
- **The sheet** (`surface`) is the one raised surface per window that holds
  what you read or write: a page, a list view, the graph. Radius 14, a 1px
  `hairline` ring, a soft shadow.
- **Raised** (`raised`) lifts a thing off the desk: the current tree row, the
  active tab, the search field. Each takes the hairline ring and a faint lift
  shadow.
- Things that float over either plane (menus, popovers, dialogs, toasts) take
  `surface`, radius 12, the hairline ring and `shadowFloating`. `scrim` sits
  behind a modal.

### F2. Type

- **Inter** (400, 500, 600) is everything the app says: navigation, buttons,
  menus, metadata, and page names wherever they are navigation (tree, tabs,
  breadcrumb, lists, linked references).
- **Newsreader** is the user's words: the page title, the document body and
  headings, quotes, empty-state lines, and view titles. On web it is the
  variable font with its optical size axis, so a 46px title takes the display
  cut and body text the text cut.
- **Code**: the system mono stack (`ui-monospace, "SF Mono", Menlo, Consolas,
  monospace`).

Web and desktop scale:

| Role | Family | Size / line | Weight | Colour |
| --- | --- | --- | --- | --- |
| Page title | Newsreader | 46 / 1.1, -0.022em | 600 | `ink` |
| View title | Newsreader | 34 / 1.15 | 600 | `ink` |
| H1 | Newsreader | 32 / 1.2 | 600 | `ink` |
| H2 | Newsreader | 27 / 1.25, -0.012em; 40 above, 10 below | 600 | `ink` |
| H3 | Newsreader | 21 / 1.35; 34 above, 12 below | 600 | `ink` |
| Body | Newsreader | 18.5 / 1.68, text column 700 | 400 | `inkBody` |
| Quote | Newsreader italic | 23 / 1.45 | 400 | `ink` |
| Row, button | Inter | 13.5 / 1.4 | 500 (current row 600) | `inkBody` / `ink` |
| Meta, section label | Inter | 12 to 12.5 | 400 to 500 | `inkSoft` |
| Code | mono | 13.5 / 1.7 (inline 14.5) | 400 | `inkBody` / `ink` |

Sentence case everywhere, no all-caps labels, no text below 12.

### F3. Spacing

Base 4. Sidebar sections 20 apart; rows 1 apart; the sheet's margin 0 10 10 2.
The document's own rhythm is in F2 (heading space above and below).

### F4. Control sizes

| | Desktop | Mobile |
| --- | --- | --- |
| Row (nav, tree, menu item) | 30, radius 7 | 52 |
| Button | 32 (30 in the sheet toolbar, 36 for a dialog's primary), radius 8 | 48, primary 52 |
| Icon button | 30 square, radius 7 (28 in the sidebar head, 22 in a row) | 44 visual, 48 hit |
| Input | 36 (search field 34) | 52 |
| Chip | 26 filter chip, 22 tint chip | 30 |
| Bar | tab strip 48, sheet toolbar 48 | header 56, tab bar 56 plus safe area |

### F5. One place

Exactly one thing says "where I am": the current tree row, nav row or tab is
`raised` with the hairline ring, its name in `ink` 600. A toggle (a filter, a
panel open) is not a place: it takes the `hover` fill or the `accentWash`,
never the raised style.

### F6. One layout

Every view is the sheet: a toolbar, then a centred column. Column widths: 700
of text for a page, 880 for list views, edge to edge for the graph.

### F7. One component set

Button (primary, secondary, ghost, danger), IconButton, Input, Field,
Checkbox, Chip, TintChip, SegmentedControl, Menu and MenuItem, Popover,
Dialog, SidePanel, ListRow, ViewHeading, Avatar, SyncDot, EmptyState,
ErrorState, SkeletonRows, Toast. Each is defined once (`apps/web/src/ui.tsx`)
and shown in the showcase. A screen composes these and adds no one-off
variants.

### F8. Colour

1. **Ink only.** Everything the app says or does is ink: the primary button
   (`accent` fill, `onAccent` text), the current place, checked boxes, links,
   the focus ring. There is no brand hue in chrome.
2. **Colour belongs to content.** Hue appears only in the user's things
   (labels, page icons, highlights, callouts, presence) and in status (sync,
   overdue, destructive).
3. **One loud thing per region.** One filled button per bar. The page title
   is the largest text on screen. Section labels are small and quiet.
4. `inkFaint` is for icons and chevrons only, never text. `inkSoft` is the
   quietest text colour; it passes 4.5:1 on `paper` and `surface` in both
   themes.
5. Separators: `hairline` on the desk, `hairlineSoft` on the sheet.
6. Text selection and highlights use `marker` with `markerInk`.

**Tints.** Five content tints, `violet`, `amber`, `blue`, `green`, `rose`,
each with `bg`, `ink` and `solid` per theme. A chip is `bg` with `ink` text; a
swatch, an icon stroke or a small square is `solid`.

**Label tints.** A label's tint comes from `labelTint` in `@selfnote/core`, so
web and mobile agree: a stored colour that names a tint or is a tint solid maps
straight back; any other stored colour takes the nearest tint by hue; a grey
or missing colour takes a tint from a stable hash of the name. No backend
change.

### F9. States

Every list and view has all three: loading (keep the previous content or show
skeleton rows, never a bare spinner over a blank page), empty (one line in the
serif plus at most one action) and error (what happened, plus Retry). Every
focusable control shows a 2px `accent` ring at 2px offset.

### F10. Motion

120ms for hover and press, 180ms ease-out for panels, popovers and dialogs.
None under reduce-motion.

## Web and desktop

The desktop app is the web build in a Tauri window, so everything here
applies to both.

### W1. Shell

```
+-----------+---------------------------------------------------+
| Sidebar   | Tabs (pills on the desk)                          |
| 264       | +-----------------------------------------------+ |
| on the    | | Toolbar 48: breadcrumb ......... sync  Share  | |
| desk      | |                                   +---------+ | |
|           | |        centred column             | outline | | |
|           | |        700 / 880                  |   150   | | |
|           | +-----------------------------------------------+ |
+-----------+---------------------------------------------------+
```

One sheet per window, margin 0 10 10 2. Every view (page, Tasks, Graph,
Assets, Archive, Trash) renders inside it; the graph fills it edge to edge.
History and Assist open as a 360 side panel inside the sheet. Breakpoints: the
sidebar becomes a drawer at 900 (the sheet then keeps a 10 margin on both
sides); side panels float over the page when the sheet is under 1000; under
720 of sheet the column padding drops to 24 and the breadcrumb shows only the
current page.

### W2. Sidebar (on the desk)

Top to bottom, sections 20 apart:

1. **Head**: the wordmark (Newsreader 22 / 600, the one serif on the desk),
   then Hide sidebar and New page icon buttons (28).
2. **Search field**: 34 high, `raised` with the hairline ring, "Search or jump
   to" and the shortcut as a small `accentWash` kbd. It opens the search
   palette (W9).
3. **Tasks** and **Graph** as nav rows: 30 high, radius 7, a 16 icon in
   `inkFaint`, 13.5 / 500.
4. **Pages**: a 12 / 500 `inkSoft` section label with New page (and Collapse
   all on hover). Tree rows are 30 high, radius 7, 1 apart: a 14 chevron (a 14
   spacer for leaves), the 16 icon, the name. Children sit in a block with
   `margin-left: 14px; padding-left: 6px` and a 1px `hairline` line on its
   left. Hover is `hover`; the current page follows F5. Add sub-page and More
   appear on hover and focus; right-click opens the same menu. Drag and drop
   reorders and nests; a drop target is ringed in ink.
5. **Labels**: the section label is a disclosure. Open, each label is a row
   with an 8px rounded square in its tint's `solid` and its page count on the
   right; clicking filters the tree (a toggle, so `hover` fill, not F5).
6. **Pinned to the bottom**: Assets, Archive, Trash (both take a dragged
   page), a `hairline` divider, then Settings with the open page's sync state
   on its right.

### W3. Tabs and the sheet toolbar

- **Tabs**: pills 30 high, radius 8, 13 / 500, on the desk. The page being
  shown is `raised` with the ring; the rest are `inkSoft` with `hover` on
  hover. A view leaves no tab lit. Middle-click closes.
- **Toolbar**: 48 high, no line under it. Left, the breadcrumb: ancestors in
  `inkSoft` (each opens that page), a faint slash, the current page in `ink`
  500. A view shows its name there. Right: the sync state ("Saved" with a 6px
  `live` dot; words in `warn` or `danger` when it needs attention), presence
  avatars (24, in their tint, overlapping), then icon buttons for attachments,
  AI actions, Assist, History and the page menu, and **Share** last as the one
  filled ink button (30 high, radius 8). Views put their controls here too
  (the Tasks filter and the graph's 2D/3D, as SegmentedControls).

### W4. Columns

Centred in the space left of any docked side panel. A page: 700 of text, 60
above the first thing, 96 below. A list view: 880, 28 above. Padding 48 at
the sides, 24 on a narrow sheet.

### W5. The page head

- The page icon, when it has one, in a 48 tile (radius 12) on `surfaceSunken`,
  22 above the title. No icon, no tile.
- **The title lives in the document**: a 46 heading at the top of the column.
  Typing in it renames the page (the same call as renaming from the tree,
  debounced, and again on blur); Enter moves the caret to the start of the
  body. A new page starts with the caret in its title. A page still named
  "Untitled" shows an empty title with that placeholder.
- **Meta row**, 16 under the title and 34 above the body, Inter 12.5
  `inkSoft`: the page's labels as tint chips (22 high, radius 6, 12 / 500),
  and "<n> linked pages" when other pages link here. There is no "Edited"
  time: the stored updated time moves on rename and move, not on writing. Add label and Suggest appear at the end on hover. A page that is a
  task shows its task controls on a quiet line under it.
- **On this page**: an outline fixed at the sheet's right (88 under the top
  of the scroller, right 28, 150 wide), Inter 12.5, from the document's H1 to
  H3 plus Linked references; the section in view in `ink` 500, the rest
  `inkSoft`, H3 indented 12. Click scrolls to it. Hidden below two headings,
  on a sheet under 1100, and while a side panel is open.

### W6. Panels and popovers

- **Share** is a Popover anchored under its button.
- **History** and **Assist** share one SidePanel slot: 360, inside the sheet
  under the toolbar, a `hairlineSoft` line on its left. Opening one closes the
  other.
- Every menu (page, tree row, attachments, AI actions, label picker) is the
  shared Menu: items 30 high, radius 7, a 16 icon in `inkFaint`, `hover` on
  hover. Popovers render into the document body with fixed positioning, so a
  scrolling sidebar cannot clip them.

### W7. Blocks

BlockNote's behaviour stays; these are its styles.

- **Callout**: the kind's tint `bg`, text in its `ink` at 17.5 / 1.55, an 18
  icon in its `solid`, radius 12, padding 14 18, no border and no left bar.
  Note is blue, tip green, warning amber, important violet, caution rose.
- **Quote**: a 2px `ink` rule, 22 to its right, italic 23 / 1.45 in `ink`.
- **To-do**: an 18 box, radius 5, 1.5px `inkFaint` outline; checked is an
  `ink` fill with an `onAccent` tick; done text is `inkSoft` with a faint line
  through. A to-do that is a task with a due date shows a chip at the right
  end of its line: the date ("Today", a weekday, "26 Jan") on `accentWash`,
  or rose "Overdue" once past due. The dates come from the page's tasks
  (`GET /documents/:id/tasks`) and are drawn over the editor, not in it.
- **Code block**: `surfaceSunken`, a 1px `hairlineSoft` ring, radius 12; its
  language over the code in Inter 12 `inkSoft`; a ghost Copy button on hover;
  mono 13.5 / 1.7. There is no syntax highlighter today; when one lands,
  keywords take `tints.violet.ink`, numbers `tints.blue.ink`, comments
  `inkSoft`.
- **Inline code**: `accentWash`, radius 5, mono 14.5 in `ink`.
- **Highlight**: `marker` fill, `markerInk` text, radius 4.
- **Links and page links**: `ink`, 500, a 1px underline in `inkFaint` at 4px
  offset. No blue anywhere.
- **Table**: header cells Inter 12.5 / 500 `inkSoft`, row lines
  `hairlineSoft`, no outer box. **Divider**: 1px `hairlineSoft`. **Image**:
  radius 10.
- **Sub-pages** and **Linked references**: a `hairlineSoft` line 56 above,
  the heading in Inter 13 / 600 (with a count chip), then a row per page:
  icon, name in Inter 14 / 500, and for a reference the text it links with in
  `marker`. Hover is `surfaceSunken`, radius 10.
- The editor's own popups (slash menu, formatting toolbar, link and table
  controls) take the Menu look and Inter through BlockNote's variables.

### W8. Views

Tasks, Assets, Archive and Trash open with a ViewHeading (Newsreader 34 / 600
and quiet meta beside it) at the top of the 880 column, then ListRows: 40
high, radius 8, `surfaceSunken` on hover, page names in Inter 13.5 / 500,
meta right aligned in 12.5 `inkSoft`, `hairlineSoft` between groups. Each has
the three states from F9. The graph fills the sheet; its links are ink, tree
edges `inkSoft`, nodes `inkFaint`.

### W9. Search palette

A Dialog near the top of the window with Menu-like rows. Each result shows the
page icon and name; text matches add a one-line snippet with the match in
`marker`. A footer row shows the keys: arrows to move, Enter to open, Esc to
close.

### W10. Settings

One Dialog, 720 wide, a Newsreader title in its head, its sections in a list
on the left: Account (email, Log out), Appearance (System, Light, Dark as a
SegmentedControl), Connections (access tokens, calendar feed, writing voice),
Import (Obsidian vault, and the AI labelling pass while labels are shown),
Help (shortcuts, the docs, the version).

### W11. Sign in and onboarding

One card on the desk: a label above each field, the error under the field it
belongs to, the primary ink button, and the server line as meta at the
bottom.

### W12. Desktop

The desktop window uses the system title bar (native decorations), so there
is no custom drag region or traffic-light inset to keep clear. The native
window title follows the open page or view ("Weekly plan - Selfnote"), set
through the Tauri window API from `desktop.ts` with
`core:window:allow-set-title` in the capabilities. It does nothing in a
browser.

### W13. Showcase and this file

`/showcase.html` shows every F7 component in both themes, plus the tints, the
desk (search field, tree with indent guide, label rows, tabs) and the sheet
(toolbar, page head, due chips, outline). Changes to a component change it
there too.
