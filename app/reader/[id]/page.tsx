"use client";

import { use, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import BookReaderView from "@/app/components/BookReaderView";

type Book = {
  id: string;
  title: string;
  original_text: string;
  retelling_text: string | null;
  language: string;
};

export default function ReaderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [book, setBook] = useState<Book | null>(null);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    async function loadBook() {
      const { data: { session } } = await supabase.auth.getSession();
      setUserId(session?.user?.id ?? null);

      const { data, error } = await supabase
        .from('books')
        .select('id, title, original_text, retelling_text, language')
        .eq('id', id)
        .eq('is_public', true)
        .eq('status', 'done')
        .single();

      if (!error && data) {
        setBook(data);
      }
      setLoading(false);
    }
    loadBook();
  }, [id]);

  if (loading) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center px-4 py-12">
        <p className="text-lg text-[#57534e]">Loading...</p>
      </div>
    );
  }

  if (!book) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center px-4 py-12">
        <p className="text-lg text-[#57534e]">Book not found</p>
      </div>
    );
  }

  return (
    <BookReaderView
      bookId={book.id}
      title={book.title}
      language={book.language}
      text={book.retelling_text || book.original_text}
      userId={userId}
    />
  );
}
