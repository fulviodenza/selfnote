import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { CollaborativeEditor, createImporter, type EditorUser } from "@selfnote/editor";
import {
  FRAGMENT_NAME,
  docFromUpdatesBase64,
  vaultError,
  type VaultDetail,
  type VaultDocConnection,
  type VaultPage,
  type VaultStore,
  type VaultView,
} from "@selfnote/core";
import { api, type Document } from "../api";
import { Button, HeaderBar, Input, toast } from "../ui";
import { PageTitle } from "../pageParts";
import { asDocument } from "./VaultSection";
import { LOCK_CHOICES, lockMinutes, setLockMinutes, useVaults, type LockChoice } from "./store";
import { parseVaultTab, vaultTab, VAULTS_TAB } from "./tabs";
import "./vaults.css";

import { encode, exportVault, History, useVaultFiles } from "./data";

export async function transferIn(store: VaultStore, id: string, page: Document) {
  if (
    !confirm(
      "Copy the latest synced text and blocks to this vault and trash the original? The original, its links, attachments and backups remain outside vault encryption.",
    )
  )
    return;
  if ((await api.listShares(page.id)).shares.length)
    throw new Error("Revoke public links before moving this page.");
  const source = docFromUpdatesBase64((await api.getContent(page.id)).updates);
  const state = Y.encodeStateAsUpdate(source);
  source.destroy();
  const next = await store.addPage(id, { title: page.title, icon: page.icon, state });
  await api.updateDocument(page.id, { trashed: true });
  return vaultTab(id, next);
}

export async function transferOut(store: VaultStore, id: string, pageId: string, ws: string) {
  const v = store.vault(id)!;
  const p = v.pages.find((x) => x.id === pageId)!;
  if (v.pages.some((x) => x.parent_id === pageId)) throw new Error("Move child pages first.");
  if (
    !confirm(
      "Publish the synced copy as an unencrypted workspace page and trash the vault version? Workspace members will have access.",
    )
  )
    return;
  const state = await store.docState(id, pageId);
  if (!store.vault(id)) return;
  if (state.length) {
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, state);
      if (doc.getXmlFragment(FRAGMENT_NAME).toString().includes("https://vault.invalid/"))
        throw new Error("Export the vault or remove encrypted attachments before moving this page.");
    } finally {
      doc.destroy();
    }
  }
  const next = await api.createDocument(ws, null, p.title);
  if (state.length) await api.setContent(next.id, encode(state));
  if (p.icon) await api.updateDocument(next.id, { icon: p.icon });
  store.trashPage(id, pageId);
  return next.id;
}

type Props = { tab: string; user: EditorUser; theme: "light" | "dark"; onOpen: (tab: string) => void };

export function VaultSheet(props: Props) {
  const store = useVaults();
  const t = parseVaultTab(props.tab)!;
  const v = t.vaultId ? store.vault(t.vaultId) : undefined;
  const p = v?.pages.find((x) => x.id === t.pageId && !x.trashed);
  return v && p ? (
    <VaultEditor key={props.tab} {...props} v={v} p={p} />
  ) : (
    <Home key={props.tab} v={v} onOpen={props.onOpen} />
  );
}

