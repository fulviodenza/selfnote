import { useEffect, useReducer, useState } from "react";
import { VaultPanel, vaultLabel } from "@selfnote/core";
import { req } from "./api";
import { Button, Dialog, Input } from "./ui";
import "./vault.css";

export function VaultDialog({ onClose }: { onClose: () => void }) {
  const [, render] = useReducer((n: number) => n + 1, 0);
  const [p] = useState(() => new VaultPanel(req, render));
  const { current, contents, members, dirty } = p.session;
  useEffect(() => {
    void p.reload();
    const stop = p.watch();
    const warn = (e: BeforeUnloadEvent) => {
      if (p.session.dirty) { e.preventDefault(); e.returnValue = true; }
    };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); stop(); };
  }, [p]);
  const mayLock = () => !p.busy && (!dirty || window.confirm("Discard unsaved vault edits?"));
  const field = (key: "name" | "password" | "confirmation" | "email", label: string) => (
    <Input aria-label={label} placeholder={label} autoComplete="off" spellCheck={false}
      type={key === "password" || key === "confirmation" ? "password" : "text"}
      value={p[key]} onChange={(e) => { p[key] = e.target.value; render(); }} />
  );
  return (
    <Dialog title="Vaults" width={720} onClose={() => { if (mayLock()) onClose(); }}>
      <fieldset disabled={p.busy} className="vault">
        {p.error && <p role="alert">{p.error}</p>}
        {p.busy && <p role="status">Working…</p>}
        {!contents || !current ? (
          <>
            <div className="vault-row">
              <Button pressed={!p.selected} onClick={() => p.select()}>New vault</Button>
              {p.vaults.map((v) => (
                <Button key={v.id} pressed={v.id === p.selected?.id} onClick={() => p.select(v)}>
                  {vaultLabel(v)}
                </Button>
              ))}
              <Button variant="ghost" onClick={p.reload}>Refresh</Button>
            </div>
            <p>Vault names, titles and text are encrypted on this device. Keep your separate password safe. Selfnote cannot recover it.</p>
            {!p.selected && field("name", "Vault name")}
            {field("password", "Vault password · 12+ characters")}
            {!p.selected && field("confirmation", "Confirm password")}
            <Button variant="primary" onClick={p.unlock}>{p.selected ? "Unlock" : "Create encrypted vault"}</Button>
          </>
        ) : (
          <>
            <div className="vault-row">
              <strong>{contents.name}</strong>
              <span>{vaultLabel(current)} · {dirty ? "Unsaved" : "Saved · v" + current.revision}</span>
              <Button onClick={() => { if (mayLock()) void p.reload(); }}>Lock</Button>
              <Button variant="primary" disabled={!dirty || !!p.remove} onClick={p.save}>Save & sync</Button>
            </div>
            <div className="vault-row">
              {contents.notes.map((n, i) => (
                <Button key={i} pressed={i === p.index} onClick={() => { p.index = i; render(); }}>
                  {n.title.slice(0, 30) || "Untitled"}
                </Button>
              ))}
              <Button icon="plus" onClick={() => p.addNote()}>New note</Button>
            </div>
            {p.note && <>
              <Input aria-label="Note title" placeholder="Untitled" spellCheck={false} autoComplete="off"
                value={p.note.title} onChange={(e) => p.edit("title", e.target.value)} />
              <textarea aria-label="Note text" placeholder="Write a private note…" spellCheck={false}
                value={p.note.body} onChange={(e) => p.edit("body", e.target.value)} />
              <Button variant="danger" onClick={() => { if (window.confirm("Delete note on next save?")) p.deleteNote(); }}>Delete note</Button>
            </>}
            {current.owned && <details>
              <summary>Manage access ({members.length})</summary>
              <p>Invite an existing account to read and edit every note. Send the vault password separately over a secure channel.</p>
              {members.map((m) => <div className="vault-row" key={m}>
                {m}<Button variant="danger" onClick={() => { p.remove = m; p.password = p.confirmation = ""; render(); }}>Remove</Button>
              </div>)}
              {p.remove ? <>
                <p>Remove {p.remove} and save with a new password. Give it only to remaining members. Earlier copies cannot be recalled.</p>
                {field("password", "New vault password")}
                {field("confirmation", "Confirm new password")}
                <Button onClick={() => { p.password = p.confirmation = p.remove = ""; render(); }}>Cancel</Button>
                <Button variant="danger" onClick={p.save}>Remove & rotate password</Button>
              </> : <>
                {field("email", "Account email")}
                <Button disabled={!p.email.trim()} onClick={p.invite}>Grant access</Button>
              </>}
            </details>}
          </>
        )}
      </fieldset>
    </Dialog>
  );
}
