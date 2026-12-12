"use client";

import { useEffect, useLayoutEffect, useState, useRef, type ReactNode } from "react";
import Link from "next/link";

type ReaderToolbarProps = {
  title: string;
  totalParagraphs: number;
  initialParagraph: number;
  backgroundColor: string;
  onPositionChange: (index: number) => void;
  children: ReactNode;
};

// Sticky bar of the Scroll mode: home link, book title, position in the book and the settings button.
// It owns the "current paragraph" state, so scrolling never re-renders the whole book.
export default function ReaderToolbar({
  title,
  totalParagraphs,
  initialParagraph,
  backgroundColor,
  onPositionChange,
  children,
}: ReaderToolbarProps) {
  const [current, setCurrent] = useState(initialParagraph);
  const barRef = useRef<HTMLDivElement>(null);

  // While the book is being aligned to the saved paragraph, scroll events must not be reported
  const settlingRef = useRef(initialParagraph > 0);

  // Open the book at the saved paragraph (runs once, when the Scroll mode appears).
  // Paragraphs that are off-screen have only an estimated height, so the real heights
  // shift the layout while the neighbours render: align again until the scroll position stops moving.
  useLayoutEffect(() => {
    if (initialParagraph <= 0) return;
    const target = document.querySelector(`[data-paragraph-index="${initialParagraph}"]`);
    if (!target) {
      settlingRef.current = false;
      return;
    }

    let frame = 0;
    let frames = 0;
    let stableFrames = 0;
    let lastY = -1;

    const align = () => {
      target.scrollIntoView({ block: "start", behavior: "instant" });
      stableFrames = Math.abs(window.scrollY - lastY) < 1 ? stableFrames + 1 : 0;
      lastY = window.scrollY;
      if (stableFrames >= 3 || ++frames > 40) {
        settlingRef.current = false;
        setCurrent(initialParagraph);
        return;
      }
      frame = requestAnimationFrame(align);
    };
    align();

    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Find the paragraph at the top of the screen (just under the bar) and report it
  useEffect(() => {
    let frame = 0;

    const update = (report: boolean) => {
      frame = 0;
      const barBottom = barRef.current?.getBoundingClientRect().bottom ?? 0;
      // The point may fall into the gap between paragraphs, so probe a few points downwards
      for (let offset = 8; offset <= 104; offset += 12) {
        // elementsFromPoint also sees the elements under overlays (e.g. the open settings panel)
        const el = document
          .elementsFromPoint(window.innerWidth / 2, barBottom + offset)
          .find((node) => node.hasAttribute("data-paragraph-index"));
        if (el) {
          const index = Number(el.getAttribute("data-paragraph-index"));
          setCurrent(index);
          if (report) onPositionChange(index);
          return;
        }
      }
    };

    const onScroll = () => {
      if (settlingRef.current) return;
      if (!frame) frame = requestAnimationFrame(() => update(true));
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    update(false);
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [onPositionChange]);

  const percent =
    totalParagraphs > 0 ? Math.round(((current + 1) / totalParagraphs) * 100) : 0;

  return (
    <div
      ref={barRef}
      className="sticky top-0 z-30 mb-4 flex items-center gap-3 border-b border-[#e0ddd6] py-2"
      style={{ backgroundColor, fontFamily: "system-ui, sans-serif" }}
    >
      <Link href="/" aria-label="Balaka home" className="shrink-0">
        <img src="/logo-mark.png" alt="" width={28} height={28} className="h-7 w-7" />
      </Link>
      <p className="min-w-0 flex-1 truncate text-sm font-medium text-[#1a1a1a]">{title}</p>
      <span className="shrink-0 text-xs tabular-nums text-[#78716c]">
        {current + 1} / {totalParagraphs} · {percent}%
      </span>
      {children}
      <div
        className="absolute -bottom-px left-0 h-[2px] bg-[#729466]"
        style={{ width: `${percent}%` }}
        aria-hidden
      />
    </div>
  );
}
