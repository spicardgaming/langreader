"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { callProcessingApi } from "@/lib/processing";
import AccountTabs from "@/app/components/AccountTabs";

type Book = {
  id: string;
  title: string;
  author?: string | null;
  language?: string | null;
  status: "pending" | "extracting" | "processing" | "done" | "error";
  type: "original" | "retelling";
  created_at: string;
  progress: number;
  source_path?: string | null;
  has_text?: boolean | null;
  error_message?: string | null;
  parts_total?: number | null;
  parts_done?: number | null;
  parts_reused?: number | null;
  processing_started_at?: string | null;
  retelling_level?: string | null;
};

// Reading levels offered for a retelling (limits and rules live on the processing server)
const RETELLING_LEVELS = [
  { id: 'A1', label: 'Beginner' },
  { id: 'A2', label: 'Elementary' },
  { id: 'B1', label: 'Intermediate' },
  { id: 'B2', label: 'Upper-intermediate' },
] as const;
const RETELLING_LEVEL_KEY = 'balaka_retelling_level';
const DEFAULT_RETELLING_LEVEL = 'B1';

function savedRetellingLevel(): string {
  try {
    const saved = localStorage.getItem(RETELLING_LEVEL_KEY);
    return RETELLING_LEVELS.some((l) => l.id === saved) ? (saved as string) : DEFAULT_RETELLING_LEVEL;
  } catch {
    return DEFAULT_RETELLING_LEVEL;
  }
}

// Columns for the books list. Never select the book text here: it can be megabytes per book.
// has_text is a generated column in Supabase (true when original_text is not empty).
const BOOK_LIST_COLUMNS =
  "id, title, author, language, status, type, created_at, progress, source_path, has_text, error_message, parts_total, parts_done, parts_reused, processing_started_at, retelling_level";

// Status line of a book being processed: queue, start, then "Part 12 of 40 · about 3 min left".
// The estimate uses the real speed so far (parts are processed several at a time on the server);
// parts reused from an earlier attempt (after Retry) are shown in the count but not used for the speed.
function processingLabel(book: Book): string {
  if (!book.processing_started_at) return 'In queue…';
  const total = book.parts_total ?? 0;
  const done = book.parts_done ?? 0;
  const reused = book.parts_reused ?? 0;
  if (!total || done === 0) return 'Starting…';
  if (done >= total) return 'Finishing…';
  if (done <= reused) return `Part ${done} of ${total} · continuing…`;
  const elapsed = Date.now() - new Date(book.processing_started_at).getTime();
  const remainingMs = (elapsed / (done - reused)) * (total - done);
  const minutes = Math.ceil(remainingMs / 60000);
  const eta = minutes <= 1 ? 'less than a minute left' : `about ${minutes} min left`;
  return `Part ${done} of ${total} · ${eta}`;
}

// Shown when the processing server can't be reached at all
const NETWORK_ERROR_MESSAGE = "Could not reach the server. Check your connection and press Retry.";
type ContinueBook = {
  href: string;
  title: string;
  paragraph: number;
  updatedAt: string;
  coverKey: string;
};

// Latest book the user has read (own upload or a public library book) that still exists
async function fetchContinueBook(userId: string): Promise<ContinueBook | null> {
  const { data: rows } = await supabase
    .from("reading_progress")
    .select("book_id, page, paragraph_index, updated_at")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(5);
  if (!rows || rows.length === 0) return null;

  const { data: found } = await supabase
    .from("books")
    .select("id, title, user_id")
    .in("id", rows.map((row) => row.book_id));

  for (const row of rows) {
    const book = found?.find((item) => item.id === row.book_id);
    if (!book) continue;
    return {
      href: book.user_id === userId ? `/account/reader/${book.id}` : `/reader/${book.id}`,
      title: book.title,
      paragraph: (row.paragraph_index ?? ((row.page ?? 1) - 1) * 10) + 1,
      updatedAt: row.updated_at,
      coverKey: book.id,
    };
  }
  return null;
}

