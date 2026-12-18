"use client";

import { useCallback, useState } from "react";

// The three web fonts are loaded in app/layout.tsx (next/font) and exposed as CSS variables.
// A font file is downloaded only when its font is actually used on the page.
// "scripts" lists the writing systems a font covers; the two system fonts cover everything
// because the device falls back to its own font for any script.
export const FONT_OPTIONS = [
  {
    value: "serif",
    label: "Georgia",
    stack: "Georgia, 'Times New Roman', serif",
    scripts: ["latin", "cyrillic", "greek", "other"],
  },
  {
    value: "sans",
    label: "System sans",
    stack: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    scripts: ["latin", "cyrillic", "greek", "other"],
  },
  {
    value: "plex",
    label: "IBM Plex Sans",
    stack: "var(--font-plex-sans), system-ui, sans-serif",
    scripts: ["latin", "cyrillic", "greek"],
  },
  {
    value: "flex",
    label: "Roboto Flex",
    stack: "var(--font-roboto-flex), system-ui, sans-serif",
    scripts: ["latin", "cyrillic", "greek"],
  },
  {
    value: "robotoSerif",
    label: "Roboto Serif",
    stack: "var(--font-roboto-serif), Georgia, serif",
    scripts: ["latin", "cyrillic"],
  },
] as const;

export type FontFamilyOption = (typeof FONT_OPTIONS)[number]["value"];
export type BackgroundOption = "paper" | "calm";
export type ReadingModeOption = "pages" | "scroll";

export type ReaderSettings = {
  fontFamily: FontFamilyOption;
  fontSize: number;
  lineHeight: number;
  paragraphGap: number;
  letterSpacing: number; // em
  wordSpacing: number; // em
  columnWidth: number; // px, maximum width of the text column
  background: BackgroundOption;
  readingMode: ReadingModeOption;
};

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  fontFamily: "serif",
  fontSize: 18,
  lineHeight: 1.75,
  paragraphGap: 24,
  letterSpacing: 0,
  wordSpacing: 0,
  columnWidth: 700,
  background: "paper",
  readingMode: "pages",
};

export const FONT_SIZE_MIN = 14;
export const FONT_SIZE_MAX = 28;

export const FONT_STACKS = Object.fromEntries(
  FONT_OPTIONS.map((option) => [option.value, option.stack]),
) as Record<FontFamilyOption, string>;

export const BACKGROUND_COLORS: Record<BackgroundOption, string> = {
  paper: "#f7f5f0",
  calm: "#e8efe6",
};

export const LINE_HEIGHT_OPTIONS = [
  { label: "Tight", value: 1.5 },
  { label: "Normal", value: 1.75 },
  { label: "Wide", value: 2 },
  { label: "Extra", value: 2.25 },
];

export const PARAGRAPH_GAP_OPTIONS = [
  { label: "Tight", value: 12 },
  { label: "Normal", value: 24 },
  { label: "Wide", value: 36 },
  { label: "Extra", value: 48 },
];

export const LETTER_SPACING_OPTIONS = [
  { label: "Normal", value: 0 },
  { label: "Wide", value: 0.02 },
  { label: "Wider", value: 0.04 },
];

export const WORD_SPACING_OPTIONS = [
  { label: "Normal", value: 0 },
  { label: "Wide", value: 0.1 },
  { label: "Wider", value: 0.2 },
];

export const COLUMN_WIDTH_OPTIONS = [
  { label: "Narrow", value: 560 },
  { label: "Medium", value: 700 },
  { label: "Wide", value: 860 },
];

const STORAGE_KEY = "balaka_reader_settings";

// Book language (code from the language list) -> writing system.
// Latin is the default; the web fonts have no glyphs for the "other" scripts.
const CYRILLIC_LANGUAGES = ["ru", "uk", "bg", "sr"];
const GREEK_LANGUAGES = ["el"];
const OTHER_SCRIPT_LANGUAGES = [
  "zh", "ja", "ko", "ar", "hi", "bn", "th", "fa", "he", "ur", "ka", "hy",
];
// Arabic script joins its letters: extra space between letters would break the words apart
const ARABIC_SCRIPT_LANGUAGES = ["ar", "fa", "ur"];

