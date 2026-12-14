import React, { useMemo, useState } from "react";
import {
  ArrowUpRight,
  Bookmark,
  Check,
  Copy,
  Search,
  Trash2,
  Volume2,
} from "lucide-react";
import {
  getLanguageMeta,
  type SavedTranslationItem,
} from "../types/translator";
import { playWavBase64 } from "../utils/audio";

interface SavedPhrasebookProps {
  items: SavedTranslationItem[];
  onToggleSaved: (id: string) => void;
  onDelete: (id: string) => void;
  onClearHistory: () => void;
  onOpenInTranslator: (item: SavedTranslationItem) => void;
}

export const SavedPhrasebook: React.FC<SavedPhrasebookProps> = ({
  items,
  onToggleSaved,
  onDelete,
  onClearHistory,
  onOpenInTranslator,
}) => {
  const [filterMode, setFilterMode] = useState<"saved" | "all">("saved");
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (filterMode === "saved" && !item.saved) return false;
      if (!q) return true;
      return (
        item.sourceText.toLowerCase().includes(q) ||
        item.translatedText.toLowerCase().includes(q) ||
        (item.transliteration?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [items, filterMode, searchQuery]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handlePlay = async (item: SavedTranslationItem) => {
    setPlayingId(item.id);
    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: item.translatedText,
          language: item.targetLang,
          voiceName: "Kore",
        }),
      });
      const data = await response.json();
      if (response.ok && data.audioBase64) {
        const audio = playWavBase64(data.audioBase64);
        audio.onended = () => setPlayingId(null);
        audio.onerror = () => setPlayingId(null);
      } else {
        setPlayingId(null);
      }
    } catch {
      setPlayingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 pb-4">
        <div className="flex items-center gap-3">
          <div className="inline-flex items-center rounded-lg bg-neutral-100 p-1">
            <button
              type="button"
              onClick={() => setFilterMode("saved")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filterMode === "saved"
                  ? "bg-white text-neutral-900 shadow-xs"
                  : "text-neutral-600 hover:text-neutral-900"
              }`}
            >
              Saved Phrases ({items.filter((i) => i.saved).length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("all")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filterMode === "all"
                  ? "bg-white text-neutral-900 shadow-xs"
                  : "text-neutral-600 hover:text-neutral-900"
              }`}
            >
              All History ({items.length})
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-1 sm:flex-initial">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search translations..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-neutral-200 bg-white text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            />
          </div>

          {items.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="h-9 px-3 rounded-lg border border-neutral-200 bg-white text-xs font-medium text-neutral-600 hover:text-red-700 hover:border-red-200 transition-colors whitespace-nowrap shrink-0"
            >
              Clear Unsaved
            </button>
          )}
        </div>
      </div>

      {/* Records List */}
      {filteredItems.length === 0 ? (
        <div className="rounded-xl border border-neutral-200 bg-white py-14 px-6 text-center">
          <p className="text-sm font-medium text-neutral-800">
            {filterMode === "saved"
              ? "No saved phrases yet"
              : "No translation history yet"}
          </p>
          <p className="text-xs text-neutral-500 mt-1 max-w-sm mx-auto">
            {filterMode === "saved"
              ? "Click Save on any translation to keep your essential Iraqi, Kurdish, and Persian phrases ready."
              : "Your recent translations will appear here automatically."}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-neutral-200 bg-white divide-y divide-neutral-200">
          {filteredItems.map((item) => {
            const srcMeta = getLanguageMeta(item.resolvedSourceLang);
            const tgtMeta = getLanguageMeta(item.targetLang);
            const dateStr = new Date(item.createdAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });

            return (
              <div
                key={item.id}
                className="p-4 hover:bg-neutral-50/70 transition-colors flex flex-col gap-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-neutral-500 flex items-center gap-1.5">
                    <span className="font-medium text-neutral-700">
                      {srcMeta.nameEn}
                    </span>
                    <span aria-hidden="true">→</span>
                    <span className="font-medium text-neutral-700">
                      {tgtMeta.nameEn}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{item.formality}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{dateStr}</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handlePlay(item)}
                      disabled={playingId === item.id}
                      title="Listen"
                      aria-label="Listen to translation"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-md text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy(item.id, item.translatedText)}
                      title="Copy translation"
                      aria-label="Copy translation"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-md text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
                    >
                      {copiedId === item.id ? (
                        <Check className="w-4 h-4 text-teal-700" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleSaved(item.id)}
                      title={item.saved ? "Remove from saved" : "Save phrase"}
                      aria-label={item.saved ? "Remove from saved" : "Save phrase"}
                      className={`h-8 w-8 inline-flex items-center justify-center rounded-md ${
                        item.saved
                          ? "text-teal-700 bg-teal-50"
                          : "text-neutral-600 hover:bg-neutral-100"
                      }`}
                    >
                      <Bookmark
                        className={`w-4 h-4 ${item.saved ? "fill-current" : ""}`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenInTranslator(item)}
                      title="Open in text translator"
                      aria-label="Open in text translator"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-md text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
                    >
                      <ArrowUpRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(item.id)}
                      title="Delete"
                      aria-label="Delete record"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-md text-neutral-400 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div
                    dir={srcMeta.dir}
                    className="text-sm text-neutral-700 font-arabic"
                  >
                    {item.sourceText}
                  </div>
                  <div className="space-y-1">
                    <div
                      dir={tgtMeta.dir}
                      className="text-base font-medium text-neutral-900 font-arabic"
                    >
                      {item.translatedText}
                    </div>
                    {item.transliteration && (
                      <div className="text-xs text-neutral-500">
                        {item.transliteration}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
