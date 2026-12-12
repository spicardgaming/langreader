"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import BookReaderView from "@/app/components/BookReaderView";

type Book = {
  id: string;
  title: string;
  status: "pending" | "extracting" | "processing" | "done" | "error";
  retelling_text: string | null;
  original_text: string | null;
  user_id: string;
  language: string;
};

export default function UserBookReaderPage() {
  const params = useParams();
  const bookId = params?.id as string;
  const router = useRouter();

  const [book, setBook] = useState<Book | null>(null);
  const [loading, setLoading] = useState(true);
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

  return (
    <BookReaderView
      bookId={book.id}
      title={book.title}
      language={book.language}
      text={textToRead}
      userId={userId}
    />
  );
}
