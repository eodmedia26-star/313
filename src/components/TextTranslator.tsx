import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Bookmark,
  Check,
  ClipboardPaste,
  Copy,
  Loader2,
  Mic,
  Share2,
  Square,
  Volume2,
  X,
} from "lucide-react";
import {
  IRAQI_EXAMPLE_PHRASES,
  SUPPORTED_LANGUAGES,
  getLanguageMeta,
  type FormalityMode,
  type IraqiDialectVariant,
  type LanguageCode,
  type SavedTranslationItem,
  type SourceLanguageCode,
  type TranslationResult,
} from "../types/translator";
import { blobToBase64, playWavBase64 } from "../utils/audio";

interface TextTranslatorProps {
  initialDraft?: {
    sourceText: string;
    sourceLang: SourceLanguageCode;
    targetLang: LanguageCode;
    formality: FormalityMode;
    iraqiDialect: IraqiDialectVariant;
  } | null;
  onSaveItem: (item: Omit<SavedTranslationItem, "id" | "createdAt">) => string;
  onToggleSavedById: (id: string) => void;
  savedIdsSet: Set<string>;
}

export const TextTranslator: React.FC<TextTranslatorProps> = ({
  initialDraft,
  onSaveItem,
  onToggleSavedById,
  savedIdsSet,
}) => {
  const [sourceLang, setSourceLang] = useState<SourceLanguageCode>("auto");
  const [targetLang, setTargetLang] = useState<LanguageCode>("ckb");
  const [formality, setFormality] = useState<FormalityMode>("informal");
  const [iraqiDialect, setIraqiDialect] = useState<IraqiDialectVariant>("auto");

  const [inputText, setInputText] = useState<string>("");
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [currentRecordId, setCurrentRecordId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [ttsPlaying, setTtsPlaying] = useState<"source" | "target" | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (initialDraft) {
      setSourceLang(initialDraft.sourceLang);
      setTargetLang(initialDraft.targetLang);
      setFormality(initialDraft.formality);
      setIraqiDialect(initialDraft.iraqiDialect);
      setInputText(initialDraft.sourceText);
      void runTranslation(
        initialDraft.sourceText,
        initialDraft.sourceLang,
        initialDraft.targetLang,
        initialDraft.formality,
        initialDraft.iraqiDialect
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDraft]);

  const resolvedSourceCode: LanguageCode =
    sourceLang === "auto"
      ? result?.detectedLanguage ?? "ar-IQ"
      : sourceLang;

  const sourceMeta = getLanguageMeta(resolvedSourceCode);
  const targetMeta = getLanguageMeta(targetLang);

  const runTranslation = async (
    textToTranslate: string,
    src: SourceLanguageCode,
    tgt: LanguageCode,
    tone: FormalityMode,
    dialect: IraqiDialectVariant
  ) => {
    const trimmed = textToTranslate.trim();
    if (!trimmed) {
      setResult(null);
      setErrorMsg(null);
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    try {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          sourceLang: src,
          targetLang: tgt,
          formality: tone,
          iraqiDialect: dialect,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Translation failed.");
      }

      const typed = data as TranslationResult;
      setResult(typed);

      const newId = onSaveItem({
        sourceText: trimmed,
        translatedText: typed.primaryTranslation,
        sourceLang: src,
        resolvedSourceLang: typed.detectedLanguage,
        targetLang: tgt,
        formality: tone,
        iraqiDialect: dialect,
        transliteration: typed.transliteration,
        culturalNote: typed.culturalNote,
        alternatives: typed.alternatives,
        saved: false,
      });
      setCurrentRecordId(newId);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Unable to complete translation."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSwapLanguages = () => {
    const effectiveSource: LanguageCode =
      sourceLang === "auto"
        ? result?.detectedLanguage ?? "ar-IQ"
        : sourceLang;

    const nextSource: SourceLanguageCode = targetLang;
    const nextTarget: LanguageCode = effectiveSource;

    setSourceLang(nextSource);
    setTargetLang(nextTarget);

    if (result?.primaryTranslation) {
      const swappedInput = result.primaryTranslation;
      setInputText(swappedInput);
      void runTranslation(
        swappedInput,
        nextSource,
        nextTarget,
        formality,
        iraqiDialect
      );
    }
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setInputText(text);
        setErrorMsg(null);
      }
    } catch {
      setErrorMsg(
        "Clipboard paste was blocked by the browser. Use Ctrl+V / Cmd+V in the text box."
      );
    }
  };

  const handleClear = () => {
    setInputText("");
    setResult(null);
    setCurrentRecordId(null);
    setErrorMsg(null);
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setErrorMsg("Unable to copy to clipboard.");
    }
  };

  const handleShare = async () => {
    if (!result?.primaryTranslation) return;
    const payloadText = `${inputText.trim()}\n→ ${result.primaryTranslation}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: "Dijla Translate",
          text: payloadText,
        });
        setShareNotice("Shared");
        setTimeout(() => setShareNotice(null), 2000);
        return;
      } catch {
        // Fall through to clipboard fallback if cancelled or unsupported in iframe
      }
    }

    try {
      await navigator.clipboard.writeText(payloadText);
      setShareNotice("Copied share text");
      setTimeout(() => setShareNotice(null), 2000);
    } catch {
      setErrorMsg("Unable to copy share text.");
    }
  };

  const handleSpeak = async (which: "source" | "target") => {
    const text =
      which === "source" ? inputText.trim() : result?.primaryTranslation?.trim();
    if (!text) return;

    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }

    setTtsPlaying(which);
    setErrorMsg(null);

    try {
      const language = which === "source" ? resolvedSourceCode : targetLang;
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language, voiceName: "Kore" }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Speech synthesis failed.");
      }

      const audioEl = playWavBase64(data.audioBase64);
      activeAudioRef.current = audioEl;
      audioEl.onended = () => setTtsPlaying(null);
      audioEl.onerror = () => setTtsPlaying(null);
    } catch (err) {
      setTtsPlaying(null);
      setErrorMsg(
        err instanceof Error ? err.message : "Could not play audio."
      );
    }
  };

  const toggleVoiceDictation = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 400) return;

        setIsTranscribing(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const response = await fetch("/api/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              audioBase64,
              mimeType: "audio/webm",
              languageHint: sourceLang,
            }),
          });
          const data = await response.json();
          if (!response.ok) {
            throw new Error(data.error || "Voice transcription failed.");
          }
          if (data.transcript) {
            setInputText(data.transcript);
            void runTranslation(
              data.transcript,
              sourceLang,
              targetLang,
              formality,
              iraqiDialect
            );
          }
        } catch (err) {
          setErrorMsg(
            err instanceof Error ? err.message : "Transcription failed."
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setErrorMsg(
        "Microphone access is required for voice dictation. Please allow mic permissions."
      );
    }
  };

  const handleExampleClick = (phrase: string) => {
    setSourceLang("ar-IQ");
    setInputText(phrase);
    void runTranslation(phrase, "ar-IQ", targetLang, formality, iraqiDialect);
  };

  const isSaved = currentRecordId ? savedIdsSet.has(currentRecordId) : false;

  return (
    <div className="space-y-6">
      {/* Control Strip: Register & Iraqi Dialect */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 pb-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-neutral-500">Tone</span>
            <div
              role="group"
              aria-label="Translation formality"
              className="inline-flex items-center rounded-lg bg-neutral-100 p-1"
            >
              <button
                type="button"
                onClick={() => {
                  setFormality("informal");
                  if (inputText.trim()) {
                    void runTranslation(
                      inputText,
                      sourceLang,
                      targetLang,
                      "informal",
                      iraqiDialect
                    );
                  }
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  formality === "informal"
                    ? "bg-white text-neutral-900 shadow-xs"
                    : "text-neutral-600 hover:text-neutral-900"
                }`}
              >
                Informal / Daily
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormality("formal");
                  if (inputText.trim()) {
                    void runTranslation(
                      inputText,
                      sourceLang,
                      targetLang,
                      "formal",
                      iraqiDialect
                    );
                  }
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  formality === "formal"
                    ? "bg-white text-neutral-900 shadow-xs"
                    : "text-neutral-600 hover:text-neutral-900"
                }`}
              >
                Formal / Polite
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="iraqi-dialect-select"
              className="text-xs font-medium text-neutral-500 whitespace-nowrap"
            >
              Iraqi Region
            </label>
            <select
              id="iraqi-dialect-select"
              value={iraqiDialect}
              onChange={(e) => {
                const nextDialect = e.target.value as IraqiDialectVariant;
                setIraqiDialect(nextDialect);
                if (inputText.trim()) {
                  void runTranslation(
                    inputText,
                    sourceLang,
                    targetLang,
                    formality,
                    nextDialect
                  );
                }
              }}
              className="h-9 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-800 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            >
              <option value="auto">Auto (All Iraqi)</option>
              <option value="baghdadi">Baghdadi</option>
              <option value="southern">Southern (Basrawi)</option>
              <option value="moslawi">Moslawi (Northern)</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          disabled={loading || !inputText.trim()}
          onClick={() =>
            void runTranslation(
              inputText,
              sourceLang,
              targetLang,
              formality,
              iraqiDialect
            )
          }
          className="h-10 px-5 rounded-lg bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 flex items-center gap-2"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Translating...</span>
            </>
          ) : (
            <span>Translate</span>
          )}
        </button>
      </div>

      {/* Main Split Translation Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* Source Panel */}
        <section className="flex flex-col rounded-xl border border-neutral-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-neutral-200 bg-neutral-50/70">
            <div className="flex items-center gap-3 min-w-0">
              <select
                aria-label="Source language"
                value={sourceLang}
                onChange={(e) =>
                  setSourceLang(e.target.value as SourceLanguageCode)
                }
                className="h-9 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-semibold text-neutral-900 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
              >
                <option value="auto">Auto-Detect Language</option>
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.nameEn} ({lang.nameNative})
                  </option>
                ))}
              </select>
              {sourceLang === "auto" && result?.detectedLanguage && (
                <span className="text-xs text-neutral-500 truncate">
                  Detected: {getLanguageMeta(result.detectedLanguage).nameEn}
                  {result.detectedDialectNote
                    ? ` · ${result.detectedDialectNote}`
                    : ""}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleSwapLanguages}
              title="Swap languages"
              aria-label="Swap source and target languages"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 hover:text-neutral-900 transition-colors shrink-0"
            >
              <ArrowLeftRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 p-4 flex flex-col">
            <textarea
              dir={sourceLang === "auto" && !result ? "auto" : sourceMeta.dir}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void runTranslation(
                    inputText,
                    sourceLang,
                    targetLang,
                    formality,
                    iraqiDialect
                  );
                }
              }}
              maxLength={5000}
              placeholder="اكتب بالعراقي، کوردی سۆرانی، Kurmancî، یا فارسی..."
              className="w-full flex-1 min-h-[210px] resize-none bg-transparent text-lg leading-relaxed text-neutral-900 placeholder:text-neutral-400 focus:outline-none font-arabic"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-neutral-100 bg-neutral-50/40">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handlePaste}
                className="h-9 px-3 rounded-lg text-xs font-medium text-neutral-700 hover:bg-neutral-100 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>Paste</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={!inputText && !result}
                className="h-9 px-3 rounded-lg text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
              <button
                type="button"
                onClick={toggleVoiceDictation}
                disabled={isTranscribing}
                className={`h-9 px-3 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  isRecording
                    ? "bg-red-50 text-red-700 border border-red-200"
                    : "text-neutral-700 hover:bg-neutral-100"
                }`}
              >
                {isTranscribing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Transcribing...</span>
                  </>
                ) : isRecording ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop Mic</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" />
                    <span>Dictate</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleSpeak("source")}
                disabled={!inputText.trim() || ttsPlaying === "source"}
                className="h-9 px-3 rounded-lg text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {ttsPlaying === "source" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                <span>Listen</span>
              </button>
            </div>

            <span className="text-xs text-neutral-400 font-mono-tabular">
              {inputText.length.toLocaleString()} / 5,000
            </span>
          </div>
        </section>

        {/* Target Panel */}
        <section className="flex flex-col rounded-xl border border-neutral-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-neutral-200 bg-neutral-50/70">
            <div className="flex items-center gap-3 min-w-0">
              <select
                aria-label="Target language"
                value={targetLang}
                onChange={(e) => {
                  const next = e.target.value as LanguageCode;
                  setTargetLang(next);
                  if (inputText.trim()) {
                    void runTranslation(
                      inputText,
                      sourceLang,
                      next,
                      formality,
                      iraqiDialect
                    );
                  }
                }}
                className="h-9 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-semibold text-neutral-900 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.nameEn} ({lang.nameNative})
                  </option>
                ))}
              </select>
              <span className="text-xs text-neutral-500 truncate hidden sm:inline">
                {targetMeta.scriptNote}
              </span>
            </div>
          </div>

          <div className="flex-1 p-4 flex flex-col justify-between gap-4">
            {errorMsg ? (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800 flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            ) : loading ? (
              <div className="space-y-3 py-2 animate-pulse">
                <div className="h-6 bg-neutral-100 rounded w-3/4" />
                <div className="h-6 bg-neutral-100 rounded w-1/2" />
                <div className="h-4 bg-neutral-100 rounded w-1/3 mt-4" />
              </div>
            ) : result ? (
              <div className="space-y-4">
                <div
                  dir={targetMeta.dir}
                  className="text-xl leading-relaxed font-medium text-neutral-900 font-arabic select-text"
                >
                  {result.primaryTranslation}
                </div>

                {result.transliteration && (
                  <p className="text-sm text-neutral-500 leading-relaxed">
                    {result.transliteration}
                  </p>
                )}

                {result.uncertain && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
                    <div>
                      <span className="font-semibold">
                        Uncertain translation:{" "}
                      </span>
                      <span>
                        {result.uncertaintyReason ||
                          "Input phrase has multiple ambiguous interpretations."}
                      </span>
                    </div>
                  </div>
                )}

                {result.culturalNote && (
                  <div className="pt-3 border-t border-neutral-100 text-xs text-neutral-600 leading-relaxed">
                    <span className="font-semibold text-neutral-800">
                      Context & Nuance:{" "}
                    </span>
                    {result.culturalNote}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-4">
                <p className="text-sm font-medium text-neutral-700">
                  Meaning-first dialect translation
                </p>
                <p className="text-xs text-neutral-500 mt-1 max-w-sm">
                  Enter text or click an Iraqi phrase below to translate across
                  Iraqi Arabic, Kurdish Sorani, Kurmanji, and Persian.
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-t border-neutral-100 bg-neutral-50/40">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleSpeak("target")}
                disabled={!result?.primaryTranslation || ttsPlaying === "target"}
                className="h-9 px-3 rounded-lg text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {ttsPlaying === "target" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                <span>Listen</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  result?.primaryTranslation &&
                  void handleCopy(result.primaryTranslation, "primary")
                }
                disabled={!result?.primaryTranslation}
                className="h-9 px-3 rounded-lg text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {copiedKey === "primary" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-teal-700" />
                    <span className="text-teal-700">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleShare()}
                disabled={!result?.primaryTranslation}
                className="h-9 px-3 rounded-lg text-xs font-medium text-neutral-700 hover:bg-neutral-100 disabled:opacity-40 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{shareNotice || "Share"}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                currentRecordId && onToggleSavedById(currentRecordId)
              }
              disabled={!currentRecordId}
              className={`h-9 px-3 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40 ${
                isSaved
                  ? "bg-teal-50 text-teal-800 border border-teal-200"
                  : "text-neutral-700 hover:bg-neutral-100"
              }`}
            >
              <Bookmark
                className={`w-3.5 h-3.5 ${isSaved ? "fill-current" : ""}`}
              />
              <span>{isSaved ? "Saved" : "Save"}</span>
            </button>
          </div>
        </section>
      </div>

      {/* Alternative Translations */}
      {result && result.alternatives && result.alternatives.length > 0 && (
        <section className="rounded-xl border border-neutral-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-neutral-900 mb-3">
            Alternative Phrasings & Meanings
          </h2>
          <div className="divide-y divide-neutral-100">
            {result.alternatives.map((alt, idx) => (
              <div
                key={`${alt.text}-${idx}`}
                className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-0.5 min-w-0">
                  <p
                    dir={targetMeta.dir}
                    className="text-base font-medium text-neutral-900 font-arabic"
                  >
                    {alt.text}
                  </p>
                  <p className="text-xs text-neutral-500">
                    {alt.register} · {alt.nuance}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy(alt.text, `alt-${idx}`)}
                  className="h-8 px-3 rounded-md text-xs font-medium text-neutral-700 hover:bg-neutral-100 transition-colors inline-flex items-center gap-1.5 self-start sm:self-center whitespace-nowrap shrink-0"
                >
                  {copiedKey === `alt-${idx}` ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-teal-700" />
                      <span className="text-teal-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Iraqi Everyday Expressions Quick-Try Grid */}
      <section className="rounded-xl border border-neutral-200 bg-white p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-neutral-900">
            Common Iraqi Expressions
          </h2>
          <span className="text-xs text-neutral-500">
            Click any expression to translate its intended meaning
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {IRAQI_EXAMPLE_PHRASES.map((item) => (
            <button
              key={item.arabic}
              type="button"
              onClick={() => handleExampleClick(item.arabic)}
              className="text-left rounded-lg border border-neutral-200 px-3 py-2.5 hover:border-teal-700/50 hover:bg-teal-50/30 transition-colors group"
            >
              <div
                dir="rtl"
                className="text-base font-semibold text-neutral-900 font-arabic group-hover:text-teal-900"
              >
                {item.arabic}
              </div>
              <div className="text-xs text-neutral-500 mt-0.5 truncate">
                {item.meaningHint} · {item.regionTag}
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
