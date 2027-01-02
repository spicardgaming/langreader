import { NextRequest, NextResponse } from "next/server";
import { isAllowedOrigin, isExtensionOrigin } from "@/lib/security/originGuard";
import { checkAndIncrementAnonUsage } from "@/lib/security/anonRateLimit";
import { AI_INPUT_LIMITS, checkDailyAiLimit, dailyLimitResponseBody } from "@/lib/security/aiUsage";

type TranslateRequest = {
  word: string;
  context: string;
  isPhrase?: boolean;
  isParagraph?: boolean;
  nativeLanguage?: string;
  learningLanguage?: string;
  includeExamples?: boolean;
  includeVerbForms?: boolean;
};

type Example = {
  english: string;
  russian?: string;
  translation?: string;
};

type VerbFormEntry = {
  name: string;
  form: string;
};

type VerbForms = {
  tense: string;
  forms: VerbFormEntry[];
};

type WordTranslateResponse = {
  translation: string;
  transcription: string;
  lemma?: string;
  examples: Example[];
  isVerb: boolean;
  verbForms: VerbForms | null;
};

type PhraseTranslateResponse = {
  translation: string;
  explanation: string;
};

type ParagraphTranslateResponse = {
  paragraphTranslation: string;
};

function extractJsonText(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  if (fenced) return fenced[1].trim();
  // The model sometimes adds commentary around the JSON: take the outermost {...}.
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  return start !== -1 && end > start ? trimmed.slice(start, end + 1) : trimmed;
}

// Short, user-facing text for any failure caused by the AI service.
// Technical details go to the server log, not to the reader.
const FRIENDLY_ERROR = "Couldn't translate this. Please try again.";

function isValidVerbForms(value: unknown): value is VerbForms {
  if (typeof value !== "object" || value === null) return false;
  const vf = value as VerbForms;
  return (
    typeof vf.tense === "string" &&
    vf.tense.length > 0 &&
    Array.isArray(vf.forms) &&
    vf.forms.length > 0 &&
    vf.forms.every(
      (f) =>
        typeof f === "object" &&
        f !== null &&
        typeof f.name === "string" &&
        typeof f.form === "string",
    )
  );
}

function parseWordJsonFromText(
  text: string,
  expectExamples: boolean,
  expectVerbForms: boolean,
): WordTranslateResponse {
  const parsed = JSON.parse(extractJsonText(text)) as WordTranslateResponse;

  if (
    typeof parsed.translation !== "string" ||
    typeof parsed.transcription !== "string" ||
    typeof parsed.isVerb !== "boolean"
  ) {
    throw new Error("Invalid response shape from model");
  }

  // Base form is optional: an answer without it is still a good translation
  if (typeof parsed.lemma !== "string" || !parsed.lemma.trim()) {
    delete parsed.lemma;
  } else {
    parsed.lemma = parsed.lemma.trim();
  }

  if (expectExamples) {
    if (
      !Array.isArray(parsed.examples) ||
      parsed.examples.length !== 2 ||
      !parsed.examples.every(
        (e) =>
          typeof e === "object" &&
          e !== null &&
          typeof (e as Example).english === "string" &&
          (typeof (e as Example).russian === "string" || typeof (e as Example).translation === "string"),
      )
    ) {
      throw new Error("Invalid response shape from model");
    }
  } else if (!Array.isArray(parsed.examples)) {
    parsed.examples = [];
  }

  if (expectVerbForms) {
    if (
      (parsed.isVerb && !isValidVerbForms(parsed.verbForms)) ||
      (!parsed.isVerb && parsed.verbForms !== null && parsed.verbForms !== undefined)
    ) {
      throw new Error("Invalid response shape from model");
    }
  } else {
    parsed.verbForms = null;
  }

  return parsed;
}

function parsePhraseJsonFromText(text: string): PhraseTranslateResponse {
  const parsed = JSON.parse(extractJsonText(text)) as PhraseTranslateResponse;

  if (
    typeof parsed.translation !== "string" ||
    typeof parsed.explanation !== "string"
  ) {
    throw new Error("Invalid response shape from model");
  }

  return parsed;
}