function ChevronIcon({ up }: { up: boolean }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {up ? (
        <path d="M18 15l-6-6-6 6" />
      ) : (
        <path d="M6 9l6 6 6-6" />
      )}
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 3v12" />
      <path d="m7 8 5-5 5 5" />
      <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}

export default function AccountPage() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [books, setBooks] = useState<Book[]>([]);
  const [booksLoading, setBooksLoading] = useState(true);
  const [continueBook, setContinueBook] = useState<ContinueBook | null>(null);
  // Upload text section
  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadLanguage, setUploadLanguage] = useState("en");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileContent, setFileContent] = useState<string>("");
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  useEffect(() => {
    async function checkSession() {
      const { data } = await supabase.auth.getSession();
      
      if (!data.session) {
        router.push("/auth");
        return;
      }

      setUserId(data.session.user.id);
      setLoading(false);

      // Load user books
      const { data: booksData, error: booksError } = await supabase
        .from("books")
        .select(BOOK_LIST_COLUMNS)
        .eq("user_id", data.session.user.id)
        .order("created_at", { ascending: false });

      if (!booksError && booksData) {
        setBooks(booksData);
      }
          // Most recently read book (own or public) for the "Continue reading" card
      setContinueBook(await fetchContinueBook(data.session.user.id));
      setBooksLoading(false);
    }

    checkSession();

    const savedLearning = localStorage.getItem('balaka_learning_language');
    if (savedLearning) setUploadLanguage(savedLearning);
  }, [router]);

 
  // Ids of books being processed; the polling effect restarts only when this set changes
  const processingKey = books
    .filter(b => b.status === 'processing' || b.status === 'extracting')
    .map(b => b.id)
    .join(',');

  // Poll only status/progress of processing books (a few bytes each), never the text.
  // Paused while the tab is hidden. Polling ends when the book leaves processing:
  // the processing server marks stuck books as error, so it can't run forever.
  useEffect(() => {
    if (!processingKey || !userId) return;
    const ids = processingKey.split(',');

    const poll = async () => {
      if (document.visibilityState !== 'visible') return;
      const { data } = await supabase
        .from('books')
        .select('id, status, progress, parts_total, parts_done, parts_reused, processing_started_at')
        .in('id', ids);
      if (!data) return;

      const changed = data.some(row => row.status !== 'processing' && row.status !== 'extracting');
      if (changed) {
        // A book finished or failed: reload the list once (still without text)
        await loadBooks();
      } else {
        setBooks(prev => prev.map(book => {
          const row = data.find(r => r.id === book.id);
          return row ? { ...book, ...row } : book;
        }));
      }
    };

    const interval = setInterval(poll, 10000);
    // Check right away when the user comes back to the tab
    const onVisible = () => {
      if (document.visibilityState === 'visible') poll();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processingKey, userId]);

  const loadBooks = async () => {

    if (!userId) return;
    
    
    const { data: booksData, error: booksError } = await supabase
      .from("books")
      .select(BOOK_LIST_COLUMNS)
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (!booksError && booksData) {
      setBooks(booksData);
    }
    setBooksLoading(false);
  };

  // Shows a failed request on the book card with the server's explanation (no browser alert)
  const markFailed = (bookId: string, message?: string) => {
    setBooks(prevBooks =>
      prevBooks.map(book =>
        book.id === bookId
          ? { ...book, status: 'error' as const, error_message: message || NETWORK_ERROR_MESSAGE }
          : book
      )
    );
  };

  // Book whose card shows the level choice instead of its buttons
  const [levelPickerFor, setLevelPickerFor] = useState<string | null>(null);
  const [pickerDefault, setPickerDefault] = useState<string>(DEFAULT_RETELLING_LEVEL);

  const openLevelPicker = (bookId: string) => {
    setPickerDefault(savedRetellingLevel());
    setLevelPickerFor(bookId);
  };

  const chooseLevel = (bookId: string, level: string) => {
    try {
      localStorage.setItem(RETELLING_LEVEL_KEY, level);
    } catch {
      // Private mode etc.: the level just isn't remembered
    }
    setLevelPickerFor(null);
    handleCreateRetelling(bookId, level);
  };

  const handleCreateRetelling = async (bookId: string, level: string) => {
    if (!userId) return;

    // "Starting…" until the server answers (then the card shows the queue or the parts)
    setBooks(prevBooks =>
      prevBooks.map(book =>
        book.id === bookId
          ? { ...book, status: 'processing' as const, processing_started_at: new Date().toISOString(), parts_total: null, parts_done: null, parts_reused: null, retelling_level: level }
          : book
      )
    );

    try {
      const response = await callProcessingApi('retell', bookId, { level });

      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        markFailed(bookId, result.error);
        return;
      }

      // Reload books after success
      await loadBooks();
    } catch (error) {
      console.error('Error creating retelling:', error);
      markFailed(bookId);
    }
  };

  const handleRetry = async (bookId: string, level?: string | null) => {
    await handleCreateRetelling(bookId, level || savedRetellingLevel());
  };

  const handleRetryExtraction = async (bookId: string) => {
    if (!userId) return;

    setBooks(prevBooks =>
      prevBooks.map(book =>
        book.id === bookId ? { ...book, status: 'extracting' as const } : book
      )
    );

    try {
      const response = await callProcessingApi('extract', bookId);
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        markFailed(bookId, result.error);
        return;
      }

      if (result.grace) {
        alert('You have reached your monthly limit of 2,000,000 characters. Anyway, we will finish this task for you for free.');
      }

      await loadBooks();
    } catch (error) {
      console.error('Error extracting text:', error);
      markFailed(bookId);
    }
  };

  const handleCoverSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCoverFile(file);
    setCoverPreview(URL.createObjectURL(file));
  };

  const handleFileSelect = (file: File) => {
    setSelectedFile(file);

    if (file.name.endsWith('.txt')) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const content = e.target?.result as string;
        setFileContent(content);
      };
      reader.readAsText(file);
    } else if (file.name.endsWith('.epub') || file.name.endsWith('.pdf')) {
      // Text isn't known yet — it gets extracted server-side after upload.
      setFileContent('binary');
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileSelect(file);
    }
  };

  const handleDropZoneClick = () => {
    fileInputRef.current?.click();
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    const file = e.dataTransfer.files?.[0];
    if (file && (file.name.endsWith('.txt') || file.name.endsWith('.epub') || file.name.endsWith('.pdf'))) {
      handleFileSelect(file);
    }
  };

  const resetUploadForm = () => {
    setUploadTitle("");
    setSelectedFile(null);
    setFileContent("");
    setCoverFile(null);
    setCoverPreview(null);
    setUploadMessage(null);
    setShowUploadForm(false);
  };

  const handleUploadText = async () => {
    // Click-protection: disable immediately, before any async work starts.
    if (isUploading) return;

    setUploadMessage(null);

    if (!userId) return;

    if (!uploadTitle.trim()) {
      setUploadMessage("Please enter a title");
      return;
    }

    if (!selectedFile) {
      setUploadMessage("Please select a file");
      return;
    }

    setIsUploading(true);

    // Every file type (.txt too) is uploaded to storage and read by the processing server,
    // which also counts the monthly character limit. The browser never writes the text itself.
    const isTxt = selectedFile.name.endsWith('.txt');

    if (selectedFile.size > 20 * 1024 * 1024) {
      setUploadMessage('Files must be under 20MB.');
      setIsUploading(false);
      return;
    }

    // Early message for a long .txt; the processing server checks the length again
    if (isTxt && fileContent.length > 2000000) {
      setUploadMessage('toolarge');
      setIsUploading(false);
      return;
    }

    // Pro check for EVERY file type before anything is uploaded (it used to run only for .txt,
    // so a Free account could upload an .epub/.pdf that then failed at text extraction)
    if (process.env.NEXT_PUBLIC_PRO_REQUIRED === 'true') {
      const { data: profileData, error: profileError } = await supabase
        .from('profiles')
        .select('plan')
        .eq('id', userId)
        .single();

      if (profileError && profileError.code === 'PGRST116') {
        await supabase.from('profiles').insert({ id: userId, plan: 'free' });
        setUploadMessage('upgrade');
        setIsUploading(false);
        return;
      }

      if (profileError) {
        setUploadMessage('Error checking subscription status.');
        setIsUploading(false);
        return;
      }

      if (profileData.plan !== 'pro') {
        setUploadMessage('upgrade');
        setIsUploading(false);
        return;
      }
    }

    // Upload cover image if selected
    let coverUrl = '';
    if (coverFile) {
      const fileExt = coverFile.name.split('.').pop();
      const fileName = `${Date.now()}.${fileExt}`;
      const { error: coverUploadError } = await supabase.storage
        .from('covers')
        .upload(fileName, coverFile, { contentType: coverFile.type });
      if (!coverUploadError) {
        const { data: urlData } = supabase.storage.from('covers').getPublicUrl(fileName);
        coverUrl = urlData.publicUrl;
      }
    }

    const { data: bookData, error } = await supabase
      .from('books')
      .insert({
        user_id: userId,
        title: uploadTitle.trim(),
        original_text: '',
        text_hash: '',
        type: 'original',
        status: 'extracting',
        language: uploadLanguage,
        cover_url: coverUrl,
      })
      .select()
      .single();

    if (error || !bookData) {
      console.error('Error saving book:', error);
      setUploadMessage('Error uploading file.');
      setIsUploading(false);
      return;
    }

    const fileExtension = isTxt ? 'txt' : selectedFile.name.endsWith('.pdf') ? 'pdf' : 'epub';
    const contentType =
      fileExtension === 'txt' ? 'text/plain' : fileExtension === 'pdf' ? 'application/pdf' : 'application/epub+zip';
    const sourcePath = `${userId}/${bookData.id}.${fileExtension}`;

    const { error: uploadError } = await supabase.storage
      .from('book-sources')
      .upload(sourcePath, selectedFile, { contentType });

    if (uploadError) {
      console.error('Error uploading source file:', uploadError);
      await supabase.from('books').update({ status: 'error' }).eq('id', bookData.id);
      setUploadMessage('Error uploading file.');
      setIsUploading(false);
      return;
    }

    const { error: pathUpdateError } = await supabase
      .from('books')
      .update({ source_path: sourcePath })
      .eq('id', bookData.id);

    if (pathUpdateError) {
      console.error('Error saving source path:', pathUpdateError);
      setUploadMessage('Error uploading file.');
      setIsUploading(false);
      return;
    }

    // Fire-and-forget: don't wait for extraction to finish. The account page
    // already polls every 10s and shows "Extracting text..." for this status,
    // so there's no need to block the form on it — matches the same pattern
    // used for /api/retell and /api/format.
    callProcessingApi('extract', bookData.id);

    resetUploadForm();
    setIsUploading(false);
    await loadBooks();
  };

