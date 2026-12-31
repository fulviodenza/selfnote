import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { strToU8, zipSync } from "fflate";
import { createRenderer, type ExtractedAttachment } from "@selfnote/editor";
import { vaultError, type VaultDocConnection, type VaultStore, type VaultView } from "@selfnote/core";
import { Button, Dialog, toast } from "../ui";

export function encode(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

const prefix = "https://vault.invalid/";
const pattern = /https:\/\/vault\.invalid\/([\da-f-]{36})\/([\da-f-]{36})\/([\w.-]+)/g;
const safeName = (s: string) =>
  s
    .replace(/[^\p{L}\p{N}_.-]+/gu, "_")
    .slice(-100)
    .replace(/^\.+/, "") || "file";

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function useVaultFiles(s: VaultStore, vault: string, page: string) {
  const urls = useRef(new Map<string, string>());
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    const cache = urls.current;
    return () => {
      active.current = false;
      for (const url of cache.values()) URL.revokeObjectURL(url);
      cache.clear();
    };
  }, []);
  const uploadFile = async (file: File) => {
    try {
      if (file.size > 15 * 1024 * 1024 || !file.size) throw Error("Choose a non-empty file up to 15 MB.");
      const id = await s.putObject(vault, page, "file", new Uint8Array(await file.arrayBuffer()));
      // The reference and original name are inside the encrypted Yjs block.
      const mime = /^(image\/(png|jpeg|gif|webp|avif)|audio\/(mpeg|ogg|wav)|video\/(mp4|webm))$/.test(
        file.type,
      )
        ? file.type.replace("/", ".")
        : "application.octet-stream";
      return prefix + page + "/" + id + "/" + mime;
    } catch (e) {
      toast(vaultError(e));
      throw e;
    }
  };
  const resolveFileUrl = async (url: string) => {
    const cached = urls.current.get(url);
    if (cached) return cached;
    const match = Array.from(url.matchAll(pattern))[0];
    if (!match || match[0] !== url) return "about:blank";
    try {
      const bytes = await s.getObject(vault, match[1], "file", match[2]);
      if (!active.current) return "about:blank";
      const other = urls.current.get(url);
      if (other) return other;
      const type = /^(image\.(png|jpeg|gif|webp|avif)|audio\.(mpeg|ogg|wav)|video\.(mp4|webm))$/.test(
        match[3],
      )
        ? match[3].replace(".", "/")
        : "application/octet-stream";
      const object = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
      urls.current.set(url, object);
      return object;
    } catch (e) {
      if (active.current) toast(vaultError(e));
      return "about:blank";
    }
  };
  const [files, setFiles] = useState<ExtractedAttachment[]>([]);
  const list = files
    .filter((f) => f.url.startsWith(prefix))
    .map((f, i) => (
      <Button
        key={i}
        variant="ghost"
        icon="download"
        onClick={async () => {
          const url = await resolveFileUrl(f.url);
          if (!url.startsWith("blob:")) return;
          const link = document.createElement("a");
          link.download = safeName(f.name);
          link.href = url;
          link.click();
        }}
      >
        {f.name}
      </Button>
    ));
  return { uploadFile, resolveFileUrl, setFiles, list };
}

export async function exportVault(s: VaultStore, v: VaultView) {
  if (
    !confirm(
      "Download an unencrypted ZIP of synced pages and attachments? Anyone with the ZIP can read them.",
    )
  )
    return;
  const renderer = createRenderer();
  const states = await s.exportStates(v.id);
  const files: Record<string, Uint8Array> = Object.create(null);
  const all = new Map(v.pages.filter((p) => !p.trashed).map((p) => [p.id, p]));
  for (const p of all.values()) {
    const path: string[] = [];
    const seen = new Set<string>();
    for (
      let node: typeof p | undefined = p;
      node && !seen.has(node.id);
      node = node.parent_id ? all.get(node.parent_id) : undefined
    ) {
      seen.add(node.id);
      path.unshift(safeName(node.title || "Untitled") + "-" + node.id.slice(0, 8));
    }
    const bytes = states.get(p.id) ?? new Uint8Array();
    let text = bytes.length ? await renderer.fromUpdatesBase64([encode(bytes)]) : "";
    for (const [url, doc, id, mime] of text.matchAll(pattern)) {
      const name = "assets/" + id + "." + mime.split(".").pop();
      files[name] ??= await s.getObject(v.id, doc, "file", id);
      text = text.replaceAll(url, "../".repeat(path.length - 1) + name);
    }
    files[path.join("/") + ".md"] = strToU8("# " + (p.title || "Untitled") + "\n\n" + text);
  }
  if (s.vault(v.id))
    download(
      new Blob([new Uint8Array(zipSync(files, { level: 1 }))], { type: "application/zip" }),
      safeName(v.name) + ".zip",
    );
}

export function History({
  s,
  vault,
  page,
  conn,
  editable,
}: {
  s: VaultStore;
  vault: string;
  page: string;
  conn: VaultDocConnection;
  editable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<{ id: string; created_at: string }[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!editable) return;
    let dirty = false;
    const track = (_: Uint8Array, origin: unknown) => {
      if (origin !== conn) dirty = true;
    };
    conn.doc.on("update", track);
    function save() {
      if (!dirty || !s.vault(vault)) return;
      dirty = false;
      void s.putObject(vault, page, "history", Y.encodeStateAsUpdate(conn.doc)).catch(() => {
        dirty = true;
      });
    }
    const timer = setInterval(save, 300000);
    return () => {
      clearInterval(timer);
      conn.doc.off("update", track);
      save();
    };
  }, [conn, editable, page, s, vault]);
  async function run(action?: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action?.();
      setItems(await s.history(vault, page));
    } catch (e) {
      toast(vaultError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        icon="clock"
        onClick={() => {
          setOpen(true);
          void run();
        }}
      >
        History
      </Button>
      {open && (
        <Dialog title="Encrypted history" onClose={() => setOpen(false)}>
          <div className="vault-home" style={{ padding: 20, overflow: "auto" }}>
            <p>
              Body checkpoints are kept for 30 days. Restoring one saves a copy of the current content first.
            </p>
            {editable && (
              <Button
                disabled={busy}
                onClick={() =>
                  run(() => s.putObject(vault, page, "history", Y.encodeStateAsUpdate(conn.doc)))
                }
              >
                Save checkpoint
              </Button>
            )}
            {!busy && !items.length && <p>No checkpoints yet.</p>}
            {items.map((item) => (
              <div key={item.id} className="vault-line">
                <span>{new Date(item.created_at).toLocaleString()}</span>
                {editable && (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      if (confirm("Replace the current body for everyone?"))
                        void run(async () => {
                          await s.restoreCheckpoint(vault, page, item.id, conn);
                          setOpen(false);
                        });
                    }}
                  >
                    Restore
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Dialog>
      )}
    </>
  );
}
