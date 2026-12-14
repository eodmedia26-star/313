export type LanguageCode = "ar-IQ" | "ckb" | "kmr" | "fa";
export type SourceLanguageCode = "auto" | LanguageCode;
export type FormalityMode = "informal" | "formal";
export type IraqiDialectVariant = "auto" | "baghdadi" | "southern" | "moslawi";

export interface LanguageMeta {
  code: LanguageCode;
  nameEn: string;
  nameNative: string;
  scriptNote: string;
  dir: "rtl" | "ltr";
  liveCode: string;
}

export const SUPPORTED_LANGUAGES: LanguageMeta[] = [
  {
    code: "ar-IQ",
    nameEn: "Iraqi Arabic",
    nameNative: "العربية العراقية",
    scriptNote: "Baghdadi · Southern · Moslawi",
    dir: "rtl",
    liveCode: "ar",
  },
  {
    code: "ckb",
    nameEn: "Kurdish Sorani",
    nameNative: "کوردی سۆرانی",
    scriptNote: "Arabic script",
    dir: "rtl",
    liveCode: "ckb",
  },
  {
    code: "kmr",
    nameEn: "Kurdish Kurmanji",
    nameNative: "Kurmancî",
    scriptNote: "Latin Hawar script",
    dir: "ltr",
    liveCode: "ku",
  },
  {
    code: "fa",
    nameEn: "Persian / Farsi",
    nameNative: "فارسی",
    scriptNote: "Iranian Persian",
    dir: "rtl",
    liveCode: "fa",
  },
];

export function getLanguageMeta(code: LanguageCode): LanguageMeta {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code) ?? SUPPORTED_LANGUAGES[0];
}

export interface AlternativeTranslation {
  text: string;
  nuance: string;
  register: string;
}

export interface TranslationResult {
  detectedLanguage: LanguageCode;
  detectedLanguageConfidence: "high" | "medium" | "low";
  detectedDialectNote?: string;
  primaryTranslation: string;
  transliteration?: string;
  alternatives: AlternativeTranslation[];
  culturalNote?: string;
  uncertain: boolean;
  uncertaintyReason?: string;
}

export interface SavedTranslationItem {
  id: string;
  sourceText: string;
  translatedText: string;
  sourceLang: SourceLanguageCode;
  resolvedSourceLang: LanguageCode;
  targetLang: LanguageCode;
  formality: FormalityMode;
  iraqiDialect: IraqiDialectVariant;
  transliteration?: string;
  culturalNote?: string;
  alternatives?: AlternativeTranslation[];
  saved: boolean;
  createdAt: number;
}

export interface IraqiExamplePhrase {
  arabic: string;
  meaningHint: string;
  regionTag: string;
}

export const IRAQI_EXAMPLE_PHRASES: IraqiExamplePhrase[] = [
  { arabic: "شلونك؟", meaningHint: "How are you?", regionTag: "Everyday" },
  { arabic: "شكو ماكو؟", meaningHint: "What's new?", regionTag: "Everyday" },
  { arabic: "هسه أجيك", meaningHint: "I'm coming right now", regionTag: "Baghdadi" },
  { arabic: "شكد سعره؟", meaningHint: "How much does it cost?", regionTag: "Market" },
  { arabic: "وين أكو صيرفة؟", meaningHint: "Where is a currency exchange?", regionTag: "Travel" },
  { arabic: "ما عليه", meaningHint: "No problem / It's okay", regionTag: "Everyday" },
  { arabic: "دير بالك", meaningHint: "Be careful / Take care", regionTag: "Everyday" },
  { arabic: "عيني تدلل", meaningHint: "My pleasure / Consider it done", regionTag: "Hospitality" },
  { arabic: "باچر نلتقي", meaningHint: "We'll meet tomorrow", regionTag: "Schedule" },
  { arabic: "أريد أروح لأربيل", meaningHint: "I want to go to Erbil", regionTag: "Travel" },
  { arabic: "هذا هواية غالي", meaningHint: "This is very expensive", regionTag: "Market" },
  { arabic: "ما أفتهم عليك", meaningHint: "I don't understand you", regionTag: "Clarify" },
];

export const LIVE_VOICE_PRESETS = [
  { id: "", label: "Mirror Speaker (Auto)" },
  { id: "Kore", label: "Kore (Warm, Clear)" },
  { id: "Puck", label: "Puck (Conversational)" },
  { id: "Charon", label: "Charon (Calm, Deep)" },
  { id: "Zephyr", label: "Zephyr (Bright, Natural)" },
  { id: "Fenrir", label: "Fenrir (Steady, Grounded)" },
];