const handleReadOriginal = async (bookId: string) => {
    if (!userId) return;

    // "Read original" never waits in a queue: show "Starting…" until the server answers
    setBooks(prevBooks =>
      prevBooks.map(book =>
        book.id === bookId
          ? { ...book, status: 'processing' as const, processing_started_at: new Date().toISOString(), parts_total: null, parts_done: null, parts_reused: null }
          : book
      )
    );

    try {
      const response = await callProcessingApi('format', bookId);

      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        markFailed(bookId, result.error);
        return;
      }

      await loadBooks();
    } catch (error) {
      console.error('Error formatting book:', error);
      markFailed(bookId);
    }
  };


  const handleDeleteBook = async (bookId: string, bookTitle: string) => {
    if (!userId) return;

    const confirmed = confirm(`Are you sure you want to delete "${bookTitle}"?`);
    if (!confirmed) return;

    try {
      const { error } = await supabase
        .from('books')
        .delete()
        .eq('id', bookId)
        .eq('user_id', userId);

      if (error) {
        throw error;
      }

      // Reload books after deletion
      await loadBooks();
    } catch (error) {
      console.error('Error deleting book:', error);
      alert('Error deleting book');
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}.${month}.${year}`;
  };

  if (loading) {

    return (
            <div className="flex min-h-[60vh] items-center justify-center py-12">
        <p className="text-[#57534e]">Loading...</p>
      </div>
    );
  }

  // Cover text: file-name style titles ("El_anacronopete_-_de") read as words
  const coverTitle = (title: string) => title.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();

  // Same dark tones as the library covers on the home page (light text is readable on all of them)
  const COVER_TONES = ['#957c3e', '#914f3f', '#59747b', '#304b3e', '#5b4b7a', '#3d6b63'];
  const coverTone = (key: string) => {
    let hash = 0;
    for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return COVER_TONES[hash % COVER_TONES.length];
  };

  return (

    <>
          <AccountTabs />

          <section className="mb-8">
            <button
              onClick={() => setShowUploadForm((prev) => !prev)}
              className="inline-flex items-center gap-2 rounded-full bg-[#173f35] px-5 py-3 text-sm font-medium text-white transition-opacity hover:opacity-90"
            >
              <UploadIcon />
              Upload text
              <span className="ml-1">
                <ChevronIcon up={showUploadForm} />
              </span>
            </button>
            {showUploadForm && (
              <div className="mt-3 space-y-4 rounded-lg border border-[#e7e5e4] bg-white px-6 py-6">
                <div>
                  <label htmlFor="uploadTitle" className="mb-1 block text-sm font-medium text-[#1a1a1a]">
                    Title
                  </label>
                  <input
                    id="uploadTitle"
                    type="text"
                    placeholder="Book title"
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    className="w-full rounded-lg border border-[#e7e5e4] bg-white px-4 py-2 text-sm text-[#1a1a1a]"
                  />
                </div>

                <div>
                  <label htmlFor="uploadLanguage" className="mb-1 block text-sm font-medium text-[#1a1a1a]">
                    Language
                  </label>
                  <select
                    id="uploadLanguage"
                    value={uploadLanguage}
                    onChange={(e) => setUploadLanguage(e.target.value)}
                    className="w-full rounded-lg border border-[#e7e5e4] bg-white px-4 py-2 text-sm text-[#1a1a1a]"
                  >
                    <option value="en">English</option>
                    <option value="es">Spanish</option>
                    <option value="fr">French</option>
                    <option value="de">German</option>
                    <option value="it">Italian</option>
                    <option value="pt">Portuguese</option>
                    <option value="ru">Russian</option>
                    <option value="uk">Ukrainian</option>
                    <option value="ca">Catalan</option>
                    <option value="zh">Chinese</option>
                    <option value="ja">Japanese</option>
                    <option value="ko">Korean</option>
                    <option value="ar">Arabic</option>
                    <option value="hi">Hindi</option>
                    <option value="tr">Turkish</option>
                    <option value="pl">Polish</option>
                    <option value="nl">Dutch</option>
                    <option value="vi">Vietnamese</option>
                    <option value="th">Thai</option>
                    <option value="id">Indonesian</option>
                    <option value="bn">Bengali</option>
                    <option value="fa">Persian</option>
                    <option value="he">Hebrew</option>
                    <option value="ur">Urdu</option>
                    <option value="ro">Romanian</option>
                    <option value="hu">Hungarian</option>
                    <option value="cs">Czech</option>
                    <option value="sk">Slovak</option>
                    <option value="bg">Bulgarian</option>
                    <option value="el">Greek</option>
                    <option value="sv">Swedish</option>
                    <option value="no">Norwegian</option>
                    <option value="da">Danish</option>
                    <option value="fi">Finnish</option>
                    <option value="sr">Serbian</option>
                    <option value="hr">Croatian</option>
                    <option value="ms">Malay</option>
                    <option value="sw">Swahili</option>
                    <option value="az">Azerbaijani</option>
                    <option value="ka">Georgian</option>
                    <option value="hy">Armenian</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-[#1a1a1a]">
                    Cover image (optional)
                  </label>
                  <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleCoverSelect}
                    className="hidden"
                  />
                  <div
                    onClick={() => coverInputRef.current?.click()}
                    className="flex cursor-pointer items-center gap-4 rounded-lg border border-[#e7e5e4] bg-white p-4 hover:bg-[#f9f9f9] transition-colors"
                  >
                    {coverPreview ? (
                      <img src={coverPreview} alt="Cover preview" className="h-24 w-16 rounded object-cover" />
                    ) : (
                      <div className="flex h-24 w-16 items-center justify-center rounded bg-[#f5f5f5]">
                        <span className="text-xs text-[#a8a29e]">2:3</span>
                      </div>
                    )}
                    <div>
                      <p className="text-sm text-[#57534e]">
                        {coverFile ? coverFile.name : 'Click to select image'}
                      </p>
                      <p className="mt-1 text-xs text-[#a8a29e]">JPG, PNG or WebP. Recommended: 400×600px</p>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-[#1a1a1a]">
                    File
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".txt,.epub,.pdf"
                    onChange={handleFileInputChange}
                    className="hidden"
                  />
                  <div
                    onClick={handleDropZoneClick}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    className={`flex min-h-[120px] cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed ${
                      isDragging ? 'border-[#2c2c2c] bg-[#f5f5f4]' : 'border-[#d6d3d1] bg-white'
                    } px-6 py-6 text-center transition-colors`}
                    role="button"
                    tabIndex={0}
                  >
                    {selectedFile ? (
                      <>
                        <p className="text-sm font-medium leading-relaxed text-[#1a1a1a]">
                          {selectedFile.name}
                        </p>
                        <p className="mt-2 text-xs text-[#a8a29e]">Ready to upload</p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm leading-relaxed text-[#57534e]">
                          Drop a file here or click to select
                        </p>
                        <p className="mt-2 text-xs text-[#a8a29e]">Supported formats: .txt, .epub, .pdf</p>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleUploadText}
                  disabled={isUploading || !uploadTitle.trim() || !selectedFile}
                  className="rounded-full bg-[#173f35] px-6 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  {isUploading ? 'Uploading...' : 'Upload'}
                </button>

                {uploadMessage && (
                  <div>
                    {uploadMessage === 'upgrade' && (
                      <p className="text-sm text-[#78716c]">
                        Upload is available on the Pro plan.{' '}
                        <a href="/pricing" className="text-[#1a1a1a] underline underline-offset-2">
                          Upgrade →
                        </a>
                      </p>
                    )}
                    {uploadMessage === 'limit' && (
                      <p className="text-sm text-[#dc2626]">
                        You have reached your monthly limit of 2,000,000 characters.
                      </p>
                    )}
                    {uploadMessage === 'toolarge' && (
                      <p className="text-sm text-[#dc2626]">
                        This file is too large (max 2,000,000 characters per upload). Please split it into smaller parts.
                      </p>
                    )}
                    {uploadMessage !== 'upgrade' && uploadMessage !== 'limit' && uploadMessage !== 'toolarge' && (
                      <p className="text-sm text-[#dc2626]">{uploadMessage}</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

                    {continueBook && !booksLoading && (
            <section className="mb-8">
              <a
                href={continueBook.href}
                className="flex items-center gap-4 rounded-lg border border-[#e7e5e4] bg-white p-4 transition-colors hover:bg-[#f9f9f9]"
              >
                <div
                  className="flex h-24 w-16 shrink-0 items-center rounded p-1.5 text-left shadow-sm"
                  style={{ background: coverTone(continueBook.coverKey) }}
                >
                  <span className="line-clamp-5 w-full font-serif text-[10px] leading-tight text-[#faf6e9] [overflow-wrap:anywhere]">
                    {coverTitle(continueBook.title)}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#78716c]">
                    Continue reading
                  </p>
                  <p className="mt-1 line-clamp-2 text-base font-medium text-[#1a1a1a]">
                    {continueBook.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[#a8a29e]">
                    Paragraph {continueBook.paragraph} · {formatDate(continueBook.updatedAt)}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-[#173f35] px-5 py-2 text-sm font-medium text-white">
                  Continue
                </span>
              </a>
            </section>
          )}

          <section className="mb-8">
            <h2 className="mb-4 text-lg font-medium text-[#1a1a1a]">
              My books
            </h2>
            {booksLoading ? (
              <div className="rounded-lg border border-[#e7e5e4] bg-white p-8 text-center">
                <p className="text-sm text-[#78716c]">Loading...</p>
              </div>
            ) : books.length === 0 ? (
              <div className="rounded-lg border border-[#e7e5e4] bg-white p-8 text-center">
                <p className="text-sm text-[#78716c]">Nothing here yet</p>
              </div>
            ) : (
              <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {books.map((book) => (
                  <div key={book.id} className="flex flex-col h-full">
                    {/* Cover in the style of the home page library: author at the top, title in the middle,
                        type badge at the bottom. @container: text sizes follow the card width (2 to 5 columns). */}
                    <div
                      lang={book.language || undefined}
                      style={{ background: coverTone(book.id) }}
                      className={`@container relative aspect-[2/3] w-full overflow-hidden rounded-lg text-left text-[#faf6e9] shadow-[0_10px_20px_rgba(34,39,35,0.13)] before:pointer-events-none before:absolute before:inset-0 before:bg-[linear-gradient(120deg,rgba(255,255,255,0.13),transparent_50%)] ${book.status === 'done' ? 'cursor-pointer' : ''}`}
                      onClick={() => book.status === 'done' && router.push(`/account/reader/${book.id}`)}
                    >
                      {/* Inner layer: cqw units here measure the card above (a container can't size itself) */}
                      <div className="absolute inset-0 flex flex-col justify-between p-[9cqw]">
                      <span className="relative line-clamp-2 min-h-[1em] text-[length:max(8px,5.5cqw)] uppercase tracking-[0.13em] opacity-85">
                        {book.author || ''}
                      </span>
                      <span className="relative line-clamp-5 w-full font-serif text-[length:max(14px,12cqw)] leading-[1.15] hyphens-auto [overflow-wrap:anywhere]">
                        {coverTitle(book.title)}
                      </span>
                      {/* Book type badge, large enough to tell a retelling from the original at a glance */}
                      <span
                        className={`relative self-start rounded px-2 py-0.5 text-[length:max(11px,7.5cqw)] font-medium ${
                          book.type === 'retelling' ? 'bg-[#faf6e9] text-[#173f35]' : 'border border-[#faf6e9]/70 text-[#faf6e9]'
                        }`}
                      >
                        {book.type === 'retelling' ? `Retelling${book.retelling_level ? ` · ${book.retelling_level}` : ''}` : 'Original'}
                      </span>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-col flex-1">
  <p className="text-sm font-medium leading-snug text-[#1a1a1a] line-clamp-2">{book.title}</p>
  <p className="mt-0.5 text-xs text-[#a8a29e]">{formatDate(book.created_at)}</p>
  <div className="mt-auto pt-2 flex flex-col gap-1">
                      {levelPickerFor === book.id ? (
                        <div className="flex flex-col gap-1">
                          <span className="text-xs font-medium text-[#1a1a1a]">Your reading level</span>
                          <div className="grid grid-cols-2 gap-1">
                            {RETELLING_LEVELS.map((level) => (
                              <button
                                key={level.id}
                                onClick={() => chooseLevel(book.id, level.id)}
                                title={level.label}
                                className={`rounded px-2 py-1.5 text-left transition-opacity hover:opacity-80 ${
                                  level.id === pickerDefault
                                    ? 'bg-[#173f35] text-white'
                                    : 'border border-[#2c2c2c] text-[#2c2c2c]'
                                }`}
                              >
                                <span className="block text-xs font-semibold">{level.id}</span>
                                <span className="block text-[10px] leading-tight opacity-80 truncate">{level.label}</span>
                              </button>
                            ))}
                          </div>
                          <button
                            onClick={() => setLevelPickerFor(null)}
                            className="text-[10px] text-[#78716c] hover:underline text-left"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                      <>
                      {book.status === 'pending' && (
                        <div className="flex flex-col gap-1">
                          <button
                            onClick={() => handleReadOriginal(book.id)}
                            className="rounded bg-[#2c2c2c] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 w-full"
                          >
                            Read original
                          </button>
                          <button
                            onClick={() => openLevelPicker(book.id)}
                            className="rounded border border-[#2c2c2c] px-3 py-1.5 text-xs font-medium text-[#2c2c2c] transition-opacity hover:opacity-70 w-full"
                          >
                            Create retelling
                          </button>
                        </div>
                      )}

                      {book.status === 'extracting' && (
                        <>
                          <span className="text-xs text-[#78716c]">Extracting text...</span>
                          <span className="text-[10px] text-[#a8a29e] leading-snug">This only takes a moment.</span>
                        </>
                      )}

                      {book.status === 'processing' && (
                        <>
                          <span className="text-xs text-[#78716c]">{processingLabel(book)}</span>
                          <span className="text-[10px] text-[#a8a29e] leading-snug">You can close this page: processing continues.</span>
                        </>
                      )}
                      {book.status === 'done' && (
                        <a href={`/account/reader/${book.id}`} className="rounded-full bg-[#173f35] px-3 py-1.5 text-xs font-medium !text-white transition-opacity hover:opacity-90 w-full text-center">
                          Read
                        </a>
                      )}
                       {book.status === 'error' && (
                        <div className="flex flex-col gap-1">
                          <span className="text-xs font-medium text-[#dc2626]">Error</span>
                          {book.error_message && (
                            <span className="text-[10px] text-[#78716c] leading-snug">{book.error_message}</span>
                          )}
                          {book.source_path && !book.has_text ? (
                            <button onClick={() => handleRetryExtraction(book.id)} className="rounded bg-[#dc2626] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 w-full">Retry extraction</button>
                          ) : book.type === 'original' ? (
                            <>
                              <button onClick={() => handleReadOriginal(book.id)} className="rounded bg-[#2c2c2c] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 w-full">Read original</button>
                              <button onClick={() => openLevelPicker(book.id)} className="rounded border border-[#2c2c2c] px-3 py-1.5 text-xs font-medium text-[#2c2c2c] transition-opacity hover:opacity-70 w-full">Create retelling</button>
                            </>
                          ) : (
                            <button onClick={() => handleRetry(book.id, book.retelling_level)} className="rounded bg-[#dc2626] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 w-full">Retry</button>
                          )}
                        </div>
                      )}
                      </>
                      )}
                      <button onClick={() => handleDeleteBook(book.id, book.title)} className="cursor-pointer text-[10px] text-[#dc2626] hover:text-[#b91c1c] hover:underline transition-colors text-left mt-1">Delete</button>
                    </div>
                    </div>
                  </div>
                ))}
              </div>

            )}
          </section>
    </>
  );
}
