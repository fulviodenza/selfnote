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
  ["--paper", "paper"],
  ["--surface", "surface"],
  ["--hover", "surface sunken"],
  ["--ink", "ink"],
  ["--ink-soft", "ink soft"],
  ["--ink-faint", "ink faint"],
  ["--hairline", "hairline"],
  ["--accent", "accent"],
  ["--accent-press", "accent pressed"],
  ["--accent-wash", "accent wash"],
  ["--live", "live (sync only)"],
  ["--warn", "warn (sync only)"],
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
  tip: "sparkles",
  important: "check-square",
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
          Ink and Paper: warm paper, slate ink, one cobalt accent. Live, warn and danger mean sync
          state and destructive actions, never decoration. {theme === "dark" ? "Dark" : "Light"} theme.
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

      <Section
        title="Type"
        note="Sans is everything the app says; serif is the user's words on the page (F2). Sentence case, no all-caps."
      >
        <div className="sc-type">
          <div style={{ fontFamily: "var(--font-serif)", fontSize: 32, fontWeight: 600, lineHeight: 1.2 }}>
            Heading 1, serif 32
          </div>
          <div style={{ fontFamily: "var(--font-serif)", fontSize: 24, fontWeight: 600, lineHeight: 1.3 }}>
            Heading 2, serif 24
          </div>
          <div style={{ fontFamily: "var(--font-serif)", fontSize: 19, fontWeight: 600 }}>Heading 3, serif 19</div>
          <div style={{ fontFamily: "var(--font-serif)", fontSize: 17, lineHeight: 1.65 }}>
            Body, serif 17 on 1.65, with <a className="doc-link" href="#type">a link</a> in the accent.
          </div>
          <div style={{ fontSize: 15, fontWeight: 600 }}>Emphasised UI, sans 15</div>
          <div style={{ fontSize: 14 }}>Default UI, sans 14</div>
          <div style={{ fontSize: 13, color: "var(--ink-soft)" }}>Secondary, sans 13, ink soft</div>
          <div style={{ fontSize: 12, color: "var(--ink-soft)" }}>Meta, sans 12</div>
        </div>
      </Section>

      <Section title="Radius and elevation" note="Hairlines separate planes; one soft shadow, only for things that float.">
        <Row>
          {(["sm", "md", "lg"] as const).map((r) => (
            <div key={r} className="sc-box" style={{ borderRadius: `var(--radius-${r})` }}>
              {r} {tokens.radius[r]}
            </div>
          ))}
          <div className="sc-box" style={{ boxShadow: "var(--shadow-floating)", border: "none" }}>
            floating
          </div>
        </Row>
      </Section>

      <Section
        title="Button"
        note="32 tall, 36 for the primary of a dialog. One primary per screen; ghost inside bars; danger for what cannot be undone."
      >
        <Row>
          <Button variant="primary">Create page</Button>
          <Button variant="secondary">Cancel</Button>
          <Button variant="ghost" icon="share-2">
            Share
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

      <Section title="IconButton" note="28 visual inside a 32 hit area. Pressed is a toggle, not a place.">
        <Row>
          <IconButton icon="plus" label="New page" />
          <IconButton icon="more-horizontal" label="More" />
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
          <Chip on>Work</Chip>
          <Chip>Reading</Chip>
          <Chip>Travel</Chip>
          <span className="label-chip">reading</span>
          <span className="label-chip suggestion">+ suggested</span>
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

      <Section title="Menu, Popover" note="Surface, radius 12, hairline, the floating shadow; 32px items at 14 with a 16px icon.">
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

      <Section title="Dialog" note="A card on the scrim. Head bar with the title, body, and a footer for actions.">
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

      <Section title="SidePanel" note="History and Assist share one 360 slot under the header bar.">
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

      <Section title="ListRow" note="40px rows; hairlines between groups only; metadata right aligned in 13 ink soft.">
        <div className="sc-box sc-wide sc-list">
          <section className="list-group">
            <div className="list-group-head">
              Today <span className="list-group-count">2</span>
            </div>
            <ListRow
              leading={<Checkbox aria-label="Done" />}
              icon={<Icon name="file-text" size={16} />}
              title="Draft the new pricing page copy"
              titleClassName="serif"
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
              titleClassName="serif done"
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

      <Section title="Shell" note="The desk: navigation rows and the page tree. Exactly one row is where you are (F5).">
        <div className="sc-desk">
          <button className="nav-row">
            <Icon name="search" size={16} />
            Search <span className="nav-kbd">Ctrl+K</span>
          </button>
          <button className="nav-row active">
            <Icon name="check-square" size={16} />
            Tasks
          </button>
          <div className="section-label">
            <span className="section-label-text">Pages</span>
            <IconButton icon="plus" label="New page" />
          </div>
          <div className="row" style={{ paddingLeft: 4 }}>
            <span className="row-toggle">
              <Icon name="chevron-down" size={12} />
            </span>
            <span className="row-icon">
              <Icon name="file-text" size={16} />
            </span>
            <span className="row-title">Website relaunch</span>
          </div>
          <div className="row" style={{ paddingLeft: 20 }}>
            <span className="row-spacer" />
            <span className="row-icon">
              <Icon name="file-text" size={16} />
            </span>
            <span className="row-title">Kickoff notes</span>
            <span className="row-actions" style={{ display: "flex" }}>
              <IconButton icon="plus" label="Add sub-page" size={14} />
              <IconButton icon="more-horizontal" label="More" size={14} />
            </span>
          </div>
        </div>
        <div className="sc-box sc-wide sc-bar">
          <HeaderBar
            actions={
              <>
                <span className="status">
                  <span className="dot" style={{ background: "var(--live)" }} />
                </span>
                <Button variant="ghost" icon="share-2">
                  <span className="btn-label">Share</span>
                </Button>
                <Button variant="ghost" icon="clock">
                  <span className="btn-label">History</span>
                </Button>
                <IconButton icon="more-horizontal" label="Page menu" />
              </>
            }
          >
            <span className="crumb-item">
              <button className="crumb">Website relaunch</button>
              <span className="crumb-sep">/</span>
            </span>
            <button className="bar-title">
              <span className="bar-title-text">Kickoff notes</span>
            </button>
          </HeaderBar>
        </div>
      </Section>

      <Section title="Tasks" note="Status from the mark and the weight; priority from ink marks.">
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

      <Section title="Callouts" note="Note takes the accent; tip and important are ink; warning and caution keep their meaning.">
        <div className="sc-stack">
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

      <Section title="Status" note="The one place live, warn and danger appear: sync state.">
        <Row>
          {(
            [
              ["--live", "Live"],
              ["--warn", "Syncing"],
              ["--danger", "Offline"],
            ] as const
          ).map(([v, word]) => (
            <span key={v} className="sc-status">
              <span className="sc-dot" style={{ background: `var(${v})` }} />
              {word}
            </span>
          ))}
        </Row>
        <Row>
          <span className="history-badge">auto</span>
          <span className="history-badge manual">manual</span>
          <span className="history-badge restore">restore</span>
        </Row>
        <Row>
          {tokens.presence.map((c, i) => (
            <span key={c} className="presence-chip" style={{ color: c }}>
              {["Ada", "Linus", "Grace", "Alan", "Ken"][i]}
            </span>
          ))}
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
