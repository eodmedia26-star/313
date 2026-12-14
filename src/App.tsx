import React, { useEffect, useMemo, useState } from "react";
import { TextTranslator } from "./components/TextTranslator";
import { LiveInterpreter } from "./components/LiveInterpreter";
import { BilingualConversation } from "./components/BilingualConversation";
import { SavedPhrasebook } from "./components/SavedPhrasebook";
import type {
  FormalityMode,
  IraqiDialectVariant,
  LanguageCode,
  SavedTranslationItem,
  SourceLanguageCode,
} from "./types/translator";

type ActiveTab = "text" | "live" | "conversation" | "saved";

const STORAGE_KEY = "dijla_translate_records_v1";

function loadRecords(): SavedTranslationItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("text");
  const [records, setRecords] = useState<SavedTranslationItem[]>(() =>
    loadRecords()
  );
  const [draftForText, setDraftForText] = useState<{
    sourceText: string;
    sourceLang: SourceLanguageCode;
    targetLang: LanguageCode;
    formality: FormalityMode;
    iraqiDialect: IraqiDialectVariant;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, 120)));
    } catch {
      // Ignore storage quota errors
    }
  }, [records]);

  const savedIdsSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of records) {
      if (item.saved) set.add(item.id);
    }
    return set;
  }, [records]);

  const handleSaveItem = (
    item: Omit<SavedTranslationItem, "id" | "createdAt">
  ): string => {
    const existing = records.find(
      (r) =>
        r.sourceText === item.sourceText &&
        r.targetLang === item.targetLang &&
        r.formality === item.formality &&
        r.iraqiDialect === item.iraqiDialect
    );
    if (existing) {
      return existing.id;
    }

    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const record: SavedTranslationItem = {
      ...item,
      id,
      createdAt: Date.now(),
    };
    setRecords((prev) => [record, ...prev].slice(0, 120));
    return id;
  };

  const handleToggleSavedById = (id: string) => {
    setRecords((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, saved: !item.saved } : item
      )
    );
  };

  const handleDeleteRecord = (id: string) => {
    setRecords((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearUnsavedHistory = () => {
    setRecords((prev) => prev.filter((item) => item.saved));
  };

  const handleOpenInTranslator = (item: SavedTranslationItem) => {
    setDraftForText({
      sourceText: item.sourceText,
      sourceLang: item.resolvedSourceLang,
      targetLang: item.targetLang,
      formality: item.formality,
      iraqiDialect: item.iraqiDialect,
    });
    setActiveTab("text");
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f8f9fa] text-neutral-900">
      {/* Top Bar (3-zone contract: Wordmark — 4 concise single-line links — 1 primary CTA) */}
      <header className="bg-white border-b border-neutral-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab("text");
            }}
            className="text-lg font-bold tracking-tight text-neutral-900 whitespace-nowrap shrink-0"
          >
            Dijla Translate
          </a>

          <nav
            aria-label="Primary workspace navigation"
            className="flex items-center gap-5 sm:gap-7 overflow-x-auto"
          >
            <button
              type="button"
              onClick={() => setActiveTab("text")}
              className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === "text"
                  ? "text-teal-800 border-teal-700"
                  : "text-neutral-600 border-transparent hover:text-neutral-900"
              }`}
            >
              Text Translate
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("live")}
              className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === "live"
                  ? "text-teal-800 border-teal-700"
                  : "text-neutral-600 border-transparent hover:text-neutral-900"
              }`}
            >
              Live Speech
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("conversation")}
              className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === "conversation"
                  ? "text-teal-800 border-teal-700"
                  : "text-neutral-600 border-transparent hover:text-neutral-900"
              }`}
            >
              Conversation
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("saved")}
              className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === "saved"
                  ? "text-teal-800 border-teal-700"
                  : "text-neutral-600 border-transparent hover:text-neutral-900"
              }`}
            >
              Saved ({savedIdsSet.size})
            </button>
          </nav>

          <div className="hidden md:flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab("live")}
              className="h-9 px-4 rounded-lg bg-teal-700 text-white text-xs font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              Start Live Mode
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <div className="mb-6">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-neutral-900 text-balance">
            Iraqi Arabic, Kurdish & Persian Translator
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            Natural dialect translation across Iraqi Arabic (Baghdadi, Southern,
            Moslawi), Kurdish Sorani, Kurdish Kurmanji, and Persian.
          </p>
        </div>

        {activeTab === "text" && (
          <TextTranslator
            initialDraft={draftForText}
            onSaveItem={handleSaveItem}
            onToggleSavedById={handleToggleSavedById}
            savedIdsSet={savedIdsSet}
          />
        )}

        {activeTab === "live" && <LiveInterpreter />}

        {activeTab === "conversation" && (
          <BilingualConversation
            onSaveItem={handleSaveItem}
            onToggleSavedById={handleToggleSavedById}
            savedIdsSet={savedIdsSet}
          />
        )}

        {activeTab === "saved" && (
          <SavedPhrasebook
            items={records}
            onToggleSaved={handleToggleSavedById}
            onDelete={handleDeleteRecord}
            onClearHistory={handleClearUnsavedHistory}
            onOpenInTranslator={handleOpenInTranslator}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-neutral-200 bg-white py-4">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
          <span>Dijla Translate</span>
          <span>
            Iraqi Arabic · Kurdish Sorani · Kurdish Kurmanji · Persian / Farsi
          </span>
        </div>
      </footer>
    </div>
  );
}
