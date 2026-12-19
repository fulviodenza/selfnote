/**
 * Component showcase: every web primitive and the feature pieces built on them,
 * in light and dark. Open /showcase.html. Without a ?theme it shows both themes
 * side by side, each in its own frame, since the tokens hang off <html>.
 *
 * Renders the real components from ui.tsx and the classes from styles.css, so
 * a change there shows up here. Every component of docs/DESIGN.md F7 is here.
 * Keep it in step with apps/mobile/src/screens/ShowcaseScreen.tsx.
 */
import "../fonts";
import "../styles.css";
import "./showcase.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import tokens from "@selfnote/core/tokens.json";
import { TINT_NAMES, labelTint, tintForColor } from "@selfnote/core";
import { Icon } from "../Icon";
import {
  Button,
  Checkbox,
  Chip,
  EmptyState,
  ErrorState,
  Field,
  HeaderBar,
  IconButton,
  Input,
  ListRow,
  MenuItem,
  MenuSeparator,
  SegmentedControl,
  SidePanel,
  SkeletonRows,
  Avatar,
  SyncDot,
  TintChip,
  ViewHeading,
} from "../ui";
import { PRIORITY_LABEL, PRIORITY_MARK } from "../tasks";

const theme = new URLSearchParams(location.search).get("theme");

/** Both themes side by side, each frame sized to its content. */
function Frames() {
  return (
    <div className="sc-frames">
      <Frame theme="light" />
      <Frame theme="dark" />
    </div>
  );
}

function Frame({ theme }: { theme: "light" | "dark" }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(1200);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source === ref.current?.contentWindow && typeof e.data?.scHeight === "number") {
        setHeight(e.data.scHeight);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return (
    <iframe
      ref={ref}
      title={`${theme} theme`}
      src={`?theme=${theme}`}
      className="sc-frame"
      style={{ height }}
    />
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="sc-section">
      <h2 className="sc-title">{title}</h2>
      {note ? <p className="sc-note">{note}</p> : null}
      {children}
    </section>
  );
}

const Row = ({ children }: { children: ReactNode }) => <div className="sc-row">{children}</div>;

const COLOR_VARS: Array<[string, string]> = [
  ["--paper", "paper (the desk)"],
  ["--surface", "surface (the sheet)"],
  ["--sunken", "surface sunken"],
  ["--raised", "raised"],
  ["--hover", "hover"],
  ["--ink", "ink"],
  ["--ink-body", "ink body"],
  ["--ink-soft", "ink soft"],
  ["--ink-faint", "ink faint (icons)"],
  ["--hairline", "hairline"],
  ["--hairline-soft", "hairline soft"],
  ["--accent", "accent (ink)"],
  ["--accent-wash", "accent wash"],
  ["--marker", "marker"],
  ["--live", "live"],
  ["--warn", "warn"],
  ["--danger", "danger"],
];

const CALLOUTS: Array<[string, string, string]> = [
  ["note", "Note", "Context worth knowing."],
  ["tip", "Tip", "A better way to do it."],
  ["important", "Important", "Do not skip this."],
  ["warning", "Warning", "This can go wrong."],
  ["caution", "Caution", "This loses data."],
];

const CALLOUT_ICON: Record<string, Parameters<typeof Icon>[0]["name"]> = {
  note: "help-circle",
  tip: "check",
  important: "sparkles",
  warning: "clock",
  caution: "x",
};

