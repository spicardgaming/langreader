"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

// Page switcher of the reader (Pages mode): big arrow buttons at both edges and the current page
// in the middle. The middle button opens a "Go to page" popover. Shared by the reader and the vocabulary.

type PageTurnerProps = {
  current: number;
  total: number;
  onChange: (page: number) => void;
  ariaLabel: string;
  className?: string;
};

const ARROW_BUTTON =
  "flex h-14 w-20 shrink-0 items-center justify-center rounded-xl border border-[#d3a487] bg-[#e3b9a1] text-[#173f35] transition-colors enabled:hover:bg-[#dcae94] enabled:active:bg-[#d3a487] disabled:cursor-not-allowed disabled:opacity-40";

function Arrow({ direction }: { direction: "left" | "right" }) {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={direction === "left" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"} />
    </svg>
  );
}

export default function PageTurner({
  current,
  total,
  onChange,
  ariaLabel,
  className = "mt-8",
}: PageTurnerProps) {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);

  // Close the popover on an outside tap or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const number = parseInt(value, 10);
  const valid = Number.isFinite(number) && number >= 1 && number <= total;

  const handleGo = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setOpen(false);
    setValue("");
    if (number !== current) onChange(number);
  };

  return (
    <nav aria-label={ariaLabel} className={`flex items-center justify-between gap-3 ${className}`}>
      <button
        type="button"
        className={ARROW_BUTTON}
        disabled={current === 1}
        onClick={() => onChange(current - 1)}
        aria-label="Previous page"
      >
        <Arrow direction="left" />
      </button>

      <div ref={wrapRef} className="relative min-w-0 flex-1 text-center">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label="Go to page"
          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-[15px] tabular-nums text-[#2c2c2c] hover:bg-black/5"
          style={{ fontFamily: "system-ui, sans-serif" }}
        >
          {current} / {total}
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
            <path d="M6 15l6-6 6 6" />
          </svg>
        </button>
        {open && (
          <form
            onSubmit={handleGo}
            role="dialog"
            aria-label="Go to page"
            className="absolute bottom-full left-1/2 z-40 mb-2 w-60 -translate-x-1/2 rounded-xl border border-[#e0e0e0] bg-white p-4 text-left shadow-[0_4px_20px_rgba(0,0,0,0.15)]"
            style={{ fontFamily: "system-ui, sans-serif" }}
          >
            <label htmlFor={inputId} className="text-sm font-semibold text-[#1a1a1a]">
              Go to page
            </label>
            <div className="mt-3 flex gap-2">
              <input
                id={inputId}
                type="number"
                inputMode="numeric"
                min={1}
                max={total}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={`1–${total}`}
                autoFocus
                className="min-w-0 flex-1 rounded-md border border-[#d6d3d1] px-3 py-1.5 text-sm text-[#2c2c2c]"
              />
              <button
                type="submit"
                disabled={!valid}
                className="rounded-md bg-[#2c2c2c] px-3 py-1.5 text-sm text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
              >
                Go
              </button>
            </div>
          </form>
        )}
      </div>

      <button
        type="button"
        className={ARROW_BUTTON}
        disabled={current === total}
        onClick={() => onChange(current + 1)}
        aria-label="Next page"
      >
        <Arrow direction="right" />
      </button>
    </nav>
  );
}
