# Selfnote design

This is the design every Selfnote client follows. The foundations (F1 to F10)
are shared by web, desktop, mobile and the website. Each client adds its own
section below them; the web and desktop section is W1 to W13. The tokens
themselves live in `packages/core/tokens.json` and are not restated here.

The components are on show at `/showcase.html` (web) and under Settings >
Component showcase (mobile). If something here and the showcase disagree, one
of them is a bug.

## Foundations

### F1. Two planes

- **Desk** (`paper`): navigation and controls. The sidebar, the tab strip, the
  bottom tab bar.
- **Page** (`surface`): what you read and write. The document, a list view, a
  dialog.

Hairlines separate planes. The one floating shadow is only for things that
float over a plane: menus, popovers, dialogs, toasts, the mobile FAB.

### F2. Type roles

- **Sans (Inter Tight) is everything the app says**: navigation, buttons,
  menus, view titles in bars, metadata, and page names where they are
  navigation (the web sidebar tree, tabs, the breadcrumb).
- **Serif (Newsreader) is the user's words on the page plane**: the document
  body and headings, and page names where the list of pages is the content of
  the screen (the mobile Pages list, sub-pages and linked references inside a
  document, empty-state lines).

No other mixing. A control is never serif; document text is never sans.

Desktop scale: 12 meta, 13 secondary, 14 default UI, 15 emphasised UI.
Document: body 17/1.65, H1 32/1.2, H2 24/1.3, H3 19/1.4, all serif 600 in
`ink`. Mobile scale: 13 meta, 14 label, 16 body and buttons, 18 page rows, 28
screen titles.

Sentence case everywhere. No all-caps labels.

### F3. Spacing

One scale: 4, 8, 12, 16, 24, 32, 48. Nothing off the scale.

### F4. Control sizes

| | Desktop | Mobile |
| --- | --- | --- |
| Row (nav, tree, menu item) | 32 | 52 |
| Button | 32 (36 for the primary in a dialog) | 48, primary 52 |
| Icon button | 28 visual, 32 hit | 44 visual, 48 hit |
| Input | 36 | 52 |
| Bar | tab strip 40, header bar 48 | header 56, tab bar 56 plus safe area |

### F5. One selection

Exactly one thing is highlighted as "where I am", on every client. A toggle
(labels shown, a panel open) is not a place and never uses the selection
style.

### F6. One layout

Every screen is a bar plus a centred column. The bar has identity on the left
and actions on the right. Column widths: 720 for documents, 880 for list
views, full bleed only for the graph.

### F7. One component set

Button (primary, secondary, ghost, danger), IconButton, Input, Checkbox, Chip,
SegmentedControl, Menu and MenuItem, Popover, Dialog, SidePanel, ListRow,
EmptyState, Toast. Each is defined once and shown in the showcase. A screen
composes these and adds no one-off variants.

### F8. Colour

The tokens do not change. Rules for using them:

- `accent` is for the primary action, focus, links and the selection wash.
  Nothing decorative.
- Buttons inside bars are ghost (no border). Borders are for inputs, dialogs,
  panels and separators.
- Status colours stay semantic (sync state, destructive).

### F9. States

Every list and view has all three: loading (keep the previous content or show
skeleton rows, never a bare spinner over a blank page), empty (one line plus
at most one action) and error (what happened, plus Retry). Every focusable
element shows the 2px accent focus ring.

### F10. Motion

120ms for hover and press, 180ms ease-out for panels, popovers and dialogs.
None under reduce-motion.

## Web and desktop

The desktop app is the web build in a Tauri window, so everything here
applies to both.

### W1. Shell

```
+-----------+----------------------------------------------+
| Sidebar   | Tab strip (40)                               |
| 264       +----------------------------------------------+
|           | Header bar (48): identity ......... actions  |
|           +----------------------------------------------+
|           |        centred column          | side panel  |
|           |        720 / 880               | 360         |
+-----------+----------------------------------------------+
```

The same three rows for every page and every view. Breakpoints: the sidebar
becomes a drawer at 900, side panels float over the page at 1100, and the
bar goes icon only (with 24 column padding) at 720.

### W2. Sidebar (desk plane, all sans)

Top to bottom:

1. **Header**: the wordmark and one icon button (hide sidebar). Nothing else.
2. **Navigation**: Search (with the shortcut hint), Tasks, Graph. 32px rows,
   16px icon, 14/500.
