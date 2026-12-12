"use client";

import { useCallback, useState } from "react";

export type FontFamilyOption = "serif" | "sans";
export type BackgroundOption = "paper" | "calm";
export type ReadingModeOption = "pages" | "scroll";

export type ReaderSettings = {
  fontFamily: FontFamilyOption;
  fontSize: number;
  lineHeight: number;
  paragraphGap: number;
  background: BackgroundOption;
  readingMode: ReadingModeOption;
};

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  fontFamily: "serif",
  fontSize: 18,
  lineHeight: 1.75,
  paragraphGap: 24,
  background: "paper",
  readingMode: "pages",
};

export const FONT_SIZE_MIN = 14;
export const FONT_SIZE_MAX = 28;

export const FONT_STACKS: Record<FontFamilyOption, string> = {
  serif: "Georgia, 'Times New Roman', serif",
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
};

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

const STORAGE_KEY = "balaka_reader_settings";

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
      fontFamily:
        p.fontFamily === "serif" || p.fontFamily === "sans"
          ? p.fontFamily
          : DEFAULT_READER_SETTINGS.fontFamily,
      fontSize:
        typeof p.fontSize === "number" && Number.isFinite(p.fontSize)
          ? Math.min(Math.max(Math.round(p.fontSize), FONT_SIZE_MIN), FONT_SIZE_MAX)
          : DEFAULT_READER_SETTINGS.fontSize,
      lineHeight:
        typeof p.lineHeight === "number" &&
        LINE_HEIGHT_OPTIONS.some((o) => o.value === p.lineHeight)
          ? p.lineHeight
          : DEFAULT_READER_SETTINGS.lineHeight,
      paragraphGap:
        typeof p.paragraphGap === "number" &&
        PARAGRAPH_GAP_OPTIONS.some((o) => o.value === p.paragraphGap)
          ? p.paragraphGap
          : DEFAULT_READER_SETTINGS.paragraphGap,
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
