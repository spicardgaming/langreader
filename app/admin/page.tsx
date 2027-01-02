"use client";

import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { callProcessingApi } from "@/lib/processing";

// Same file types as the user upload on /account; the processing server reads the text
const ACCEPTED_EXTENSIONS = [".txt", ".epub", ".pdf"];
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const CONTENT_TYPES: Record<string, string> = {
  txt: "text/plain",
  epub: "application/epub+zip",
  pdf: "application/pdf",
};
const RETELLING_LEVELS = ["A1", "A2", "B1", "B2"] as const;

function fileExtension(name: string): string {
  return name.toLowerCase().split(".").pop() || "";
}

function isAcceptedFile(file: File): boolean {
  return ACCEPTED_EXTENSIONS.includes("." + fileExtension(file.name));
}

// Reads { error } from a processing server reply, if there is one
async function serverError(response: Response): Promise<string> {
  const body = await response.json().catch(() => ({}));
  return typeof body.error === "string" ? body.error : `server answered ${response.status}`;
}

export default function AdminPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(true);
  const [hasAccess, setHasAccess] = useState(false);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [tagline, setTagline] = useState("");
  const [language, setLanguage] = useState("en");
  const [type, setType] = useState<"original" | "retelling">("original");
  const [level, setLevel] = useState<string>("B1");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  useEffect(() => {
    async function checkAccess() {
      const { data } = await supabase.auth.getSession();

      
      if (!data.session) {
        router.push("/auth");
        return;
      }

      // Admins are rows in public.admins; is_admin() answers only "am I an admin", so no admin
      // e-mail has to be shipped to every visitor's browser
      const { data: isAdmin, error: adminError } = await supabase.rpc("is_admin");

      if (adminError || isAdmin !== true) {
        setHasAccess(false);
        setLoading(false);
        return;
      }

      setHasAccess(true);
      setLoading(false);
    }

    checkAccess();
  }, [router]);

  const handleCoverSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCoverFile(file);
    setCoverPreview(URL.createObjectURL(file));
  };

  const handleFileSelect = (file: File) => {
    setUploadMessage(null);
    if (!isAcceptedFile(file)) {
      setSelectedFile(null);
      setUploadMessage("Supported formats: .txt, .epub, .pdf");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setSelectedFile(null);
      setUploadMessage("This file is larger than 20 MB.");
      return;
    }
    setSelectedFile(file);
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
    if (file) {
      handleFileSelect(file);
    }
  };

  const resetForm = () => {
    setCoverFile(null);
    setCoverPreview(null);
    setTitle('');
    setAuthor('');
    setTagline('');
    setLanguage('en');
    setType('original');
    setSelectedFile(null);
  };

  // 1) book row, 2) file to storage, 3) the server reads the text, 4) "Read original" or retelling.
  // Steps 3–4 run on the processing server, the same way as a user's upload on /account.
  const handleUpload = async () => {
    setUploadMessage(null);

    if (!title.trim()) {
      setUploadMessage("Please enter a book title");
      return;
    }

    if (!selectedFile) {
      setUploadMessage("Please select a .txt, .epub or .pdf file");
      return;
    }

    setIsUploading(true);

    try {
      const { data: { session } } = await supabase.auth.getSession();

      if (!session) {
        router.push('/auth');
        return;
      }

      // Upload cover image if selected
      let coverUrl = '';
      if (coverFile) {
        const coverExt = coverFile.name.split('.').pop();
        const coverName = `${Date.now()}.${coverExt}`;
        const { error: coverError } = await supabase.storage
          .from('covers')
          .upload(coverName, coverFile, { contentType: coverFile.type });
        if (!coverError) {
          const { data: urlData } = supabase.storage.from('covers').getPublicUrl(coverName);
          coverUrl = urlData.publicUrl;
        }
      }

      const { data: bookData, error: insertError } = await supabase
        .from('books')
        .insert({
          user_id: session.user.id,
          title: title.trim(),
          author: author.trim() || null,
          tagline: tagline.trim() || null,
          original_text: '',
          retelling_text: '',
          text_hash: '',
          type: 'original',
          status: 'extracting',
          language: language,
          cover_url: coverUrl,
        })
        .select('id')
        .single();

      if (insertError || !bookData) {
        console.error('Error saving book:', insertError);
        setUploadMessage('Error uploading book');
        return;
      }

      const ext = fileExtension(selectedFile.name);
      const sourcePath = `${session.user.id}/${bookData.id}.${ext}`;
      const { error: fileError } = await supabase.storage
        .from('book-sources')
        .upload(sourcePath, selectedFile, { contentType: CONTENT_TYPES[ext] });

      if (fileError) {
        console.error('Error uploading source file:', fileError);
        await supabase.from('books').update({ status: 'error' }).eq('id', bookData.id);
        setUploadMessage('Error uploading the file');
        return;
      }

      await supabase.from('books').update({ source_path: sourcePath }).eq('id', bookData.id);

      setUploadMessage('Reading the text…');
      const extractResponse = await callProcessingApi('extract', bookData.id);
      if (!extractResponse.ok) {
        setUploadMessage(`Could not read the text: ${await serverError(extractResponse)}`);
        return;
      }

      if (type === 'original') {
        const formatResponse = await callProcessingApi('format', bookData.id);
        if (!formatResponse.ok) {
          setUploadMessage(`Book uploaded but formatting failed: ${await serverError(formatResponse)}`);
          return;
        }
        setUploadMessage('Book uploaded and formatted successfully');
      } else {
        const retellResponse = await callProcessingApi('retell', bookData.id, { level });
        if (!retellResponse.ok) {
          setUploadMessage(`Book uploaded but retelling failed to start: ${await serverError(retellResponse)}`);
          return;
        }
        setUploadMessage(`Book uploaded successfully; the ${level} retelling is being generated`);
      }

      resetForm();
    } catch (error) {
      console.error('Upload error:', error);
      setUploadMessage('Error uploading book');
    } finally {
      setIsUploading(false);
    }
  };

  if (loading) {
    return (
            <div className="flex min-h-[60vh] items-center justify-center py-12">
        <p className="text-[#57534e]">Loading...</p>
      </div>
    );
  }

  if (!hasAccess) {
    return (
      <div className="max-w-[700px] mx-auto py-12 px-4">
        <h1 className="text-2xl font-semibold text-[#1a1a1a]">Access denied</h1>
      </div>
    );
  }

  return (
    <div className="max-w-[700px] mx-auto py-12 px-4">
      <h1 className="mb-6 text-2xl font-semibold text-[#1a1a1a]">
        Admin — Upload book
      </h1>

      <div className="space-y-4">
        {/* Title input */}
        <div>
          <label htmlFor="title" className="block text-sm font-medium text-[#1a1a1a] mb-1">
            Book title
          </label>
          <input
            id="title"
            type="text"
            placeholder="Book title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border border-[#e7e5e4] bg-white px-4 py-2 text-sm text-[#1a1a1a]"
          />
        </div>

        {/* Author input (optional) */}
        <div>
          <label htmlFor="author" className="block text-sm font-medium text-[#1a1a1a] mb-1">
            Author <span className="font-normal text-[#a8a29e]">(optional)</span>
          </label>
          <input
            id="author"
            type="text"
            placeholder="e.g. Lewis Carroll"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            className="w-full rounded-lg border border-[#e7e5e4] bg-white px-4 py-2 text-sm text-[#1a1a1a]"
          />
        </div>

        {/* Tagline input (optional) */}
        <div>
          <label htmlFor="tagline" className="block text-sm font-medium text-[#1a1a1a] mb-1">
            Tagline <span className="font-normal text-[#a8a29e]">(optional)</span>
          </label>
          <input
            id="tagline"
            type="text"
            placeholder="e.g. A classic tale"
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            className="w-full rounded-lg border border-[#e7e5e4] bg-white px-4 py-2 text-sm text-[#1a1a1a]"
          />
          <p className="mt-1 text-xs text-[#a8a29e]">Shown on the book cover. If left blank, the cover shows Original/Retelling instead.</p>
        </div>

        {/* Language select */}
        <div>
          <label htmlFor="language" className="block text-sm font-medium text-[#1a1a1a] mb-1">
            Language
          </label>
          <select
            id="language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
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

        {/* Type select */}
        <div>
          <label htmlFor="type" className="block text-sm font-medium text-[#1a1a1a] mb-1">
            Type
          </label>
          <select
            id="type"
            value={type}
            onChange={(e) => setType(e.target.value as "original" | "retelling")}
            className="w-full rounded-lg border border-[#e7e5e4] bg-white px-4 py-2 text-sm text-[#1a1a1a]"
          >
            <option value="original">Original (read original)</option>
            <option value="retelling">Retelling (simplified retelling)</option>
          </select>
        </div>

        {/* Retelling level (only for retellings) */}
        {type === 'retelling' && (
          <div>
            <label htmlFor="level" className="block text-sm font-medium text-[#1a1a1a] mb-1">
              Retelling level
            </label>
            <select
              id="level"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              className="w-full rounded-lg border border-[#e7e5e4] bg-white px-4 py-2 text-sm text-[#1a1a1a]"
            >
              {RETELLING_LEVELS.map((id) => (
                <option key={id} value={id}>{id}</option>
              ))}
            </select>
          </div>
        )}

        {/* Cover image */}
        <div>
          <label className="block text-sm font-medium text-[#1a1a1a] mb-1">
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

        {/* File upload zone */}
        <div>
          <label className="block text-sm font-medium text-[#1a1a1a] mb-1">
            Upload file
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
            className={`flex min-h-[140px] cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed ${
              isDragging ? 'border-[#2c2c2c] bg-[#f5f5f4]' : 'border-[#d6d3d1] bg-white'
            } px-6 py-8 text-center transition-colors`}
            role="button"
            tabIndex={0}
          >
            {selectedFile ? (
              <>
                <p className="text-sm leading-relaxed text-[#1a1a1a] sm:text-base font-medium">
                  {selectedFile.name}
                </p>
                <p className="mt-2 text-xs text-[#a8a29e]">
                  Ready to upload
                </p>
              </>
            ) : (
              <>
                <p className="text-sm leading-relaxed text-[#57534e] sm:text-base">
                  Drop a .txt, .epub or .pdf file here or click to select
                </p>
                <p className="mt-2 text-xs text-[#a8a29e]">
                  Supported formats: .txt, .epub, .pdf (up to 20 MB)
                </p>
              </>
            )}
          </div>
        </div>

        {/* Upload button */}
        <button
          type="button"
          onClick={handleUpload}
          disabled={isUploading || !title.trim() || !selectedFile}
          className="rounded bg-[#2c2c2c] px-6 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          {isUploading ? 'Uploading...' : 'Upload'}
        </button>

        {/* Success/Error message */}
        {uploadMessage && (
          <p className={`text-sm mt-4 ${
            uploadMessage.includes('successfully') || uploadMessage.startsWith('Reading') ? 'text-[#047857]' : 'text-[#dc2626]'
          }`}>
            {uploadMessage}
          </p>
        )}
      </div>
    </div>
  );
}
