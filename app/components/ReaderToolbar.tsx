"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";

type ReaderToolbarProps = {
  title: string;
  totalParagraphs: number;
  initialParagraph: number;
  backgroundColor: string;
  onPositionChange: (index: number) => void;
  // Set in the Pages mode: the bar then shows the page number instead of the paragraph position
  page?: { current: number; total: number };
  children: ReactNode;
};

// Sticky bar of the reader (both modes): home link, book title, position in the book and the settings button.
// In the Scroll mode it owns the "current paragraph" state, so scrolling never re-renders the whole book.
export default function ReaderToolbar({
  title,
  totalParagraphs,
  initialParagraph,
  backgroundColor,
  onPositionChange,
  page,
  children,
}: ReaderToolbarProps) {
  const isPages = page !== undefined;

  // True once the bar is pinned to the top of the screen. On iPhones the page keeps scrolling
  // visibly in the strip above a pinned bar (under the clock), so the bar paints that strip itself.
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  // The logo opens the account for signed-in readers (their books are there); guests reading a
  // library book go to the home page, because /account would only send them to sign in
  const [homeHref, setHomeHref] = useState("/");
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setHomeHref("/account");
    });
  }, []);
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(([entry]) =>
      setStuck(!entry.isIntersecting && entry.boundingClientRect.top < 0),
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);
  const [current, setCurrent] = useState(initialParagraph);
  const barRef = useRef<HTMLDivElement>(null);

  // While the book is being aligned to a paragraph, scroll events must not be reported
  const settlingRef = useRef(!isPages && initialParagraph > 0);
  const alignFrameRef = useRef(0);

  // Scroll so that the paragraph sits right under the bar.
  // Paragraphs that are off-screen have only an estimated height, so the real heights
  // shift the layout while the neighbours render: align again until the scroll position stops moving.
  const alignTo = useCallback((index: number) => {
    cancelAnimationFrame(alignFrameRef.current);
    const target = document.querySelector(`[data-paragraph-index="${index}"]`);
    if (!target) {
      settlingRef.current = false;
      return;
    }

    settlingRef.current = true;
    let frames = 0;
    let stableFrames = 0;
    let lastY = -1;

    const align = () => {
      target.scrollIntoView({ block: "start", behavior: "instant" });
      stableFrames = Math.abs(window.scrollY - lastY) < 1 ? stableFrames + 1 : 0;
      lastY = window.scrollY;
      if (stableFrames >= 3 || ++frames > 40) {
        settlingRef.current = false;
        setCurrent(index);
        return;
      }
      alignFrameRef.current = requestAnimationFrame(align);
    };
    align();
  }, []);

  // Open the book at the saved paragraph (runs once, when the Scroll mode appears)
  useLayoutEffect(() => {
    if (!isPages && initialParagraph > 0) alignTo(initialParagraph);
    return () => cancelAnimationFrame(alignFrameRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Go to paragraph" popover and the "Back" shortcut that appears after a jump
  const [goOpen, setGoOpen] = useState(false);
  const [goValue, setGoValue] = useState("");
  const [backTo, setBackTo] = useState<number | null>(null);
  const goRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!goOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (goRef.current && !goRef.current.contains(e.target as Node)) setGoOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setGoOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [goOpen]);

  const goNumber = parseInt(goValue, 10);
  const goValid = Number.isFinite(goNumber) && goNumber >= 1 && goNumber <= totalParagraphs;

  const handleGo = (e: FormEvent) => {
    e.preventDefault();
    if (!goValid) return;
    const index = goNumber - 1;
    setGoOpen(false);
    setGoValue("");
    if (index === current) return;
    setBackTo(current);
    alignTo(index);
    onPositionChange(index);
  };

  const handleBack = () => {
    if (backTo === null) return;
    const index = backTo;
    setBackTo(null);
    alignTo(index);
    onPositionChange(index);
  };

  // Find the paragraph at the top of the screen (just under the bar) and report it
  useEffect(() => {
    if (isPages) return;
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
  }, [onPositionChange, isPages]);

  const percent = isPages
    ? Math.round((page.current / Math.max(page.total, 1)) * 100)
    : totalParagraphs > 0
      ? Math.round(((current + 1) / totalParagraphs) * 100)
      : 0;

  return (
    <>
    <div ref={sentinelRef} aria-hidden className="h-px" />
    <div
      ref={barRef}
      className="sticky top-0 z-30 mb-4 flex items-center gap-3 border-b border-[#e0ddd6]/60 py-1.5"
      style={{ backgroundColor, fontFamily: "system-ui, sans-serif" }}
    >
      {stuck && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-full h-24"
          style={{ backgroundColor }}
        />
      )}
      <Link href={homeHref} aria-label={homeHref === "/account" ? "My account" : "Balaka home"} className="shrink-0">
        <img src="/logo-mark.png" alt="" width={28} height={28} className="h-6 w-6 opacity-80" />
      </Link>
      <p className="min-w-0 flex-1 truncate text-[13px] text-[#78716c]">{title}</p>
      {isPages ? (
        <span className="shrink-0 px-1 text-xs tabular-nums text-[#57534e]">
          Page {page.current} / {page.total}
        </span>
      ) : (
      <div ref={goRef} className="relative shrink-0">
        <button
          type="button"
          onClick={() => setGoOpen((open) => !open)}
          aria-haspopup="dialog"
          aria-expanded={goOpen}
                  aria-label="Go to paragraph"
          title="Go to paragraph"
          className="flex items-center gap-1 rounded-md border border-[#d6d3d1] px-2 py-1 text-xs tabular-nums text-[#57534e] transition-colors hover:bg-[#f0eeea]"
        >
          {current + 1} / {totalParagraphs} · {percent}%
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        {goOpen && (
          <form
            onSubmit={handleGo}
            role="dialog"
            aria-label="Go to paragraph"
            className="absolute right-0 top-full z-40 mt-2 w-60 rounded-xl border border-[#e0e0e0] bg-white p-4 shadow-[0_4px_20px_rgba(0,0,0,0.15)]"
          >
            <label htmlFor="go-to-paragraph" className="text-sm font-semibold text-[#1a1a1a]">
              Go to paragraph
            </label>
            <div className="mt-3 flex gap-2">
              <input
                id="go-to-paragraph"
                type="number"
                inputMode="numeric"
                min={1}
                max={totalParagraphs}
                value={goValue}
                onChange={(e) => setGoValue(e.target.value)}
                placeholder={`1–${totalParagraphs}`}
                autoFocus
                className="min-w-0 flex-1 rounded-md border border-[#d6d3d1] px-3 py-1.5 text-sm text-[#2c2c2c]"
              />
              <button
                type="submit"
                disabled={!goValid}
                className="rounded-md bg-[#2c2c2c] px-3 py-1.5 text-sm text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
              >
                Go
              </button>
            </div>
          </form>
        )}
      </div>
      )}
      {children}
      {backTo !== null && !goOpen && (
        <div className="absolute left-0 top-full z-20 mt-2 flex items-center overflow-hidden rounded-full border border-[#d6d3d1] bg-white text-xs shadow-[0_2px_10px_rgba(0,0,0,0.12)]">
          <button
            type="button"
            onClick={handleBack}
            className="px-3 py-1.5 font-medium text-[#2c2c2c] hover:bg-[#f5f5f4]"
          >
            ↩ Back to paragraph {backTo + 1}
          </button>
          <button
            type="button"
            onClick={() => setBackTo(null)}
            aria-label="Dismiss"
            className="border-l border-[#e7e5e4] px-2.5 py-1.5 text-[#78716c] hover:bg-[#f5f5f4]"
          >
            ×
          </button>
        </div>
      )}
      <div
        className="absolute -bottom-px left-0 h-[2px] bg-[#729466]"
        style={{ width: `${percent}%` }}
        aria-hidden
      />
    </div>
    </>
  );
}
