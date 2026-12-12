"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import Reader from "@/app/components/Reader";

const PARAGRAPHS_PER_PAGE = 10;

type BookReaderViewProps = {
  bookId: string;
  title: string;
  language: string;
  text: string;
  userId: string | null;
};

function splitIntoParagraphs(text: string): string[] {
  return text
    .split(/\r?\n\r?\n|\r\r/)
    .map((p) => p.replace(/\r?\n/g, " ").trim())
    .filter((p) => p.length > 0);
}

function getPageNumbers(current: number, total: number): (number | string)[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const pages: (number | string)[] = [];

  // Always show first page
  pages.push(1);

  // Calculate range around current page
  const rangeStart = Math.max(2, current - 2);
  const rangeEnd = Math.min(total - 1, current + 2);

  // Add ellipsis after first page if needed
  if (rangeStart > 2) {
    pages.push("...");
  }

  // Add pages around current
  for (let i = rangeStart; i <= rangeEnd; i++) {
    pages.push(i);
  }

  // Add ellipsis before last page if needed
  if (rangeEnd < total - 1) {
    pages.push("...");
  }

  // Always show last page
  pages.push(total);

  return pages;
}

export default function BookReaderView({
  bookId,
  title,
  language,
  text,
  userId,
}: BookReaderViewProps) {
  const [currentPage, setCurrentPage] = useState(1);
  const [progressReady, setProgressReady] = useState(false);

  const allParagraphs = useMemo(() => splitIntoParagraphs(text), [text]);

  // Load the saved reading position: localStorage first, then Supabase for signed-in users
  useEffect(() => {
    let cancelled = false;

    async function loadProgress() {
      const saved = parseInt(
        localStorage.getItem(`reading_progress_${bookId}`) ?? "",
        10,
      );
      let page = Number.isFinite(saved) ? saved : 1;

      if (userId) {
        const { data } = await supabase
          .from("reading_progress")
          .select("page, paragraph_index")
          .eq("user_id", userId)
          .eq("book_id", bookId)
          .maybeSingle();

                if (data) {
          // Prefer the paragraph position; older rows only have the page number
          page =
            data.paragraph_index !== null
              ? Math.floor(data.paragraph_index / PARAGRAPHS_PER_PAGE) + 1
              : data.page;
          localStorage.setItem(`reading_progress_${bookId}`, String(page));
        }
      }

      if (!cancelled) {
        setCurrentPage(page);
        setProgressReady(true);
      }
    }

    loadProgress();
    return () => {
      cancelled = true;
    };
  }, [bookId, userId]);

  if (!progressReady) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center px-4 py-12">
        <p className="text-lg text-[#57534e]">Loading...</p>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(allParagraphs.length / PARAGRAPHS_PER_PAGE));
  // Keep the saved page inside the valid range (the book text may have changed)
  const activePage = Math.min(Math.max(currentPage, 1), totalPages);
  const startIndex = (activePage - 1) * PARAGRAPHS_PER_PAGE;
  const currentParagraphs = allParagraphs.slice(
    startIndex,
    startIndex + PARAGRAPHS_PER_PAGE,
  );

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    localStorage.setItem(`reading_progress_${bookId}`, String(page));
    window.scrollTo({ top: 0, behavior: "smooth" });

    if (userId) {
      supabase
        .from("reading_progress")
        .upsert(
         { user_id: userId, book_id: bookId, page, paragraph_index: (page - 1) * PARAGRAPHS_PER_PAGE, updated_at: new Date().toISOString() },
          { onConflict: "user_id,book_id" },
        )
        .then(({ error }) => {
          if (error) console.error("Failed to sync reading progress:", error);
        });
    }
  };

  return (
    <>
      <Reader
        title={title}
        paragraphs={currentParagraphs}
        bookLanguage={language}
        bookId={bookId}
        startIndex={startIndex}
      />
      {totalPages > 1 && (
          <div className="mx-auto mt-10 flex w-full max-w-[700px] flex-col items-center gap-4 px-4 pb-12">
          <p className="text-sm text-[#78716c]">
            Page {activePage} of {totalPages}
          </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              onClick={() => handlePageChange(activePage - 1)}
              disabled={activePage === 1}
              className="rounded bg-white px-4 py-2 text-sm font-medium text-[#2c2c2c] shadow-sm transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Previous
            </button>
            {getPageNumbers(activePage, totalPages).map((page, index) =>
              typeof page === "string" ? (
                <span key={`ellipsis-${index}`} className="px-2 text-sm text-[#a8a29e]">
                  ...
                </span>
              ) : (
                <button
                  key={page}
                  onClick={() => handlePageChange(page)}
                  className={`rounded px-3 py-2 text-sm font-medium shadow-sm transition-colors ${
                    page === activePage
                      ? "bg-[#2c2c2c] text-white"
                      : "bg-white text-[#2c2c2c] hover:bg-[#f5f5f4]"
                  }`}
                >
                  {page}
                </button>
              ),
            )}
            <button
              onClick={() => handlePageChange(activePage + 1)}
              disabled={activePage === totalPages}
              className="rounded bg-white px-4 py-2 text-sm font-medium text-[#2c2c2c] shadow-sm transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </>
  );
}
