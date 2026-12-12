"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import Pagination from "@/app/components/Pagination";
import Reader from "@/app/components/Reader";
import { useReaderSettings } from "@/app/components/useReaderSettings";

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

export default function BookReaderView({
  bookId,
  title,
  language,
  text,
  userId,
}: BookReaderViewProps) {
  const [currentPage, setCurrentPage] = useState(1);
  const [progressReady, setProgressReady] = useState(false);
  const { settings, updateSettings, resetSettings } = useReaderSettings();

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
  const isScroll = settings.readingMode === "scroll";
  // Scroll mode shows the whole book in one list; Pages mode shows one page
  const startIndex = isScroll ? 0 : (activePage - 1) * PARAGRAPHS_PER_PAGE;
  const currentParagraphs = isScroll
    ? allParagraphs
    : allParagraphs.slice(startIndex, startIndex + PARAGRAPHS_PER_PAGE);

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    localStorage.setItem(`reading_progress_${bookId}`, String(page));
    window.scrollTo({ top: 0, behavior: "smooth" });

    if (userId) {
      supabase
        .from("reading_progress")
        .upsert(
          {
            user_id: userId,
            book_id: bookId,
            page,
            paragraph_index: (page - 1) * PARAGRAPHS_PER_PAGE,
            updated_at: new Date().toISOString(),
          },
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
        totalParagraphs={allParagraphs.length}
        settings={settings}
        onSettingsChange={updateSettings}
        onSettingsReset={resetSettings}
      />
      {totalPages > 1 && !isScroll && (
        <div className="mt-6 flex flex-col items-center gap-3">
          <p className="text-sm text-[#78716c]">
            Page {activePage} of {totalPages}
          </p>
          <Pagination
            current={activePage}
            total={totalPages}
            onChange={handlePageChange}
            ariaLabel="Book pages"
          />
        </div>
      )}
    </>
  );
}
