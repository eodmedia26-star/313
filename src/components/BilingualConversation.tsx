import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  Bookmark,
  Check,
  Copy,
  Loader2,
  Mic,
  Send,
  Square,
  Trash2,
  Volume2,
} from "lucide-react";
import {
  SUPPORTED_LANGUAGES,
  getLanguageMeta,
  type FormalityMode,
  type IraqiDialectVariant,
  type LanguageCode,
  type SavedTranslationItem,
  type TranslationResult,
} from "../types/translator";
import { blobToBase64, playWavBase64 } from "../utils/audio";

interface DialogueMessage {
  id: string;
  speaker: "A" | "B";
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  sourceText: string;
  translatedText: string;
  transliteration?: string;
  culturalNote?: string;
  timestamp: number;
  savedRecordId?: string;
}

interface BilingualConversationProps {
  onSaveItem: (item: Omit<SavedTranslationItem, "id" | "createdAt">) => string;
  onToggleSavedById: (id: string) => void;
  savedIdsSet: Set<string>;
}

export const BilingualConversation: React.FC<BilingualConversationProps> = ({
  onSaveItem,
  onToggleSavedById,
  savedIdsSet,
}) => {
  const [speakerALang, setSpeakerALang] = useState<LanguageCode>("ar-IQ");
  const [speakerBLang, setSpeakerBLang] = useState<LanguageCode>("ckb");
  const [formality, setFormality] = useState<FormalityMode>("informal");
  const [iraqiDialect, setIraqiDialect] = useState<IraqiDialectVariant>("auto");
  const [autoSpeak, setAutoSpeak] = useState<boolean>(true);

  const [speakerAText, setSpeakerAText] = useState("");
  const [speakerBText, setSpeakerBText] = useState("");

  const [recordingSpeaker, setRecordingSpeaker] = useState<"A" | "B" | null>(
    null
  );
  const [processingSpeaker, setProcessingSpeaker] = useState<"A" | "B" | null>(
    null
  );
  const [playingMsgId, setPlayingMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [messages, setMessages] = useState<DialogueMessage[]>([]);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);

  const speakText = async (
    text: string,
    language: LanguageCode,
    msgId: string
  ) => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    setPlayingMsgId(msgId);
    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language, voiceName: "Kore" }),
      });
      const data = await response.json();
      if (response.ok && data.audioBase64) {
        const audio = playWavBase64(data.audioBase64);
        activeAudioRef.current = audio;
        audio.onended = () => setPlayingMsgId(null);
        audio.onerror = () => setPlayingMsgId(null);
      } else {
        setPlayingMsgId(null);
      }
    } catch {
      setPlayingMsgId(null);
    }
  };

  const processTurn = async (speaker: "A" | "B", text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;

    const sourceLang = speaker === "A" ? speakerALang : speakerBLang;
    const targetLang = speaker === "A" ? speakerBLang : speakerALang;

    setProcessingSpeaker(speaker);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          sourceLang,
          targetLang,
          formality,
          iraqiDialect,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to translate conversation turn.");
      }

      const translated = data as TranslationResult;
      const savedRecordId = onSaveItem({
        sourceText: trimmed,
        translatedText: translated.primaryTranslation,
        sourceLang,
        resolvedSourceLang: sourceLang,
        targetLang,
        formality,
        iraqiDialect,
        transliteration: translated.transliteration,
        culturalNote: translated.culturalNote,
        alternatives: translated.alternatives,
        saved: false,
      });

      const msgId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const entry: DialogueMessage = {
        id: msgId,
        speaker,
        sourceLang,
        targetLang,
        sourceText: trimmed,
        translatedText: translated.primaryTranslation,
        transliteration: translated.transliteration,
        culturalNote: translated.culturalNote,
        timestamp: Date.now(),
        savedRecordId,
      };

      setMessages((prev) => [...prev, entry]);
      if (speaker === "A") setSpeakerAText("");
      else setSpeakerBText("");

      if (autoSpeak) {
        void speakText(translated.primaryTranslation, targetLang, msgId);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Conversation translation failed."
      );
    } finally {
      setProcessingSpeaker(null);
    }
  };

  const toggleSpeakerMic = async (speaker: "A" | "B") => {
    if (recordingSpeaker === speaker) {
      recorderRef.current?.stop();
      setRecordingSpeaker(null);
      return;
    }
    if (recordingSpeaker !== null) {
      return;
    }

    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size < 400) return;

        setProcessingSpeaker(speaker);
        try {
          const audioBase64 = await blobToBase64(blob);
          const hint = speaker === "A" ? speakerALang : speakerBLang;
          const res = await fetch("/api/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              audioBase64,
              mimeType: "audio/webm",
              languageHint: hint,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || "Transcription failed.");
          }
          if (data.transcript) {
            await processTurn(speaker, data.transcript);
          } else {
            setProcessingSpeaker(null);
          }
        } catch (err) {
          setProcessingSpeaker(null);
          setErrorMsg(
            err instanceof Error ? err.message : "Voice transcription failed."
          );
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecordingSpeaker(speaker);
    } catch {
      setErrorMsg("Microphone permission is required for voice conversation.");
    }
  };

  const speakerAMeta = getLanguageMeta(speakerALang);
  const speakerBMeta = getLanguageMeta(speakerBLang);

  return (
    <div className="space-y-5">
      {/* Shared Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-200 pb-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="inline-flex items-center rounded-lg bg-neutral-100 p-1">
            <button
              type="button"
              onClick={() => setFormality("informal")}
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
              onClick={() => setFormality("formal")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                formality === "formal"
                  ? "bg-white text-neutral-900 shadow-xs"
                  : "text-neutral-600 hover:text-neutral-900"
              }`}
            >
              Formal / Polite
            </button>
          </div>

          <select
            aria-label="Iraqi dialect focus"
            value={iraqiDialect}
            onChange={(e) =>
              setIraqiDialect(e.target.value as IraqiDialectVariant)
            }
            className="h-9 rounded-lg border border-neutral-200 bg-white px-3 text-xs font-medium text-neutral-800"
          >
            <option value="auto">Iraqi Dialect: Auto</option>
            <option value="baghdadi">Iraqi Dialect: Baghdadi</option>
            <option value="southern">Iraqi Dialect: Southern</option>
            <option value="moslawi">Iraqi Dialect: Moslawi</option>
          </select>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoSpeak}
              onChange={(e) => setAutoSpeak(e.target.checked)}
              className="w-4 h-4 rounded accent-teal-700"
            />
            <span>Auto-speak translation</span>
          </label>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="h-9 px-3 rounded-lg border border-neutral-200 bg-white text-xs font-medium text-neutral-600 hover:text-red-700 inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Chat</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800 flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Two-Speaker Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Speaker A */}
        <div className="rounded-xl border border-neutral-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-neutral-500">
              Speaker A
            </span>
            <select
              aria-label="Speaker A language"
              value={speakerALang}
              onChange={(e) => setSpeakerALang(e.target.value as LanguageCode)}
              className="h-9 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-semibold text-neutral-900"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nameEn} ({l.nameNative})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void toggleSpeakerMic("A")}
              disabled={
                processingSpeaker !== null ||
                (recordingSpeaker !== null && recordingSpeaker !== "A")
              }
              className={`h-11 px-4 rounded-lg text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                recordingSpeaker === "A"
                  ? "bg-red-600 text-white hover:bg-red-700"
                  : "bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-45"
              }`}
            >
              {processingSpeaker === "A" ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Translating...</span>
                </>
              ) : recordingSpeaker === "A" ? (
                <>
                  <Square className="w-4 h-4 fill-current" />
                  <span>Finish Speaking</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" />
                  <span>Speak ({speakerAMeta.nameEn})</span>
                </>
              )}
            </button>

            <div className="flex-1 flex items-center gap-1.5">
              <input
                type="text"
                dir={speakerAMeta.dir}
                value={speakerAText}
                onChange={(e) => setSpeakerAText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && speakerAText.trim()) {
                    void processTurn("A", speakerAText);
                  }
                }}
                placeholder={`Type in ${speakerAMeta.nameEn}...`}
                className="w-full h-11 rounded-lg border border-neutral-200 px-3 text-sm text-neutral-900 font-arabic focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
              />
              <button
                type="button"
                aria-label="Send Speaker A message"
                disabled={!speakerAText.trim() || processingSpeaker !== null}
                onClick={() => void processTurn("A", speakerAText)}
                className="h-11 w-11 inline-flex items-center justify-center rounded-lg border border-neutral-200 text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Speaker B */}
        <div className="rounded-xl border border-neutral-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-neutral-500">
              Speaker B
            </span>
            <select
              aria-label="Speaker B language"
              value={speakerBLang}
              onChange={(e) => setSpeakerBLang(e.target.value as LanguageCode)}
              className="h-9 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-semibold text-neutral-900"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nameEn} ({l.nameNative})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void toggleSpeakerMic("B")}
              disabled={
                processingSpeaker !== null ||
                (recordingSpeaker !== null && recordingSpeaker !== "B")
              }
              className={`h-11 px-4 rounded-lg text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                recordingSpeaker === "B"
                  ? "bg-red-600 text-white hover:bg-red-700"
                  : "bg-neutral-900 text-white hover:bg-neutral-800 disabled:opacity-45"
              }`}
            >
              {processingSpeaker === "B" ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Translating...</span>
                </>
              ) : recordingSpeaker === "B" ? (
                <>
                  <Square className="w-4 h-4 fill-current" />
                  <span>Finish Speaking</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" />
                  <span>Speak ({speakerBMeta.nameEn})</span>
                </>
              )}
            </button>

            <div className="flex-1 flex items-center gap-1.5">
              <input
                type="text"
                dir={speakerBMeta.dir}
                value={speakerBText}
                onChange={(e) => setSpeakerBText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && speakerBText.trim()) {
                    void processTurn("B", speakerBText);
                  }
                }}
                placeholder={`Type in ${speakerBMeta.nameEn}...`}
                className="w-full h-11 rounded-lg border border-neutral-200 px-3 text-sm text-neutral-900 font-arabic focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
              />
              <button
                type="button"
                aria-label="Send Speaker B message"
                disabled={!speakerBText.trim() || processingSpeaker !== null}
                onClick={() => void processTurn("B", speakerBText)}
                className="h-11 w-11 inline-flex items-center justify-center rounded-lg border border-neutral-200 text-neutral-700 hover:bg-neutral-50 disabled:opacity-40 shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Conversation Timeline */}
      <section className="rounded-xl border border-neutral-200 bg-white min-h-[280px] flex flex-col">
        <div className="px-4 py-3 border-b border-neutral-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-neutral-900">
            Bilingual Conversation Feed
          </h3>
          <span className="text-xs text-neutral-500">
            {speakerAMeta.nameEn} ↔ {speakerBMeta.nameEn}
          </span>
        </div>

        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4">
            <p className="text-sm font-medium text-neutral-800">
              Start a face-to-face bilingual conversation
            </p>
            <p className="text-xs text-neutral-500 mt-1 max-w-md">
              Tap Speak for Speaker A or Speaker B to translate dialect speech
              accurately and read the translated reply aloud.
            </p>
          </div>
        ) : (
          <div className="p-4 space-y-4">
            {messages.map((msg) => {
              const srcMeta = getLanguageMeta(msg.sourceLang);
              const tgtMeta = getLanguageMeta(msg.targetLang);
              const isA = msg.speaker === "A";
              const isSaved = msg.savedRecordId
                ? savedIdsSet.has(msg.savedRecordId)
                : false;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    isA ? "items-start" : "items-end"
                  }`}
                >
                  <div
                    className={`w-full max-w-2xl rounded-xl border p-4 space-y-2 ${
                      isA
                        ? "border-neutral-200 bg-neutral-50/70"
                        : "border-teal-200/80 bg-teal-50/30"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
                      <span>
                        Speaker {msg.speaker} · {srcMeta.nameEn} →{" "}
                        {tgtMeta.nameEn}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            void speakText(
                              msg.translatedText,
                              msg.targetLang,
                              msg.id
                            )
                          }
                          disabled={playingMsgId === msg.id}
                          aria-label="Play spoken translation"
                          className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-white text-neutral-600"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(
                              msg.translatedText
                            );
                            setCopiedMsgId(msg.id);
                            setTimeout(() => setCopiedMsgId(null), 1500);
                          }}
                          aria-label="Copy translation"
                          className="h-7 w-7 inline-flex items-center justify-center rounded hover:bg-white text-neutral-600"
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="w-3.5 h-3.5 text-teal-700" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {msg.savedRecordId && (
                          <button
                            type="button"
                            onClick={() =>
                              onToggleSavedById(msg.savedRecordId!)
                            }
                            aria-label="Save phrase"
                            className={`h-7 w-7 inline-flex items-center justify-center rounded hover:bg-white ${
                              isSaved ? "text-teal-700" : "text-neutral-600"
                            }`}
                          >
                            <Bookmark
                              className={`w-3.5 h-3.5 ${
                                isSaved ? "fill-current" : ""
                              }`}
                            />
                          </button>
                        )}
                      </div>
                    </div>

                    <p
                      dir={srcMeta.dir}
                      className="text-sm text-neutral-600 font-arabic"
                    >
                      {msg.sourceText}
                    </p>
                    <p
                      dir={tgtMeta.dir}
                      className="text-lg font-medium text-neutral-900 font-arabic"
                    >
                      {msg.translatedText}
                    </p>
                    {msg.transliteration && (
                      <p className="text-xs text-neutral-500">
                        {msg.transliteration}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
