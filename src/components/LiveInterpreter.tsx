import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Mic,
  Radio,
  Square,
  Trash2,
} from "lucide-react";
import {
  LIVE_VOICE_PRESETS,
  SUPPORTED_LANGUAGES,
  getLanguageMeta,
  type LanguageCode,
} from "../types/translator";
import {
  Pcm24kPlayer,
  downsampleTo16k,
  float32ToPcm16Base64,
} from "../utils/audio";

interface LiveTurn {
  id: string;
  inputTranscript: string;
  outputTranscript: string;
  targetLang: LanguageCode;
  timestamp: number;
}

type ConnectionStatus = "idle" | "connecting" | "live" | "error";

export const LiveInterpreter: React.FC = () => {
  const [targetLang, setTargetLang] = useState<LanguageCode>("ar-IQ");
  const [voiceName, setVoiceName] = useState<string>("");
  const [echoTargetLanguage, setEchoTargetLanguage] = useState<boolean>(false);

  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState<number>(0);

  const [activeInput, setActiveInput] = useState<string>("");
  const [activeOutput, setActiveOutput] = useState<string>("");
  const [turns, setTurns] = useState<LiveTurn[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Refs for audio/WebSocket callbacks to avoid stale closures
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const playerRef = useRef<Pcm24kPlayer | null>(null);
  const isLiveRef = useRef<boolean>(false);

  const activeInputRef = useRef<string>("");
  const activeOutputRef = useRef<string>("");
  const targetLangRef = useRef<LanguageCode>(targetLang);

  useEffect(() => {
    targetLangRef.current = targetLang;
  }, [targetLang]);

  const stopSession = async () => {
    isLiveRef.current = false;

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "stop" }));
        }
        wsRef.current.close();
      } catch {
        // Ignore close errors
      }
      wsRef.current = null;
    }

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      try {
        await inputCtxRef.current.close();
      } catch {
        // Ignore close errors
      }
      inputCtxRef.current = null;
    }

    if (playerRef.current) {
      await playerRef.current.close();
      playerRef.current = null;
    }

    // Commit any remaining buffered turn
    const remainingIn = activeInputRef.current.trim();
    const remainingOut = activeOutputRef.current.trim();
    if (remainingIn || remainingOut) {
      setTurns((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          inputTranscript: remainingIn,
          outputTranscript: remainingOut,
          targetLang: targetLangRef.current,
          timestamp: Date.now(),
        },
        ...prev,
      ]);
      activeInputRef.current = "";
      activeOutputRef.current = "";
      setActiveInput("");
      setActiveOutput("");
    }

    setMicLevel(0);
    setStatus("idle");
  };

  useEffect(() => {
    return () => {
      void stopSession();
    };
  }, []);

  const startSession = async () => {
    await stopSession();
    setErrorMsg(null);
    setStatus("connecting");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      if (inputCtx.state === "suspended") {
        await inputCtx.resume();
      }
      inputCtxRef.current = inputCtx;

      const player = new Pcm24kPlayer();
      await player.ensureRunning();
      playerRef.current = player;

      const targetMeta = getLanguageMeta(targetLang);
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live-translate`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: "start",
            targetLanguageCode: targetMeta.liveCode,
            voiceName,
            echoTargetLanguage,
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);

          if (msg.type === "ready") {
            isLiveRef.current = true;
            setStatus("live");

            const source = inputCtx.createMediaStreamSource(stream);
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            processor.onaudioprocess = (e) => {
              if (
                !isLiveRef.current ||
                !wsRef.current ||
                wsRef.current.readyState !== WebSocket.OPEN
              ) {
                return;
              }
              const rawChannel = e.inputBuffer.getChannelData(0);

              // Calculate live RMS audio meter
              let sumSq = 0;
              for (let i = 0; i < rawChannel.length; i++) {
                sumSq += rawChannel[i] * rawChannel[i];
              }
              const rms = Math.sqrt(sumSq / rawChannel.length);
              setMicLevel(Math.min(100, Math.round(rms * 360)));

              const pcm16k = downsampleTo16k(rawChannel, inputCtx.sampleRate);
              const base64 = float32ToPcm16Base64(pcm16k);
              wsRef.current.send(JSON.stringify({ type: "audio", data: base64 }));
            };

            source.connect(processor);
            processor.connect(inputCtx.destination);
            return;
          }

          if (msg.type === "inputTranscript" && msg.text) {
            activeInputRef.current = `${activeInputRef.current} ${msg.text}`.trim();
            setActiveInput(activeInputRef.current);
            return;
          }

          if (msg.type === "outputTranscript" && msg.text) {
            activeOutputRef.current = `${activeOutputRef.current} ${msg.text}`.trim();
            setActiveOutput(activeOutputRef.current);
            return;
          }

          if (msg.type === "audio" && msg.data) {
            playerRef.current?.enqueueBase64(msg.data);
            return;
          }

          if (msg.type === "interrupted") {
            playerRef.current?.interrupt();
            return;
          }

          if (msg.type === "turnComplete") {
            const committedIn = activeInputRef.current.trim();
            const committedOut = activeOutputRef.current.trim();
            if (committedIn || committedOut) {
              setTurns((prev) => [
                {
                  id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  inputTranscript: committedIn,
                  outputTranscript: committedOut,
                  targetLang: targetLangRef.current,
                  timestamp: Date.now(),
                },
                ...prev,
              ]);
            }
            activeInputRef.current = "";
            activeOutputRef.current = "";
            setActiveInput("");
            setActiveOutput("");
            return;
          }

          if (msg.type === "error") {
            setErrorMsg(msg.message || "Live translation encountered an error.");
            setStatus("error");
            void stopSession();
            return;
          }

          if (msg.type === "closed") {
            if (isLiveRef.current) {
              setErrorMsg(msg.reason || "Live session closed unexpectedly.");
              void stopSession();
            }
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        setErrorMsg("WebSocket connection error. Please try starting again.");
        setStatus("error");
        void stopSession();
      };

      ws.onclose = () => {
        if (isLiveRef.current) {
          void stopSession();
        }
      };
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not access microphone for live speech translation."
      );
      setStatus("error");
      await stopSession();
    }
  };

  const targetMeta = getLanguageMeta(targetLang);

  const handleCopyTurn = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Interpreter Controls */}
      <section className="rounded-xl border border-neutral-200 bg-white p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-neutral-900">
              Real-Time Speech-to-Speech Interpreter
            </h2>
            <p className="text-sm text-neutral-600 max-w-2xl">
              Speak naturally in your language and hear instant spoken translation
              in the target language with live dual-channel transcription.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {status === "live" || status === "connecting" ? (
              <button
                type="button"
                onClick={() => void stopSession()}
                className="h-11 px-5 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Stop Interpreter</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startSession()}
                className="h-11 px-5 rounded-lg bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Mic className="w-4 h-4" />
                <span>Start Live Interpreter</span>
              </button>
            )}
          </div>
        </div>

        {/* Settings Row */}
        <div className="mt-5 pt-5 border-t border-neutral-100 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="live-target-lang"
              className="block text-xs font-medium text-neutral-600 mb-1.5"
            >
              Translate Spoken Audio Into
            </label>
            <select
              id="live-target-lang"
              disabled={status === "live" || status === "connecting"}
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value as LanguageCode)}
              className="w-full h-10 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-medium text-neutral-900 disabled:bg-neutral-50 disabled:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nameEn} ({lang.nameNative})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="live-voice-preset"
              className="block text-xs font-medium text-neutral-600 mb-1.5"
            >
              Interpreter Voice
            </label>
            <select
              id="live-voice-preset"
              disabled={status === "live" || status === "connecting"}
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value)}
              className="w-full h-10 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-medium text-neutral-900 disabled:bg-neutral-50 disabled:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            >
              {LIVE_VOICE_PRESETS.map((v) => (
                <option key={v.id || "mirror"} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col justify-end">
            <label className="flex items-center gap-2.5 h-10 px-3 rounded-lg border border-neutral-200 bg-neutral-50/50 cursor-pointer select-none">
              <input
                type="checkbox"
                disabled={status === "live" || status === "connecting"}
                checked={echoTargetLanguage}
                onChange={(e) => setEchoTargetLanguage(e.target.checked)}
                className="w-4 h-4 rounded accent-teal-700"
              />
              <span className="text-xs font-medium text-neutral-700">
                Echo speech already in target language
              </span>
            </label>
          </div>
        </div>

        {/* Real-time Audio Level & Connection State */}
        <div className="mt-4 pt-4 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-xs font-medium">
            {status === "live" ? (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-600" />
                <span className="text-emerald-800">
                  Live Streaming · Listening at 16kHz · Outputting 24kHz audio
                </span>
              </>
            ) : status === "connecting" ? (
              <>
                <Radio className="w-4 h-4 text-amber-600 animate-pulse" />
                <span className="text-amber-800">
                  Connecting live interpreter session...
                </span>
              </>
            ) : (
              <span className="text-neutral-500">
                Ready · Stop current session to change target language or voice
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-56">
            <span className="text-xs text-neutral-500 whitespace-nowrap">
              Mic Input
            </span>
            <div className="flex-1 h-2 bg-neutral-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-teal-700 transition-transform duration-75 origin-left"
                style={{
                  transform: `scaleX(${Math.max(0.02, micLevel / 100)})`,
                }}
              />
            </div>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {/* Live Streaming Dual Transcript Window */}
      {(status === "live" || activeInput || activeOutput) && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            <div className="text-xs font-medium text-neutral-500 mb-2">
              Spoken Input (Live Transcript)
            </div>
            <p
              dir="auto"
              className="text-base leading-relaxed text-neutral-900 font-arabic min-h-[56px]"
            >
              {activeInput || "Listening for speech..."}
            </p>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            <div className="text-xs font-medium text-teal-800 mb-2">
              Translated Output ({targetMeta.nameEn})
            </div>
            <p
              dir={targetMeta.dir}
              className="text-base leading-relaxed font-medium text-neutral-900 font-arabic min-h-[56px]"
            >
              {activeOutput || "Waiting for translation..."}
            </p>
          </div>
        </section>
      )}

      {/* Completed Live Turns Log */}
      <section className="rounded-xl border border-neutral-200 bg-white">
        <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-200">
          <h3 className="text-sm font-semibold text-neutral-900">
            Session Transcripts
          </h3>
          {turns.length > 0 && (
            <button
              type="button"
              onClick={() => setTurns([])}
              className="h-8 px-2.5 rounded-md text-xs font-medium text-neutral-600 hover:bg-neutral-100 hover:text-red-700 inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {turns.length === 0 ? (
          <div className="py-12 px-4 text-center">
            <p className="text-sm font-medium text-neutral-700">
              No live turns recorded yet
            </p>
            <p className="text-xs text-neutral-500 mt-1 max-w-md mx-auto">
              Start the live interpreter and speak naturally. Each completed
              sentence and its spoken translation will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100">
            {turns.map((turn) => {
              const turnMeta = getLanguageMeta(turn.targetLang);
              const time = new Date(turn.timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              });

              return (
                <div key={turn.id} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
                    <span>
                      Translated to {turnMeta.nameEn} ·{" "}
                      <span className="font-mono-tabular">{time}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyTurn(turn.id, turn.outputTranscript)
                      }
                      className="h-7 px-2 rounded text-xs font-medium text-neutral-600 hover:bg-neutral-100 inline-flex items-center gap-1"
                    >
                      {copiedId === turn.id ? (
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

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <p
                      dir="auto"
                      className="text-sm text-neutral-700 font-arabic"
                    >
                      {turn.inputTranscript || "—"}
                    </p>
                    <p
                      dir={turnMeta.dir}
                      className="text-base font-medium text-neutral-900 font-arabic"
                    >
                      {turn.outputTranscript || "—"}
                    </p>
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
