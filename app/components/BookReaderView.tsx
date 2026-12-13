"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import Pagination from "@/app/components/Pagination";
import Reader from "@/app/components/Reader";
import {
  useReaderSettings,
  type ReaderSettings,
} from "@/app/components/useReaderSettings";

const PARAGRAPHS_PER_PAGE = 10;
// In Scroll mode the position is sent to the server only after the reader stops moving
const SERVER_SYNC_DELAY_MS = 2000;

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

function pageOfParagraph(index: number): number {
  return Math.floor(index / PARAGRAPHS_PER_PAGE) + 1;
}

function readNumber(key: string): number | null {
  try {
    const value = parseInt(localStorage.getItem(key) ?? "", 10);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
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
  const lastParagraph = Math.max(allParagraphs.length - 1, 0);

  // The reading position is a paragraph index. Pages mode shows the page that contains it,
  // Scroll mode opens the book at it. It lives in a ref so scrolling never re-renders the book.
  const positionRef = useRef(0);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const saveLocal = useCallback(
    (index: number) => {
      try {
        localStorage.setItem(`reading_paragraph_${bookId}`, String(index));
        // Kept for compatibility: the page number the position falls on
        localStorage.setItem(`reading_progress_${bookId}`, String(pageOfParagraph(index)));
      } catch {
        // localStorage unavailable or quota exceeded
      }
    },
    [bookId],
  );

  const syncServer = useCallback(
    (index: number) => {
      if (!userId) return;
      supabase
        .from("reading_progress")
        .upsert(
          {
            user_id: userId,
            book_id: bookId,
            page: pageOfParagraph(index),
            paragraph_index: index,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,book_id" },
        )
        .then(({ error }: { error: unknown }) => {
          if (error) console.error("Failed to sync reading progress:", error);
        });
    },
    [bookId, userId],
  );

  // Load the saved position: localStorage first, then Supabase for signed-in users
  useEffect(() => {
    let cancelled = false;

    async function loadProgress() {
      // Older saves only know the page number; a page starts at its first paragraph
      const savedPage = readNumber(`reading_progress_${bookId}`);
      let index =
        readNumber(`reading_paragraph_${bookId}`) ??
        (savedPage !== null ? (savedPage - 1) * PARAGRAPHS_PER_PAGE : 0);

      if (userId) {
        const { data } = await supabase
          .from("reading_progress")
          .select("page, paragraph_index")
          .eq("user_id", userId)
          .eq("book_id", bookId)
          .maybeSingle();

        if (data) {
          index =
            data.paragraph_index !== null
              ? data.paragraph_index
              : (data.page - 1) * PARAGRAPHS_PER_PAGE;
          saveLocal(index);
        }
      }

      if (!cancelled) {
        // Keep the position inside the book (the text may have changed)
        positionRef.current = Math.min(Math.max(index, 0), lastParagraph);
        setCurrentPage(pageOfParagraph(positionRef.current));
        setProgressReady(true);
      }
    }

    loadProgress();
    return () => {
      cancelled = true;
    };
  }, [bookId, userId, lastParagraph, saveLocal]);

  // Scroll mode reports the paragraph at the top of the screen
  const handlePositionChange = useCallback(
    (index: number) => {
      positionRef.current = index;
      saveLocal(index);
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        syncTimerRef.current = null;
        syncServer(index);
      }, SERVER_SYNC_DELAY_MS);
    },
    [saveLocal, syncServer],
  );

  // Send a pending position to the server when the tab is hidden or the reader closes
  useEffect(() => {
    const flush = () => {
      if (!syncTimerRef.current) return;
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
      syncServer(positionRef.current);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flush();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [syncServer]);

  if (!progressReady) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center px-4 py-12">
        <p className="text-lg text-[#57534e]">Loading...</p>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(allParagraphs.length / PARAGRAPHS_PER_PAGE));
  // Keep the page inside the valid range
  const activePage = Math.min(Math.max(currentPage, 1), totalPages);
  const isScroll = settings.readingMode === "scroll";
  // Scroll mode shows the whole book in one list; Pages mode shows one page
  const startIndex = isScroll ? 0 : (activePage - 1) * PARAGRAPHS_PER_PAGE;
  const currentParagraphs = isScroll
    ? allParagraphs
    : allParagraphs.slice(startIndex, startIndex + PARAGRAPHS_PER_PAGE);

  const handlePageChange = (page: number) => {
    const index = (page - 1) * PARAGRAPHS_PER_PAGE;
    setCurrentPage(page);
    positionRef.current = index;
    saveLocal(index);
    syncServer(index);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Leaving Scroll mode: Pages mode continues on the page of the current paragraph
  const handleSettingsChange = (patch: Partial<ReaderSettings>) => {
    if (patch.readingMode === "pages" && isScroll) {
      setCurrentPage(pageOfParagraph(positionRef.current));
    }
    updateSettings(patch);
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
        initialParagraph={positionRef.current}
        onPositionChange={handlePositionChange}
        pageInfo={isScroll ? undefined : { current: activePage, total: totalPages }}
        settings={settings}
        onSettingsChange={handleSettingsChange}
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
