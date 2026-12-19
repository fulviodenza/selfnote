/**
 * A ghost "Copy" button over the code block under the pointer (docs/DESIGN.md
 * W7, code blocks). It lives outside ProseMirror's DOM, positioned over the
 * block's top right corner, so the editor never sees a foreign node inside a
 * block it owns. Hover or focus inside a code block shows it; it copies the
 * block's text as typed.
 */
import { useEffect, useRef, useState, type RefObject } from "react";

const CODE_BLOCK = '.bn-block-content[data-content-type="codeBlock"]';

/**
 * The async clipboard exists only on https and localhost; a self-hosted
 * instance on plain http falls back to the old selection copy.
 */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Denied or unavailable: try the fallback below.
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

export function CodeCopyButton({ hostRef }: { hostRef: RefObject<HTMLDivElement | null> }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  // Shown because the caret is in the block, not because the pointer is over it.
  const byCaret = useRef(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const pick = (el: EventTarget | null) => {
      if (el === btnRef.current) return;
      const block = el instanceof Element ? el.closest<HTMLElement>(CODE_BLOCK) : null;
      setTarget((cur) => (cur === block ? cur : block));
    };
    const onOver = (e: MouseEvent) => {
      byCaret.current = false;
      pick(e.target);
    };
    // The keyboard's way in. Focus always lands on the editor root, so the
    // caret's block is read from the selection instead.
    const onSelection = () => {
      const node = document.getSelection()?.anchorNode ?? null;
      const el = node instanceof Element ? node : (node?.parentElement ?? null);
      const block = el && host.contains(el) ? el.closest<HTMLElement>(CODE_BLOCK) : null;
      if (block) {
        byCaret.current = true;
        setTarget((cur) => (cur === block ? cur : block));
      } else if (byCaret.current) {
        byCaret.current = false;
        setTarget(null);
      }
    };
    const onLeave = (e: MouseEvent) => {
      if (e.relatedTarget !== btnRef.current && !byCaret.current) setTarget(null);
    };
    host.addEventListener("mouseover", onOver);
    document.addEventListener("selectionchange", onSelection);
    host.addEventListener("mouseleave", onLeave);
    return () => {
      host.removeEventListener("mouseover", onOver);
      document.removeEventListener("selectionchange", onSelection);
      host.removeEventListener("mouseleave", onLeave);
    };
  }, [hostRef]);

  useEffect(() => {
    setCopied(false);
    const host = hostRef.current;
    if (!target || !host) {
      setPos(null);
      return;
    }
    const place = () => {
      const h = host.getBoundingClientRect();
      const r = target.getBoundingClientRect();
      setPos({ top: r.top - h.top + 6, left: r.right - h.left - 10 });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(target);
    return () => ro.disconnect();
  }, [target, hostRef]);

  if (!target || !pos) return null;
  return (
    <button
      ref={btnRef}
      type="button"
      className="code-copy"
      contentEditable={false}
      style={{ top: pos.top, left: pos.left, transform: "translateX(-100%)" }}
      onMouseDown={(e) => e.preventDefault()}
      onMouseLeave={(e) => {
        const next = e.relatedTarget;
        if (!(next instanceof Element) || !next.closest(CODE_BLOCK)) setTarget(null);
      }}
      onClick={() => {
        const text = target.querySelector("code")?.textContent ?? "";
        void copyText(text).then((ok) => setCopied(ok));
      }}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