function Gallery() {
  const [seg, setSeg] = useState<"system" | "light" | "dark">("system");
  useEffect(() => {
    // Report height to the side-by-side parent, if any.
    const post = () => parent.postMessage({ scHeight: document.documentElement.scrollHeight }, "*");
    post();
    const ro = new ResizeObserver(post);
    ro.observe(document.body);
    return () => ro.disconnect();
  }, []);

  return (
    <main className="sc-page">
      <header className="sc-head">
        <h1 className="sc-h1">Selfnote components</h1>
        <p className="sc-note">
          Desk and sheet: a quiet desk, one raised sheet, and ink for everything the app says or
          does. Hue belongs to the user's things: labels, highlights, callouts, presence, and
          status. {theme === "dark" ? "Dark" : "Light"} theme.
        </p>
      </header>

      <Section title="Colour" note="From packages/core/tokens.json. Every client copy is checked against it.">
        <div className="sc-swatches">
          {COLOR_VARS.map(([v, name]) => (
            <div key={v} className="sc-swatch">
              <span className="sc-chipcolor" style={{ background: `var(${v})` }} />
              <span className="sc-swatch-name">{name}</span>
              <code className="sc-code">{v}</code>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Tints" note="Content colour only: labels, page icons, callouts, due chips, presence. A chip is bg with ink text; solid is a swatch or a stroke.">
        <Row>
          {TINT_NAMES.map((t) => (
            <TintChip key={t} tint={t}>
              {t[0].toUpperCase() + t.slice(1)}
            </TintChip>
          ))}
        </Row>
        <Row>
          {TINT_NAMES.map((t) => (
            <span key={t} className={`sc-prio tint-${t}`}>
              <span className="label-swatch" />
              {t}
            </span>
          ))}
        </Row>
        <Row>
          {["Ada", "Linus", "Grace"].map((n, i) => (
            <Avatar key={n} name={n} tint={tintForColor(tokens.presence[i])} />
          ))}
          <span className="sc-code">labelTint("Project") is {labelTint({ name: "Project" })}</span>
        </Row>
      </Section>

      <Section
        title="Type"
        note="Inter is everything the app says; Newsreader is the user's words: the page title, the document, empty-state lines. Sentence case, nothing below 12."
      >
        <div className="sc-type">
          <div style={{ fontFamily: "var(--font-serif)", fontSize: 46, fontWeight: 600, lineHeight: 1.1, letterSpacing: "-0.022em" }}>
            Page title 46
          </div>
          <div style={{ fontFamily: "var(--font-serif)", fontSize: 32, fontWeight: 600, lineHeight: 1.2 }}>H1 32</div>
          <div style={{ fontFamily: "var(--font-serif)", fontSize: 27, fontWeight: 600, lineHeight: 1.25, letterSpacing: "-0.012em" }}>
            H2 27
          </div>
          <div style={{ fontFamily: "var(--font-serif)", fontSize: 21, fontWeight: 600, lineHeight: 1.35 }}>H3 21</div>
          <div style={{ fontFamily: "var(--font-serif)", fontSize: 18.5, lineHeight: 1.68, color: "var(--ink-body)" }}>
            Body 18.5 on 1.68 in ink body, with <a className="doc-link" href="#type">a link</a>,{" "}
            <mark className="sc-mark">a highlight</mark> and <code className="sc-inline-code">inline code</code>.
          </div>
          <div style={{ fontSize: 13.5, fontWeight: 500 }}>UI row and button, Inter 13.5 / 500</div>
          <div style={{ fontSize: 12.5, color: "var(--ink-soft)" }}>Meta and section labels, Inter 12 to 12.5, ink soft</div>
        </div>
      </Section>

      <Section title="Radius and elevation" note="The sheet: radius 14, a hairline ring and a soft shadow. Menus, popovers and dialogs: radius 12 and the floating shadow.">
        <Row>
          {(["sm", "md", "lg"] as const).map((r) => (
            <div key={r} className="sc-box" style={{ borderRadius: `var(--radius-${r})` }}>
              {r} {tokens.radius[r]}
            </div>
          ))}
          <div className="sc-box" style={{ borderRadius: "var(--radius-sheet)", boxShadow: "var(--shadow-sheet)" }}>
            sheet
          </div>
          <div className="sc-box" style={{ borderRadius: "var(--radius-md)", boxShadow: "var(--shadow-floating)" }}>
            floating
          </div>
        </Row>
      </Section>

      <Section
        title="Button"
        note="32 tall; 30 in the sheet toolbar, 36 for the primary of a dialog. One filled ink button per bar; ghost elsewhere in bars; danger for what cannot be undone."
      >
        <Row>
          <Button variant="primary">Create page</Button>
          <Button variant="primary" size="sm">
            Share
          </Button>
          <Button variant="secondary">Cancel</Button>
          <Button variant="ghost" icon="link">
            Copy link
          </Button>
          <Button variant="ghost" icon="clock" pressed>
            History
          </Button>
          <Button variant="danger" icon="trash-2">
            Delete
          </Button>
        </Row>
        <Row>
          <Button variant="primary" size="lg">
            Log in
          </Button>
          <Button variant="primary" icon="plus">
            New page
          </Button>
          <Button variant="primary" disabled>
            Disabled
          </Button>
          <Button variant="danger" className="armed">
            Really delete?
          </Button>
        </Row>
      </Section>

      <Section title="IconButton" note="30 square, radius 7, ink soft until hovered. Pressed is a toggle, not a place.">
        <Row>
          <IconButton icon="sparkles" label="Assist" />
          <IconButton icon="clock" label="History" />
          <IconButton icon="more-horizontal" label="Page menu" />
          <IconButton icon="panel-left" label="Hide sidebar" pressed />
          <IconButton icon="chevrons-down-up" label="Collapse all" disabled />
        </Row>
      </Section>

      <Section title="Input, Checkbox, Chip, SegmentedControl">
        <div className="sc-stack" style={{ maxWidth: 320 }}>
          <Field label="Email" htmlFor="sc-email">
            <Input id="sc-email" placeholder="you@example.com" />
          </Field>
          <Field label="Password" htmlFor="sc-pass" error="That email and password don’t match.">
            <Input id="sc-pass" type="password" defaultValue="secret" aria-invalid />
          </Field>
        </div>
        <Row>
          <Checkbox label="Unchecked" />
          <Checkbox label="Checked" defaultChecked />
        </Row>
        <Row>
          <Chip on>All</Chip>
          <Chip>Saved</Chip>
          <Chip>Auto</Chip>
          <span className="label-chip suggestion">+ suggested</span>
          <span className="kbd">Ctrl K</span>
        </Row>
        <Row>
          <SegmentedControl
            label="Theme"
            value={seg}
            onChange={setSeg}
            options={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
        </Row>
      </Section>

      <Section title="Menu, Popover" note="Surface, radius 12, hairline ring, the floating shadow; 30 items, radius 7, the hover fill.">
        <Row>
          <div className="popover menu sc-static" role="menu">
            <MenuItem icon="edit-3">Rename</MenuItem>
            <MenuItem icon="archive">Archive</MenuItem>
            <MenuSeparator />
            <MenuItem icon="trash-2" danger>
              Move to trash
            </MenuItem>
          </div>
          <div className="popover sc-static" style={{ width: 280 }}>
            <div className="share-pop">
              <div className="share-pop-head">
                <span className="share-pop-title">Share links</span>
                <Button variant="primary" icon="link">
                  Create link
                </Button>
              </div>
              <div className="share-empty">No links yet.</div>
            </div>
          </div>
        </Row>
      </Section>

      <Section title="Dialog" note="A card on the scrim: a serif title in the head, the body, and a footer for actions.">
        <div className="sc-scrim">
          <div className="dialog sc-static" style={{ width: 380 }}>
            <div className="dialog-head">
              <h2 className="dialog-title">Restore this version?</h2>
              <IconButton icon="x" label="Close" />
            </div>
            <div className="dialog-body">
              <p className="dialog-text">Your current state is saved as a restore point first.</p>
            </div>
            <div className="dialog-foot">
              <Button>Cancel</Button>
              <Button variant="primary" size="lg">
                Restore
              </Button>
            </div>
          </div>
        </div>
      </Section>

      <Section title="SidePanel" note="History and Assist share one 360 slot inside the sheet, under the toolbar.">
        <div className="sc-panel">
          <SidePanel
            title="Version history"
            icon="clock"
            onClose={() => undefined}
            actions={<Button variant="ghost">Save version</Button>}
          >
            <div className="history-filters">
              <Chip on>All</Chip>
              <Chip>Saved</Chip>
              <Chip>Auto</Chip>
            </div>
            <div className="history-empty">No saved versions yet.</div>
          </SidePanel>
        </div>
      </Section>

      <Section title="ListRow and ViewHeading" note="Views open with a serif title in an 880 column; rows are 40, page names in Inter, meta right aligned in ink soft.">
        <div className="sc-box sc-wide sc-list">
          <ViewHeading meta="13 open">Tasks</ViewHeading>
          <section className="list-group">
            <div className="list-group-head">
              Today <span className="list-group-count">2</span>
            </div>
            <ListRow
              leading={<Checkbox aria-label="Done" />}
              icon={<Icon name="file-text" size={16} />}
              title="Draft the new pricing page copy"
              meta={
                <>
                  <span className="task-prio prio-high">{PRIORITY_MARK.high}</span>
                  <span>Today · 11:30</span>
                </>
              }
              onClick={() => undefined}
            />
            <ListRow
              leading={<Checkbox aria-label="Done" defaultChecked />}
              icon={<Icon name="file-text" size={16} />}
              title="Book the dentist"
              titleClassName="done"
              meta="Today"
              onClick={() => undefined}
            />
          </section>
          <section className="list-group">
            <ListRow
              icon={<Icon name="image" size={16} />}
              title="whiteboard.png"
              meta="240 KB · 12/1/2026"
              actions={
                <Button variant="danger" icon="trash-2">
                  Delete
                </Button>
              }
            />
          </section>
          <SkeletonRows count={2} />
        </div>
      </Section>

      <Section title="EmptyState and errors" note="Every list has loading, empty (one line, at most one action) and error (what happened, and Retry).">
        <div className="sc-box sc-wide">
          <EmptyState
            title="No tasks yet. Any page can become one from its page menu."
            action={{ label: "New page", icon: "plus", onClick: () => undefined }}
          />
          <ErrorState message="Couldn’t load this list." onRetry={() => undefined} />
        </div>
      </Section>

      <Section title="Toast" note="Confirmations that need no modal.">
        <Row>
          <span className="toast">
            Moved “Groceries” to trash <button className="toast-action">Undo</button>
          </span>
        </Row>
      </Section>

      <Section title="The desk" note="Sidebar and tabs sit on the desk with no border. The one place you are is raised with a hairline ring (F5); children get the indent guide.">
        <div className="sc-desk">
          <button className="search-field">
            <Icon name="search" size={15} />
            <span className="search-field-text">Search or jump to</span>
            <kbd className="kbd">Ctrl K</kbd>
          </button>
          <button className="nav-row">
            <Icon name="check-square" size={16} />
            <span className="nav-row-text">Tasks</span>
          </button>
          <div className="section-label">
            <span className="section-label-text">Pages</span>
            <IconButton icon="plus" label="New page" size={14} />
          </div>
          <div className="row">
            <span className="row-toggle">
              <Icon name="chevron-down" size={14} />
            </span>
            <span className="row-icon">
              <Icon name="file-text" size={16} />
            </span>
            <span className="row-title">Projects</span>
          </div>
          <div className="tree-children">
            <div className="row active">
              <span className="row-spacer" />
              <span className="row-icon">
                <Icon name="file-text" size={16} />
              </span>
              <span className="row-title">Website relaunch</span>
            </div>
            <div className="row">
              <span className="row-spacer" />
              <span className="row-icon">
                <Icon name="file-text" size={16} />
              </span>
              <span className="row-title">Kickoff meeting</span>
              <span className="row-actions" style={{ display: "flex" }}>
                <IconButton icon="plus" label="Add sub-page" size={14} />
                <IconButton icon="more-horizontal" label="More" size={14} />
              </span>
            </div>
          </div>
          <div className="section-label">
            <span className="section-label-text">Labels</span>
          </div>
          <button className="nav-row label-row">
            <span className="label-swatch tint-violet" />
            <span className="nav-row-text">Project</span>
            <span className="nav-count">4</span>
          </button>
          <div className="sidebar-divider" />
          <button className="nav-row">
            <Icon name="sliders" size={16} />
            <span className="nav-row-text">Settings</span>
            <SyncDot tone="live">Synced</SyncDot>
          </button>
        </div>
        <div className="sc-tabs">
          <div className="tab active">
            <span className="tab-icon">
              <Icon name="file-text" size={14} />
            </span>
            <span className="tab-title">Website relaunch</span>
            <button className="tab-close" aria-label="Close tab">
              <Icon name="x" size={12} />
            </button>
          </div>
          <div className="tab">
            <span className="tab-icon">
              <Icon name="file-text" size={14} />
            </span>
            <span className="tab-title">Weekly plan</span>
          </div>
        </div>
      </Section>

      <Section title="The sheet" note="Toolbar 48 with no line under it: breadcrumb left; sync, presence, icon buttons and Share (the one filled button) right. The title lives in the document.">
        <div className="sheet sc-sheet">
          <HeaderBar
            actions={
              <>
                <SyncDot tone="live">Saved</SyncDot>
                <span className="presence">
                  <Avatar name="Priya" tint="green" />
                  <Avatar name="Marco" tint="rose" />
                </span>
                <IconButton icon="sparkles" label="Assist" />
                <IconButton icon="clock" label="History" />
                <IconButton icon="more-horizontal" label="Page menu" />
                <Button variant="primary" size="sm" className="bar-share">
                  Share
                </Button>
              </>
            }
          >
            <nav className="crumbs">
              <span className="crumb-item">
                <button className="crumb">Projects</button>
                <span className="crumb-sep">/</span>
              </span>
              <span className="crumb-current">Website relaunch</span>
            </nav>
          </HeaderBar>
          <div className="sc-sheet-body">
            <div className="page-icon-tile">🚩</div>
            <h1 className="page-title-h">
              <span className="page-title">Website relaunch</span>
            </h1>
            <div className="page-meta">
              <TintChip tint="violet">Project</TintChip>
              <TintChip tint="amber">Q4</TintChip>
              <span className="page-meta-text">Edited 2 hours ago</span>
              <span className="page-meta-sep">·</span>
              <span className="page-meta-text">2 linked pages</span>
            </div>
            <div className="sc-due">
              <Checkbox label="First homepage mockups" />
              <span className="due-chip sc-static">Wed</span>
              <span className="due-chip tint-rose sc-static">Overdue</span>
            </div>
          </div>
        </div>
        <nav className="outline sc-static">
          <span className="outline-title">On this page</span>
          <button className="outline-item current">Goals</button>
          <button className="outline-item">This week</button>
          <button className="outline-item deep">Redirects</button>
        </nav>
      </Section>

      <Section title="Tasks" note="Status from the mark and the fill; priority from ink marks.">
        <Row>
          <span className="task-pill status-todo">
            <span className="task-pill-mark"><Icon name="circle" size={14} /></span>To do
          </span>
          <span className="task-pill status-in_progress">
            <span className="task-pill-mark"><Icon name="clock" size={14} /></span>In progress
          </span>
          <span className="task-pill status-done">
            <span className="task-pill-mark"><Icon name="check" size={14} /></span>Done
          </span>
        </Row>
        <Row>
          {(["high", "medium", "low"] as const).map((p) => (
            <span key={p} className="sc-prio">
              <span className={`task-prio prio-${p}`}>{PRIORITY_MARK[p]}</span>
              {PRIORITY_LABEL[p]}
            </span>
          ))}
        </Row>
      </Section>

      <Section title="Callouts" note="Each kind is a tint: note blue, tip green, warning amber, important violet, caution rose. No border, no left bar.">
        <div className="sc-stack" style={{ fontFamily: "var(--font-serif)" }}>
          {CALLOUTS.map(([kind, label, text]) => (
            <div key={kind} className={`callout callout-${kind}`}>
              <div className="callout-icon-wrap">
                <Icon name={CALLOUT_ICON[kind]} size={18} />
              </div>
              <div className="callout-body">
                <strong>{label}.</strong> {text}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Status" note="Sync state, the history badges, and other people in the room.">
        <Row>
          <SyncDot tone="live">Saved</SyncDot>
          <SyncDot tone="warn">Connecting</SyncDot>
          <SyncDot tone="danger">Reconnecting</SyncDot>
          <SyncDot tone="idle">Offline</SyncDot>
        </Row>
        <Row>
          <span className="history-badge">auto</span>
          <span className="history-badge manual">manual</span>
          <span className="history-badge restore">restore</span>
        </Row>
      </Section>
    </main>
  );
}

if (theme === "light" || theme === "dark") {
  document.documentElement.dataset.theme = theme;
  createRoot(document.getElementById("root")!).render(<Gallery />);
} else {
  document.body.classList.add("sc-host");
  createRoot(document.getElementById("root")!).render(<Frames />);
}