3. **Pages**: a 12/600 `inkSoft` section label with Collapse all and New page
   on its right, then the tree: 32px rows, 14px sans, the page's icon (or a
   file glyph), a chevron for parents, 16px indent per level. Clicking a row
   opens the page; the chevron folds it. Hover shows two actions only: add
   sub-page, and a "more" menu (Rename, Archive, Move to trash) on the shared
   Menu. Right-click opens the same menu.
4. **Labels**: the same kind of section label, as a disclosure. Open, it shows
   label chips on pages and lists the label filter chips. It is not a place,
   so it never takes the selection style.
5. **Library**: Assets, Archive, Trash, as navigation rows. Archive and Trash
   also take a dragged page.
6. **Footer**: Settings, which opens the dialog in W10.

Selection (F5): a tree row is selected only while its page is showing; a
navigation row only while its view is showing. Opening a view leaves the tab
strip with no active tab; clicking a tab returns to that page.

### W3. Header bar

- **Left, identity**: for a page, the parent chain as a breadcrumb in
  `inkSoft` (each crumb opens that page), then the page's icon and title
  (clicking the title renames it). For a view, its name at 15/600 and its
  count.
- **Right, actions**: sync status (a dot while synced, words otherwise),
  presence, then ghost buttons: attachments, AI actions, Assist, Share,
  History, and the page menu. Icon plus label above 720px, icon only below.
- Views put their controls here too: the Tasks status filter and the graph's
  2D/3D, both SegmentedControls. A view has no Close button; you leave it by
  going somewhere else.

### W4. Content column

Centred in the space left of any docked side panel. Text measure 720 for
documents, 880 for Tasks, Assets, Archive and Trash. Padding 48 at the sides,
24 below 720px. 32 above the first block.

### W5. Page meta row

Inside the column, above the first block, aligned with the text: label chips
and Add label (while labels are shown) and the task controls (when the page is
a task). "Make this a task" and "Remove task" are in the page menu.

### W6. Panels and popovers

- **Share** is a Popover anchored under its button. It does not move the
  document.
- **History** and **Assist** are one SidePanel slot: 360px, from directly under
  the header bar to the bottom, hairline on its left. Opening one closes the
  other.
- Every menu (page, tree row, attachments, AI actions) is the shared Menu:
  surface, radius 12, hairline, the floating shadow, 32px items at 14px with a
  16px icon. Popovers render into the document body with fixed positioning,
  so a scrolling sidebar cannot clip them.

### W7. Document typography and controls

- `button, input, select, textarea { font: inherit }`, and the editor's own
  popups (slash menu, formatting toolbar, link and table controls) use the
  sans through BlockNote's variables. No popup in the browser's default font.
- Headings in `ink` at the F2 sizes. Links in `accent` with a 1px underline,
  the same colour once visited.
- Checkboxes are a custom 16px box, radius 4, `accent` fill with a white tick
  when checked, in the editor and in Tasks.
- Sub-pages and Linked references sit in the same column with serif page
  names.

### W8. Views

Tasks, Assets, Archive and Trash use the 880 column and ListRow: 40px rows,
hairlines between groups only, metadata right aligned in 13 `inkSoft`. Each
has the three states from F9. The graph is full bleed under the header bar;
its labels do not overlap at rest (a label that would collide is skipped, and
the one under the pointer always shows).

### W9. Search palette

A Dialog near the top of the window with Menu-like rows. Each result shows the
page icon and name; text matches add a one-line snippet with the match
marked. A footer row shows the keys: arrows to move, Enter to open, Esc to
close.

### W10. Settings

One Dialog, 720 wide, its sections in a list on the left: Account (email, Log
out), Appearance (System, Light, Dark as a SegmentedControl), Connections
(access tokens, calendar feed, writing voice), Import (Obsidian vault, and the
AI labelling pass while labels are shown), Help (shortcuts, the docs, the
version).

### W11. Sign in and onboarding

One card: a label above each field, the error under the field it belongs to,
and the server line as meta at the bottom.

### W12. Desktop

The native window title follows the open page or view ("Weekly plan -
Selfnote"), set through the Tauri window API from `desktop.ts` with
`core:window:allow-set-title` in the capabilities. It does nothing in a
browser.

### W13. Showcase and this file

`/showcase.html` shows every F7 component in both themes, plus the shell
pieces built from them. Changes to a component change it there too.
