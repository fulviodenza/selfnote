/**
 * A ghost "Copy" button over the code block under the pointer (docs/DESIGN.md
 * W7, code blocks). It lives outside ProseMirror's DOM, positioned over the
 * block's top right corner, so the editor never sees a foreign node inside a
 * block it owns. Hover or focus inside a code block shows it; it copies the
 * block's text as typed.
 */
import { useEffect, useRef, useState, type RefObject } from "react";

const CODE_BLOCK = '.bn-block-content[data-content-type="codeBlock"]';

export function CodeCopyButton({ hostRef }: { hostRef: RefObject<HTMLDivElement | null> }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const pick = (el: EventTarget | null) => {
      if (el === btnRef.current) return;
      const block = el instanceof Element ? el.closest<HTMLElement>(CODE_BLOCK) : null;
      setTarget((cur) => (cur === block ? cur : block));
    };
    const onOver = (e: MouseEvent) => pick(e.target);
    const onFocus = (e: FocusEvent) => pick(e.target);
    const onLeave = (e: MouseEvent) => {
      if (e.relatedTarget !== btnRef.current) setTarget(null);
    };
    host.addEventListener("mouseover", onOver);
    host.addEventListener("focusin", onFocus);
    host.addEventListener("mouseleave", onLeave);
    return () => {
      host.removeEventListener("mouseover", onOver);
      host.removeEventListener("focusin", onFocus);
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
        void navigator.clipboard?.writeText(text).then(
          () => setCopied(true),
          () => undefined,
        );
      }}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
