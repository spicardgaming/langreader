"use client";

import { useEffect, type CSSProperties, type ReactNode } from "react";
import {
  BACKGROUND_COLORS,
  COLUMN_WIDTH_OPTIONS,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  LETTER_SPACING_OPTIONS,
  LINE_HEIGHT_OPTIONS,
  PARAGRAPH_GAP_OPTIONS,
  WORD_SPACING_OPTIONS,
  fontsForLanguage,
  resolveFontFamily,
  supportsLetterSpacing,
  type FontFamilyOption,
  type ReaderSettings,
} from "@/app/components/useReaderSettings";

type ReaderSettingsPanelProps = {
  open: boolean;
  onClose: () => void;
  settings: ReaderSettings;
  onChange: (patch: Partial<ReaderSettings>) => void;
  onReset: () => void;
  // Language code of the book: decides which fonts and spacing options make sense
  bookLanguage: string;
};

function OptionButton({
  selected,
  onClick,
  style,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      style={style}
      className={`flex flex-1 items-center justify-center gap-2 rounded-md border px-2 py-1.5 text-sm md:py-2 transition-colors ${
        selected
          ? "border-[#2c2c2c] bg-[#2c2c2c] text-white"
          : "border-[#d6d3d1] bg-white text-[#2c2c2c] hover:bg-[#f5f5f4]"
      }`}
    >
      {children}
    </button>
  );
}

// 16 px text on purpose: iPhone Safari zooms the page when a smaller field is focused
function SelectField<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { label: string; value: T }[];
  onChange: (value: T) => void;
}) {
  return (
    <select
      aria-label={label}
      value={String(value)}
      onChange={(e) => {
        const option = options.find((o) => String(o.value) === e.target.value);
        if (option) onChange(option.value);
      }}
      className="w-full rounded-md border border-[#d6d3d1] bg-white px-2 py-1.5 text-base text-[#2c2c2c] md:py-2 md:text-sm"
    >
      {options.map((option) => (
        <option key={String(option.value)} value={String(option.value)}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function Section({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`mt-3 md:mt-5 ${className}`}>
      <p className="mb-1.5 text-xs md:mb-2 font-semibold uppercase tracking-wide text-[#78716c]">
        {label}
      </p>
      {children}
    </div>
  );
}

// One panel for every screen: a bottom sheet on phones, a popover under the button on tablets and desktops
export default function ReaderSettingsPanel({
  open,
  onClose,
  settings,
  onChange,
  onReset,
  bookLanguage,
}: ReaderSettingsPanelProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-40"
          onClick={onClose}
          aria-hidden
        />
      )}
      <div
        role="dialog"
        aria-label="Reading settings"
        aria-hidden={!open}
        className={`fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-2xl border border-[#e0e0e0] bg-white/85 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-4px_24px_rgba(0,0,0,0.18)] backdrop-blur-md transition-all duration-200 ease-out md:absolute md:inset-x-auto md:bottom-auto md:right-0 md:top-full md:mt-2 md:w-80 md:rounded-xl md:bg-white md:px-6 md:pt-5 md:pb-5 md:backdrop-blur-none md:shadow-[0_4px_20px_rgba(0,0,0,0.15)] ${
          open
            ? "visible translate-y-0 opacity-100"
            : "invisible translate-y-full opacity-0 md:translate-y-0"
        }`}
      >
        <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-[#d6d3d1] md:hidden" />

        <div className="flex items-center justify-between">
          <p className="text-base font-semibold text-[#1a1a1a]">Reading settings</p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onReset}
              className="text-sm text-[#78716c] underline hover:text-[#2c2c2c]"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close reading settings"
              className="rounded p-1 text-xl leading-none text-[#78716c] hover:bg-[#f5f5f4]"
            >
              ×
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-3 md:grid-cols-1">
        <Section label="Reading mode">
          <div className="flex gap-2">
            <OptionButton
              selected={settings.readingMode === "pages"}
              onClick={() => onChange({ readingMode: "pages" })}
            >
              Pages
            </OptionButton>
            <OptionButton
              selected={settings.readingMode === "scroll"}
              onClick={() => onChange({ readingMode: "scroll" })}
            >
              Scroll
            </OptionButton>
          </div>
        </Section>

        <Section label="Font">
          <SelectField<FontFamilyOption>
            label="Font"
            value={resolveFontFamily(settings.fontFamily, bookLanguage)}
            options={fontsForLanguage(bookLanguage)}
            onChange={(fontFamily) => onChange({ fontFamily })}
          />
        </Section>

        </div>

        <Section label={`Text size · ${settings.fontSize} px`}>
          <div className="flex items-center gap-3">
            <span className="text-sm text-[#78716c]">A</span>
            <input
              type="range"
              min={FONT_SIZE_MIN}
              max={FONT_SIZE_MAX}
              step={1}
              value={settings.fontSize}
              onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
              aria-label="Text size"
              className="w-full accent-[#2c2c2c]"
            />
            <span className="text-xl text-[#78716c]">A</span>
          </div>
        </Section>

        <Section label="Line spacing">
          <div className="flex gap-2">
            {LINE_HEIGHT_OPTIONS.map((option) => (
              <OptionButton
                key={option.value}
                selected={settings.lineHeight === option.value}
                onClick={() => onChange({ lineHeight: option.value })}
              >
                {option.label}
              </OptionButton>
            ))}
          </div>
        </Section>

        <Section label="Paragraph spacing">
          <div className="flex gap-2">
            {PARAGRAPH_GAP_OPTIONS.map((option) => (
              <OptionButton
                key={option.value}
                selected={settings.paragraphGap === option.value}
                onClick={() => onChange({ paragraphGap: option.value })}
              >
                {option.label}
              </OptionButton>
            ))}
          </div>
        </Section>

        <div className="grid grid-cols-2 gap-x-3 md:grid-cols-1">
          {supportsLetterSpacing(bookLanguage) && (
            <Section label="Letter spacing">
              <SelectField
                label="Letter spacing"
                value={settings.letterSpacing}
                options={LETTER_SPACING_OPTIONS}
                onChange={(letterSpacing) => onChange({ letterSpacing })}
              />
            </Section>
          )}

          <Section label="Word spacing">
            <SelectField
              label="Word spacing"
              value={settings.wordSpacing}
              options={WORD_SPACING_OPTIONS}
              onChange={(wordSpacing) => onChange({ wordSpacing })}
            />
          </Section>
        </div>

        {/* A phone screen is narrower than any column, so the setting only matters from tablets up */}
        <Section label="Column width" className="hidden md:block">
          <div className="flex gap-2">
            {COLUMN_WIDTH_OPTIONS.map((option) => (
              <OptionButton
                key={option.value}
                selected={settings.columnWidth === option.value}
                onClick={() => onChange({ columnWidth: option.value })}
              >
                {option.label}
              </OptionButton>
            ))}
          </div>
        </Section>

        <Section label="Background">
          <div className="flex gap-2">
            <OptionButton
              selected={settings.background === "paper"}
              onClick={() => onChange({ background: "paper" })}
            >
              <span
                className="h-4 w-4 rounded-full border border-[#a8a29e]"
                style={{ backgroundColor: BACKGROUND_COLORS.paper }}
              />
              Paper
            </OptionButton>
            <OptionButton
              selected={settings.background === "calm"}
              onClick={() => onChange({ background: "calm" })}
            >
              <span
                className="h-4 w-4 rounded-full border border-[#a8a29e]"
                style={{ backgroundColor: BACKGROUND_COLORS.calm }}
              />
              Calm
            </OptionButton>
          </div>
        </Section>
      </div>
    </>
  );
}