type Script = "latin" | "cyrillic" | "greek" | "other";

function scriptOfLanguage(language: string): Script {
  if (CYRILLIC_LANGUAGES.includes(language)) return "cyrillic";
  if (GREEK_LANGUAGES.includes(language)) return "greek";
  if (OTHER_SCRIPT_LANGUAGES.includes(language)) return "other";
  return "latin";
}

// Fonts that can show this book's script
export function fontsForLanguage(language: string) {
  const script = scriptOfLanguage(language);
  return FONT_OPTIONS.filter((option) =>
    (option.scripts as readonly Script[]).includes(script),
  );
}

// The chosen font, or Georgia when the chosen one cannot show this book's script
export function resolveFontFamily(
  selected: FontFamilyOption,
  language: string,
): FontFamilyOption {
  return fontsForLanguage(language).some((option) => option.value === selected)
    ? selected
    : DEFAULT_READER_SETTINGS.fontFamily;
}

export function supportsLetterSpacing(language: string): boolean {
  return !ARABIC_SCRIPT_LANGUAGES.includes(language);
}

function isFontFamily(value: unknown): value is FontFamilyOption {
  return FONT_OPTIONS.some((option) => option.value === value);
}

// Returns the saved number only if it is one of the allowed option values
function pickOption(
  value: unknown,
  options: { value: number }[],
  fallback: number,
): number {
  return typeof value === "number" && options.some((o) => o.value === value) ? value : fallback;
}

// Reads saved settings and falls back to defaults for any missing or invalid value
function loadSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_READER_SETTINGS;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return DEFAULT_READER_SETTINGS;
    }
    const p = parsed as Record<string, unknown>;
    return {
      fontFamily: isFontFamily(p.fontFamily)
        ? p.fontFamily
        : DEFAULT_READER_SETTINGS.fontFamily,
      fontSize:
        typeof p.fontSize === "number" && Number.isFinite(p.fontSize)
          ? Math.min(Math.max(Math.round(p.fontSize), FONT_SIZE_MIN), FONT_SIZE_MAX)
          : DEFAULT_READER_SETTINGS.fontSize,
      lineHeight: pickOption(p.lineHeight, LINE_HEIGHT_OPTIONS, DEFAULT_READER_SETTINGS.lineHeight),
      paragraphGap: pickOption(
        p.paragraphGap,
        PARAGRAPH_GAP_OPTIONS,
        DEFAULT_READER_SETTINGS.paragraphGap,
      ),
      letterSpacing: pickOption(
        p.letterSpacing,
        LETTER_SPACING_OPTIONS,
        DEFAULT_READER_SETTINGS.letterSpacing,
      ),
      wordSpacing: pickOption(
        p.wordSpacing,
        WORD_SPACING_OPTIONS,
        DEFAULT_READER_SETTINGS.wordSpacing,
      ),
      columnWidth: pickOption(
        p.columnWidth,
        COLUMN_WIDTH_OPTIONS,
        DEFAULT_READER_SETTINGS.columnWidth,
      ),
      background:
        p.background === "paper" || p.background === "calm"
          ? p.background
          : DEFAULT_READER_SETTINGS.background,
      readingMode:
        p.readingMode === "pages" || p.readingMode === "scroll"
          ? p.readingMode
          : DEFAULT_READER_SETTINGS.readingMode,
    };
  } catch {
    // localStorage unavailable or invalid JSON
    return DEFAULT_READER_SETTINGS;
  }
}

function saveSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // localStorage unavailable or quota exceeded
  }
}

export function useReaderSettings() {
  const [settings, setSettings] = useState<ReaderSettings>(loadSettings);

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_READER_SETTINGS);
    saveSettings(DEFAULT_READER_SETTINGS);
  }, []);

  return { settings, updateSettings, resetSettings };
}