function Home({ v, onOpen }: { v?: VaultView; onOpen: Props["onOpen"] }) {
  const s = useVaults();
  const [detail, detailSet] = useState<VaultDetail>();
  const [pass, setPass] = useState("");
  const [repeat, setRepeat] = useState("");
  const [recovery, setRecovery] = useState("");
  const [recover, setRecover] = useState(false);
  const [secret, setSecret] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("viewer");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const unlocked = s.state === "unlocked";
  const setup = s.state === "none";
  const owner = v?.role === "owner";
  const id = v?.id;
  useEffect(() => {
    let live = true;
    if (id)
      void s
        .detail(id)
        .then((d) => live && detailSet(d))
        .catch((e) => live && setErr(vaultError(e)));
    return () => {
      live = false;
    };
  }, [s, id, v?.members]);
  useEffect(() => {
    if (!unlocked) {
      setSecret("");
      detailSet(undefined);
      setEmail("");
      setName("");
    }
  }, [unlocked]);
  async function run(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      await fn();
      if (id && s.vault(id)) detailSet(await s.detail(id));
    } catch (e) {
      setErr(vaultError(e));
    } finally {
      setBusy(false);
    }
  }
  const credentials = (
    <>
      <Input
        type="password"
        autoComplete="off"
        placeholder={
          unlocked || setup || recover ? "New vault passphrase · 12+ characters" : "Vault passphrase"
        }
        value={pass}
        onChange={(e) => setPass(e.target.value)}
      />
      {(unlocked || setup || recover) && (
        <Input
          type="password"
          autoComplete="off"
          placeholder="Repeat passphrase"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
        />
      )}
    </>
  );
  const submit = () =>
    run(async () => {
      if ((setup || recover || unlocked) && repeat !== pass) throw new Error("Passphrases do not match.");
      if (setup) setSecret(await s.setup(pass));
      else if (unlocked) {
        await s.changePassphrase(pass);
        toast("Passphrase changed");
      } else if (recover) await s.recover(recovery, pass);
      else await s.unlock(pass);
      setPass("");
      setRepeat("");
      setRecovery("");
      setRecover(false);
    });
  return (
    <div className="view">
      <HeaderBar
        actions={
          unlocked && (
            <Button icon="lock" onClick={() => s.lock()}>
              Lock
            </Button>
          )
        }
      >
        <Button variant="ghost" icon="shield" onClick={() => onOpen(VAULTS_TAB)}>
          Vaults
        </Button>
      </HeaderBar>
      <div className="view-scroll">
        <fieldset className="column vault-home" disabled={busy}>
          <h1>{v?.name ?? (setup ? "Protect your pages" : unlocked ? "Your vaults" : "Unlock vaults")}</h1>
          {err && <p role="alert">{err}</p>}
          {busy && <p role="status">Working…</p>}
          {!unlocked ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <p>
                One private passphrase opens your encrypted page trees on all your devices. Use a different
                passphrase from your login.
              </p>
              {recover && (
                <Input
                  type="password"
                  placeholder="Recovery key"
                  value={recovery}
                  onChange={(e) => setRecovery(e.target.value)}
                />
              )}
              {credentials}
              <Button type="submit" variant="primary" icon="unlock">
                {setup ? "Set up vaults" : recover ? "Recover access" : "Unlock"}
              </Button>
              {!setup && (
                <Button variant="ghost" onClick={() => setRecover(!recover)}>
                  {recover ? "Use passphrase" : "Use recovery key"}
                </Button>
              )}
            </form>
          ) : secret ? (
            <section>
              <h2>Save your recovery key</h2>
              <p>
                Keep this offline. If you lose both your passphrase and this key, your pages cannot be
                recovered.
              </p>
              <code>{secret}</code>
              <Button onClick={() => setSecret("")}>I saved the key</Button>
            </section>
          ) : (
            <>
              {!v ? (
                <>
                  {s.v1.map((old) => (
                    <form
                      key={old.id}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const password = String(new FormData(e.currentTarget).get("old"));
                        void run(async () => {
                          const data = await s.readV1(old.id, password);
                          const target = await s.createVault(data.name || "Imported");
                          const importer = createImporter();
                          for (const n of data.notes) {
                            const state = Uint8Array.from(atob(await importer.toUpdateBase64(n.body)), (c) =>
                              c.charCodeAt(0),
                            );
                            await s.addPage(target, { title: n.title, state });
                          }
                          if (old.owned && confirm("Import complete. Delete the original snapshot?"))
                            await s.dropV1(old.id);
                          onOpen(vaultTab(target));
                        });
                      }}
                    >
                      <h2>Import previous vault · {old.id.slice(0, 8)}</h2>
                      <Input type="password" name="old" placeholder="Previous vault password" required />
                      <Button type="submit">Import pages</Button>
                    </form>
                  ))}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(async () => onOpen(vaultTab(await s.createVault(name))));
                    }}
                  >
                    <Input
                      placeholder="Vault name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                    <Button icon="plus" variant="primary" type="submit">
                      Create vault
                    </Button>
                  </form>
                  {s.vaults.map((x) => (
                    <Button key={x.id} icon="unlock" onClick={() => onOpen(vaultTab(x.id))}>
                      {x.name} · {x.role}
                    </Button>
                  ))}
                </>
              ) : (
                <>
                  <div className="vault-line">
                    <span>
                      {v.role} · {v.pages.filter((x) => !x.trashed).length} pages ·{" "}
                      {Math.ceil((detail?.bytes ?? 0) / 1024)} KB
                    </span>
                    <Button disabled={!v.ready} icon="download" onClick={() => run(() => exportVault(s, v))}>
                      Export Markdown
                    </Button>
                    {v.role !== "viewer" && (
                      <Button
                        variant="primary"
                        disabled={!v.ready}
                        icon="plus"
                        onClick={() => onOpen(vaultTab(v.id, s.createPage(v.id)))}
                      >
                        New page
                      </Button>
                    )}
                    {owner && (
                      <Button
                        onClick={() => {
                          const n = prompt("Vault name", v.name);
                          if (n?.trim()) void run(() => s.renameVault(v.id, n));
                        }}
                      >
                        Rename
                      </Button>
                    )}
                  </div>
                  <p>
                    Vaults use local search. Assist, public links, MCP, Tasks, calendar and Graph require
                    server access to page content and are unavailable here.
                  </p>
                  <section>
                    <h2>Members</h2>
                    <p>Compare fingerprints privately with each member. Invitees must set up vaults first.</p>
                    {detail?.members.map((m) => (
                      <div key={m.user_id} className="vault-line">
                        <span>
                          {m.email} · {m.role}
                          <br />
                          <code>{m.fingerprint}</code>
                        </span>
                        {owner && !m.you && (
                          <>
                            <Button
                              onClick={() =>
                                run(() =>
                                  s.setRole(v.id, m.user_id, m.role === "viewer" ? "editor" : "viewer"),
                                )
                              }
                            >
                              Make {m.role === "viewer" ? "editor" : "viewer"}
                            </Button>
                            <Button
                              variant="danger"
                              onClick={() => {
                                if (
                                  confirm(
                                    "Remove access and rotate keys? Downloaded copies cannot be recalled.",
                                  )
                                )
                                  void run(() => s.removeMember(v.id, m.user_id));
                              }}
                            >
                              Remove
                            </Button>
                          </>
                        )}
                      </div>
                    ))}
                    {owner && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void run(async () => {
                            await s.invite(v.id, email.trim(), role);
                            setEmail("");
                          });
                        }}
                      >
                        <Input
                          type="email"
                          placeholder="Account email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                        />
                        <div className="vault-line">
                          <select
                            aria-label="Role"
                            value={role}
                            onChange={(e) => setRole(e.target.value === "viewer" ? "viewer" : "editor")}
                          >
                            <option value="viewer">Viewer</option>
                            <option value="editor">Editor</option>
                          </select>
                          <Button type="submit">Invite</Button>
                        </div>
                      </form>
                    )}
                  </section>
                  <section>
                    <h2>Trash</h2>
                    {!v.pages.some((x) => x.trashed) && <p>No deleted pages</p>}
                    {v.pages
                      .filter((x) => x.trashed)
                      .map((x) => (
                        <div key={x.id} className="vault-line">
                          <span>{x.title || "Untitled"}</span>
                          {v.role !== "viewer" && (
                            <Button onClick={() => run(async () => s.restorePage(v.id, x.id))}>
                              Restore
                            </Button>
                          )}
                          {owner && (
                            <Button
                              variant="danger"
                              onClick={() => {
                                if (confirm("Permanently delete this page and its children?"))
                                  void run(() => s.deletePage(v.id, x.id));
                              }}
                            >
                              Delete forever
                            </Button>
                          )}
                        </div>
                      ))}
                  </section>
                </>
              )}
              <section>
                <h2>Security</h2>
                <label>
                  Lock after inactivity{" "}
                  <select
                    value={lockMinutes()}
                    onChange={(e) => setLockMinutes(e.target.value as LockChoice)}
                  >
                    {LOCK_CHOICES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <p>Your fingerprint · {s.fingerprint}</p>
                <details>
                  <summary>Change passphrase or recovery key</summary>
                  {credentials}
                  <Button onClick={submit}>Update passphrase</Button>
                  <Button
                    onClick={() => {
                      if (confirm("Replace your current recovery key?"))
                        void run(async () => setSecret(await s.renewRecoveryKey()));
                    }}
                  >
                    Replace recovery key
                  </Button>
                </details>
              </section>
              {v && (
                <Button
                  variant="danger"
                  onClick={() => {
                    if (
                      confirm(
                        owner
                          ? "Delete this vault and all its pages for everyone forever?"
                          : "Leave this vault?",
                      )
                    )
                      void run(async () => {
                        if (owner) await s.deleteVault(v.id);
                        else await s.leaveVault(v.id);
                        onOpen(VAULTS_TAB);
                      });
                  }}
                >
                  {owner ? "Delete vault" : "Leave vault"}
                </Button>
              )}
            </>
          )}
        </fieldset>
      </div>
    </div>
  );
}