function parseParagraphJsonFromText(text: string): ParagraphTranslateResponse {
  const parsed = JSON.parse(extractJsonText(text)) as ParagraphTranslateResponse;

  if (typeof parsed.paragraphTranslation !== "string") {
    throw new Error("Invalid response shape from model");
  }

  return parsed;
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");

  if (!isAllowedOrigin(origin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Anonymous traffic (extension, no account) is rate-limited by device id.
  // Our own site's requests are unaffected — same behavior as before.
  if (isExtensionOrigin(origin)) {
    const deviceId = request.headers.get("x-balaka-device-id");
    if (!deviceId) {
      return NextResponse.json({ error: "Missing device id" }, { status: 400 });
    }
    const { allowed } = await checkAndIncrementAnonUsage(deviceId, "translate");
    if (!allowed) {
      return NextResponse.json(
        { error: "Monthly limit reached", code: "LIMIT_REACHED" },
        { status: 429 },
      );
    }
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "ANTHROPIC_API_KEY is not configured" },
      { status: 500 },
    );
  }

  let body: TranslateRequest;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const {
    word,
    context,
    isPhrase,
    isParagraph,
    nativeLanguage = 'Russian',
    learningLanguage = 'en',
    includeExamples = true,
    includeVerbForms = true,
  } = body;
  if (!word || typeof word !== "string") {
    return NextResponse.json({ error: "word is required" }, { status: 400 });
  }
  if (!isParagraph && typeof context !== "string") {
    return NextResponse.json({ error: "context is required" }, { status: 400 });
  }

  // Long inputs cost more AI tokens: each field has a maximum length
  const maxTextLength = isParagraph ? AI_INPUT_LIMITS.paragraph : isPhrase ? AI_INPUT_LIMITS.phrase : AI_INPUT_LIMITS.word;
  if (word.length > maxTextLength || (!isParagraph && context.length > AI_INPUT_LIMITS.context)) {
    return NextResponse.json({ error: "This text is too long to translate at once.", code: "TOO_LONG" }, { status: 413 });
  }

  const dailyLimit = await checkDailyAiLimit(request, isExtensionOrigin(origin));
  if (!dailyLimit.allowed) {
    return NextResponse.json(dailyLimitResponseBody(dailyLimit), { status: 429 });
  }

  const LANGUAGE_NAMES: Record<string, string> = {
    en: 'English', es: 'Spanish', fr: 'French', de: 'German',
    it: 'Italian', pt: 'Portuguese', ru: 'Russian', uk: 'Ukrainian', ca: 'Catalan',
    zh: 'Chinese', ja: 'Japanese', ko: 'Korean', ar: 'Arabic', hi: 'Hindi',
    tr: 'Turkish', pl: 'Polish', nl: 'Dutch', vi: 'Vietnamese', th: 'Thai', id: 'Indonesian',
  };
  const targetLanguage = LANGUAGE_NAMES[nativeLanguage] ?? 'Russian';
  const sourceLanguage = LANGUAGE_NAMES[learningLanguage] ?? 'English';

  const examplesFieldSpec = includeExamples
    ? `- "examples": array of exactly 2 objects, each with:
  - "english": an example sentence in ${sourceLanguage} that uses the word naturally
  - "translation": ${targetLanguage} translation of that sentence`
    : `- "examples": always an empty array []`;

  const verbFormsFieldSpec = includeVerbForms
    ? `- "verbForms": if isVerb is true, an object with:
  - "tense": name of the ${sourceLanguage} tense/mood as used in the context, labeled in English (e.g. "Present Simple", "Preterite", "Subjunctive")
  - "forms": array of ALL conjugation forms for that tense only of the verb's lemma (infinitive) IN ${sourceLanguage}, each object with:
    - "name": English label for the grammatical person (e.g. "I", "You", "He/She/It", "We", "They", or the appropriate persons for ${sourceLanguage} grammar)
    - "form": the ${sourceLanguage} verb form
  If isVerb is false, set "verbForms" to null`
    : `- "verbForms": always null (do not generate conjugation forms, just determine isVerb)`;

  const prompt = isParagraph
    ? `You are helping a ${targetLanguage} speaker learn ${sourceLanguage}.
Translate the following ${sourceLanguage} paragraph into ${targetLanguage} completely. Do not shorten, summarize, or omit any part of the text.
If the paragraph has several lines (for example dialogue lines), keep the same lines: translate each line on its own line, separated by "\\n" in the JSON string.

Paragraph:
"${word}"

Return ONLY valid JSON (no markdown, no text outside JSON) with exactly this field:
- "paragraphTranslation": the full ${targetLanguage} translation of the entire paragraph

Example format:
{"paragraphTranslation":"..."}`
    : isPhrase
      ? `You are helping a ${targetLanguage} speaker learn ${sourceLanguage}.

Phrase (in ${sourceLanguage}): "${word}"
Context sentence: "${context}"

Return ONLY valid JSON (no markdown, no text outside JSON) with exactly these fields:
- "translation": ${targetLanguage} translation of the phrase in this context
- "explanation": brief explanation in ${targetLanguage} of the phrase meaning and usage (1-2 sentences)

Example format:
{"translation":"...","explanation":"..."}`
      : `You are helping a ${targetLanguage} speaker learn ${sourceLanguage} vocabulary.

Word (in ${sourceLanguage}): "${word}"
Context sentence: "${context}"

First determine whether the word is used as a verb in this context sentence.

Return ONLY valid JSON (no markdown, no explanation) with exactly these fields:
- "translation": ${targetLanguage} translation of the word in this context
- "transcription": IPA phonetic transcription of the ${sourceLanguage} word
- "lemma": the dictionary (base) form of the word in ${sourceLanguage}, as a learner would look it up: the infinitive for a verb (e.g. "creó" → "crear"), the singular for a noun, the basic form for an adjective; the word itself if it already is the base form
${examplesFieldSpec}
- "isVerb": boolean — true if the word is a verb in this context
${verbFormsFieldSpec}

Keep "translation" and all other learner-facing explanations in ${targetLanguage}.

Example format:
{"translation":"...","transcription":"...","lemma":"...","examples":${includeExamples ? "[...]" : "[]"},"isVerb":false,"verbForms":null}`;

  const anthropicResponse = await fetch(
    "https://api.anthropic.com/v1/messages",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-haiku-5-5",
        max_tokens: isParagraph
          ? 1024
          : isPhrase
            ? 512
            : includeExamples || includeVerbForms
              ? 768
              : 400,
        // Haiku 5.5 may spend its token budget on a "thinking" block and return no text.
        thinking: { type: "disabled" },
        messages: [{ role: "user", content: prompt }],
      }),
    },
  );

  if (!anthropicResponse.ok) {
    const details = await anthropicResponse.text();
    console.error("Anthropic API request failed:", anthropicResponse.status, details.slice(0, 500));
    return NextResponse.json(
      { error: FRIENDLY_ERROR, code: "AI_REQUEST_FAILED" },
      { status: anthropicResponse.status },
    );
  }

  const data = (await anthropicResponse.json()) as {
    content?: { type: string; text?: string }[];
  };

  const textBlock = data.content?.find((block) => block.type === "text");
  const text = textBlock?.text;
  if (!text) {
    console.error("Empty response from Anthropic API");
    return NextResponse.json(
      { error: FRIENDLY_ERROR, code: "EMPTY_RESPONSE" },
      { status: 502 },
    );
  }

  try {
    const result = isParagraph
      ? parseParagraphJsonFromText(text)
      : isPhrase
        ? parsePhraseJsonFromText(text)
        : parseWordJsonFromText(text, includeExamples, includeVerbForms);
    return NextResponse.json(result);
  } catch {
    console.error("Failed to parse model response:", text.slice(0, 500));
    return NextResponse.json(
      { error: FRIENDLY_ERROR, code: "PARSE_FAILED" },
      { status: 502 },
    );
  }
}