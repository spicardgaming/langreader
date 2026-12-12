"use client";

// Shared page switcher (reader and vocabulary). Same look as the vocabulary buttons.

type PaginationProps = {
  current: number;
  total: number;
  onChange: (page: number) => void;
  ariaLabel: string;
  className?: string;
};

function getPageNumbers(current: number, total: number): (number | string)[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const pages: (number | string)[] = [1];
  const rangeStart = Math.max(2, current - 2);
  const rangeEnd = Math.min(total - 1, current + 2);

  if (rangeStart > 2) pages.push("...");
  for (let i = rangeStart; i <= rangeEnd; i++) pages.push(i);
  if (rangeEnd < total - 1) pages.push("...");
  pages.push(total);

  return pages;
}

const BUTTON_BASE =
  "inline-flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-[10px] border px-4 text-[13px] disabled:cursor-not-allowed disabled:opacity-40";
const BUTTON_GHOST = `${BUTTON_BASE} border-transparent bg-transparent text-[#68736e] enabled:hover:bg-[#f2f0e6] enabled:hover:text-[#20312b]`;
const BUTTON_PAGE = `${BUTTON_BASE} border-[#c9c6bc] bg-[#fffdf8] text-[#20312b] enabled:hover:bg-[#f2f0e6]`;
const BUTTON_CURRENT = `${BUTTON_BASE} border-transparent bg-[#173f35] text-white`;

export default function Pagination({
  current,
  total,
  onChange,
  ariaLabel,
  className = "",
}: PaginationProps) {
  return (
    <nav
      aria-label={ariaLabel}
      className={`flex flex-wrap items-center justify-center gap-1 ${className}`}
    >
      <button
        className={BUTTON_GHOST}
        disabled={current === 1}
        onClick={() => onChange(current - 1)}
      >
        Previous
      </button>
      {getPageNumbers(current, total).map((page, index) =>
        typeof page === "string" ? (
          <span key={`ellipsis-${index}`} className="px-1 text-[13px] text-[#a39c86]">
            …
          </span>
        ) : (
          <button
            key={page}
            className={page === current ? BUTTON_CURRENT : BUTTON_PAGE}
            aria-current={page === current ? "page" : undefined}
            onClick={() => onChange(page)}
          >
            {page}
          </button>
        ),
      )}
      <button
        className={BUTTON_GHOST}
        disabled={current === total}
        onClick={() => onChange(current + 1)}
      >
        Next
      </button>
    </nav>
  );
}