function VaultEditor({ v, p, user, theme, onOpen }: Props & { v: VaultView; p: VaultPage }) {
  const s = useVaults();
  const [conn, setConn] = useState<VaultDocConnection>();
  const [status, setStatus] = useState("connecting");
  const title = useRef<HTMLTextAreaElement>(null);
  const body = useRef<() => void>(() => {});
  const editable = v.role !== "viewer";
  const files = useVaultFiles(s, v.id, p.id);
  useEffect(() => {
    const c = s.openDoc(v.id, p.id);
    let live = true;
    void c.whenLoaded.then(() => {
      if (live) setConn(c);
    });
    const off = c.onStatus(setStatus);
    return () => {
      live = false;
      off();
      s.releaseDoc(v.id, c);
      c.destroy();
    };
  }, [s, v.id, p.id, editable]);
  return (
    <div className="view">
      <HeaderBar
        actions={
          <>
            {conn && <History s={s} vault={v.id} page={p.id} conn={conn} editable={editable} />}
            <Button icon="lock" onClick={() => s.lock()}>
              Lock
            </Button>
          </>
        }
      >
        <Button className="vault-crumb" variant="ghost" icon="shield" onClick={() => onOpen(vaultTab(v.id))}>
          <span>{v.name}</span>
        </Button>
        {p.parent_id && (
          <Button className="vault-crumb" variant="ghost" onClick={() => onOpen(vaultTab(v.id, p.parent_id!))}>
            <span>{v.pages.find((x) => x.id === p.parent_id)?.title || "Parent"}</span>
          </Button>
        )}
        <span className="bar-count">
          Encrypted · {status}
          {!editable && " · Read only"}
        </span>
      </HeaderBar>
      <div className="view-body">
        <div className="view-scroll">
          <div className="column doc">
            <Button
              variant="ghost"
              disabled={!editable}
              onClick={() => {
                const icon = prompt("Page icon (emoji)", p.icon || "");
                if (icon !== null)
                  s.updatePage(v.id, p.id, { icon: Array.from(icon.trim()).slice(0, 8).join("") || null });
              }}
            >
              {p.icon || "Add icon"}
            </Button>
            <PageTitle
              doc={asDocument(p)}
              canRename={editable}
              inputRef={title}
              onEnter={() => body.current()}
              onRename={(id, text) => {
                if (s.vault(v.id)?.role !== "viewer" && s.vault(v.id))
                  s.updatePage(v.id, id, { title: text });
              }}
            />
            {conn && (
              <CollaborativeEditor
                connection={conn}
                user={user}
                theme={theme}
                editable={editable}
                uploadFile={editable ? files.uploadFile : undefined}
                resolveFileUrl={files.resolveFileUrl}
                onAttachmentsChange={files.setFiles}
                onEditorReady={(editor) => {
                  body.current = () => editor.focus();
                }}
              />
            )}
            {files.list}
            {v.pages
              .filter((x) => !x.trashed && x.parent_id === p.id)
              .map((x) => (
                <Button
                  key={x.id}
                  variant="ghost"
                  icon="file-text"
                  onClick={() => onOpen(vaultTab(v.id, x.id))}
                >
                  {x.title || "Untitled"}
                </Button>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
