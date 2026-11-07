"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Reader from "@/app/components/Reader";

type Book = {
  id: string;
  title: string;
  status: "pending" | "extracting" | "processing" | "done" | "error";
  retelling_text: string | null;
  original_text: string | null;
  user_id: string;
  language: string;
};

const PARAGRAPHS_PER_PAGE = 10;

export default function UserBookReaderPage() {
  const params = useParams();
  const bookId = params?.id as string;
  const router = useRouter();

  const [book, setBook] = useState<Book | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    async function loadBook() {
      const { data: { session } } = await supabase.auth.getSession();
      
      if (!session) {
        router.push("/auth");
        return;
      }

      setUserId(session.user.id);

      const { data: bookData, error } = await supabase
        .from("books")
        .select("*")
        .eq("id", bookId)
        .eq("user_id", session.user.id)
        .single();

      if (error || !bookData) {
        setBook(null);
        setLoading(false);
        return;
      }

      setBook(bookData as Book);

      const saved = localStorage.getItem(`reading_progress_${bookId}`);
      if (saved) {
        setCurrentPage(parseInt(saved, 10));
      }

      const { data: progressData } = await supabase
        .from('reading_progress')
        .select('page')
        .eq('user_id', session.user.id)
        .eq('book_id', bookId)
        .single();

      if (progressData) {
        setCurrentPage(progressData.page);
        localStorage.setItem(`reading_progress_${bookId}`, String(progressData.page));
      }

      setLoading(false);
    }

    loadBook();
  }, [bookId, router]);


  if (loading) {
    return (
      <div
        className="flex min-h-[70vh] items-center justify-center bg-[#f7f5f0] px-4 py-12 text-[#2c2c2c]"
        style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
      >
        <p className="text-lg text-[#57534e]">Loading...</p>
      </div>
    );
  }

  if (!book) {
    return (
      <div
        className="flex min-h-[70vh] items-center justify-center bg-[#f7f5f0] px-4 py-12 text-[#2c2c2c]"
        style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
      >
        <p className="text-lg text-[#57534e]">Book not found</p>
      </div>
    );
  }

  if (book.status === "pending" || book.status === "processing" || book.status === "extracting") {
    return (
      <div
        className="flex min-h-[70vh] items-center justify-center bg-[#f7f5f0] px-4 py-12 text-[#2c2c2c]"
        style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
      >
        <p className="text-lg text-[#57534e]">
          {book.status === "extracting" ? "Extracting text..." : "Book is being processed..."}
        </p>
      </div>
    );
  }

 const textToRead = book.retelling_text || book.original_text;
 if (!textToRead) {
    return (
      <div
        className="flex min-h-[70vh] items-center justify-center bg-[#f7f5f0] px-4 py-12 text-[#2c2c2c]"
        style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
      >
        <p className="text-lg text-[#57534e]">Book content not available</p>
      </div>
    );
  }

  const allParagraphs = textToRead
    .split(/\r?\n\r?\n|\r\r/)
    .map(p => p.replace(/\r?\n/g, ' ').trim())
    .filter(p => p.length > 0);
  
  const totalPages = Math.ceil(allParagraphs.length / PARAGRAPHS_PER_PAGE);
  const startIndex = (currentPage - 1) * PARAGRAPHS_PER_PAGE;
  const endIndex = currentPage * PARAGRAPHS_PER_PAGE;
  const currentParagraphs = allParagraphs.slice(startIndex, endIndex);

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    localStorage.setItem(`reading_progress_${bookId}`, String(page));
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (userId) {
      supabase
        .from('reading_progress')
        .upsert(
          { user_id: userId, book_id: bookId, page, updated_at: new Date().toISOString() },
          { onConflict: 'user_id,book_id' }
        )
        .then(({ error }) => {
          if (error) console.error('Failed to sync reading progress:', error);
        });
    }
  };


  const getPageNumbers = (current: number, total: number): (number | string)[] => {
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
      pages.push('...');
    }
    
    // Add pages around current
    for (let i = rangeStart; i <= rangeEnd; i++) {
      pages.push(i);
    }
    
    // Add ellipsis before last page if needed
    if (rangeEnd < total - 1) {
      pages.push('...');
    }
    
    // Always show last page
    pages.push(total);
    
    return pages;
  };

  return (
    <>
      
<Reader title={book.title} paragraphs={currentParagraphs} bookLanguage={book.language} bookId={book.id} />      
      {totalPages > 1 && (
        <div className="mx-auto w-full max-w-[700px] mt-10 flex flex-col items-center gap-4 pb-12">
          <p className="text-sm text-[#78716c]">
            Page {currentPage} of {totalPages}
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => handlePageChange(currentPage - 1)}
              disabled={currentPage === 1}
              className="rounded bg-white px-4 py-2 text-sm font-medium text-[#2c2c2c] shadow-sm transition-opacity hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            {getPageNumbers(currentPage, totalPages).map((page, index) => 
              typeof page === 'string' ? (
                <span key={`ellipsis-${index}`} className="px-2 text-sm text-[#a8a29e]">
                  ...
                </span>
              ) : (
                <button
                  key={page}
                  onClick={() => handlePageChange(page)}
                  className={`rounded px-3 py-2 text-sm font-medium shadow-sm transition-colors ${
                    page === currentPage
                      ? 'bg-[#2c2c2c] text-white'
                      : 'bg-white text-[#2c2c2c] hover:bg-[#f5f5f4]'
                  }`}
                >
                  {page}
                </button>
              )
            )}
            <button
              onClick={() => handlePageChange(currentPage + 1)}
              disabled={currentPage === totalPages}
              className="rounded bg-white px-4 py-2 text-sm font-medium text-[#2c2c2c] shadow-sm transition-opacity hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </>
  );
}
