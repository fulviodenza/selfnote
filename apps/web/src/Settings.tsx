/**
 * Settings (docs/DESIGN.md W10): one Dialog, 720 wide, with its sections in a
 * list on the left. Replaces the sidebar's theme switch, the gear's three-item
 * menu, the separate Connections and Import modals, and the Help link that
 * left the app.
 */
import { useEffect, useState } from "react";
import { api } from "./api";
import { ConnectionsSection } from "./Connections";
import { BulkLabelButton } from "./LabelBar";
import { Icon, type IconName } from "./Icon";
import { isDesktop } from "./desktop";
import { Button, Dialog, MOD, SegmentedControl, cls } from "./ui";

export type ThemeChoice = "system" | "light" | "dark";
export type SettingsSection = "account" | "appearance" | "connections" | "import" | "help";

const SECTIONS: Array<{ id: SettingsSection; label: string; icon: IconName }> = [
  { id: "account", label: "Account", icon: "user" },
  { id: "appearance", label: "Appearance", icon: "sun" },
  { id: "connections", label: "Connections", icon: "link" },
  { id: "import", label: "Import", icon: "download" },
  { id: "help", label: "Help", icon: "help-circle" },
];

const DOCS_URL = "https://github.com/fulviodenza/selfnote#readme";

export function SettingsDialog({
  initial = "account",
  onClose,
  workspaceId,
  themeChoice,
  onThemeChoice,
  labelsShown,
  onLogout,
  onPickVault,
}: {
  initial?: SettingsSection;
  onClose: () => void;
  workspaceId: string | null;
  themeChoice: ThemeChoice;
  onThemeChoice: (c: ThemeChoice) => void;
  /** The AI bulk-label step only makes sense while labels are in view. */
  labelsShown: boolean;
  onLogout: () => void;
  onPickVault: () => void;
}) {
  const [section, setSection] = useState<SettingsSection>(initial);
  /*
   * Connections stays mounted once opened. It shows a new token or calendar
   * address exactly once, and unmounting it on a section change threw that
   * away before it could be copied.
   */
  const [connectionsSeen, setConnectionsSeen] = useState(initial === "connections");
  useEffect(() => {
    if (section === "connections") setConnectionsSeen(true);
  }, [section]);
  const current = SECTIONS.find((s) => s.id === section)!;

  return (
    <Dialog title="Settings" onClose={onClose} width={720}>
      <div className="settings">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              className={cls("nav-row", s.id === section && "active")}
              aria-current={s.id === section ? "page" : undefined}
              onClick={() => setSection(s.id)}
            >
              <Icon name={s.icon} size={16} />
              {s.label}
            </button>
          ))}
        </nav>
        <div className="settings-body">
          <h3 className="settings-title">{current.label}</h3>
          {section === "account" && <AccountSection onLogout={onLogout} />}
          {section === "appearance" && (
            <div className="settings-group">
              <div className="settings-row">
                <span className="settings-value">Theme</span>
                <SegmentedControl
                  label="Theme"
                  value={themeChoice}
                  onChange={onThemeChoice}
                  options={[
                    { value: "system", label: "System" },
                    { value: "light", label: "Light" },
                    { value: "dark", label: "Dark" },
                  ]}
                />
              </div>
              <p className="settings-text">
                System follows your device and switches with it. The choice is kept on this
                device.
              </p>
            </div>
          )}
          {connectionsSeen && (
            <div hidden={section !== "connections"}>
              <ConnectionsSection workspaceId={workspaceId} />
            </div>
          )}
          {section === "import" && (
            <>
              <div className="settings-group">
                <div className="settings-group-title">Obsidian vault</div>
                <p className="settings-text">
                  Pick your vault folder and every Markdown note becomes a Selfnote page. Folders
                  become nested pages and images move into Assets.
                </p>
                <div>
                  <Button variant="primary" icon="download" onClick={onPickVault}>
                    Choose vault folder…
                  </Button>
                </div>
              </div>
              {labelsShown && workspaceId && (
                <div className="settings-group">
                  <div className="settings-group-title">After importing</div>
                  <p className="settings-text">
                    Let the AI read your notes and label every unlabeled page, so the label
                    filters are useful from day one.
                  </p>
                  <div>
                    <BulkLabelButton workspaceId={workspaceId} />
                  </div>
                </div>
              )}
            </>
          )}
          {section === "help" && <HelpSection />}
        </div>
      </div>
    </Dialog>
  );
}

function AccountSection({ onLogout }: { onLogout: () => void }) {
  const email = api.email();
  return (
    <>
      <div className="settings-group">
        <div className="settings-row">
          <span className="settings-value">Email</span>
          <span className="settings-text">{email ?? "Signed in"}</span>
        </div>
      </div>
      <div className="settings-group">
        <div className="settings-row">
          <span className="settings-text">Sign out of Selfnote on this device.</span>
          <Button variant="danger" icon="log-out" onClick={onLogout}>
            Log out
          </Button>
        </div>
      </div>
    </>
  );
}

const keys = (...k: string[]) => k.map((x) => <kbd key={x}>{x}</kbd>);

function HelpSection() {
  // The browser keeps Ctrl/Cmd+W for itself; Alt+W is the alias there.
  const closeTab = isDesktop() ? keys(`${MOD}W`) : keys("Alt+W");
  return (
    <>
      <div className="settings-group">
        <div className="settings-group-title">Keyboard shortcuts</div>
        <dl className="shortcut-list">
          <dt>Search and jump to a page</dt>
          <dd>{keys(`${MOD}K`)}</dd>
          <dt>Show or hide the sidebar</dt>
          <dd>{keys(`${MOD}\\`)}</dd>
          <dt>Version history</dt>
          <dd>{keys(`${MOD}Shift+H`)}</dd>
          <dt>Close the page tab</dt>
          <dd>{closeTab}</dd>
          <dt>Insert a block</dt>
          <dd>{keys("/")}</dd>
          <dt>Link another page</dt>
          <dd>{keys("[[")}</dd>
          <dt>Close the top layer</dt>
          <dd>{keys("Esc")}</dd>
        </dl>
      </div>
      <div className="settings-group">
        <div className="settings-row">
          <span className="settings-text">Guides and setup notes.</span>
          <a className="btn btn-secondary" href={DOCS_URL} target="_blank" rel="noreferrer">
            <Icon name="external-link" size={16} />
            Documentation
          </a>
        </div>
        <div className="settings-row">
          <span className="settings-text">Version</span>
          <span className="settings-value">{__APP_VERSION__}</span>
        </div>
      </div>
    </>
  );
}
