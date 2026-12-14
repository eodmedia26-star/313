import "dotenv/config";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Request, type Response } from "express";
import { WebSocketServer, type WebSocket } from "ws";
import {
  GoogleGenAI,
  Modality,
  ThinkingLevel,
  Type,
  type LiveServerMessage,
} from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

const VALID_LANGUAGES = new Set(["ar-IQ", "ckb", "kmr", "fa"]);

const LANGUAGE_LABELS: Record<string, string> = {
  "ar-IQ": "Iraqi Arabic (العربية باللهجة العراقية)",
  ckb: "Kurdish Sorani (کوردی سۆرانی — Arabic script)",
  kmr: "Kurdish Kurmanji (Kurmancî — Latin Hawar script)",
  fa: "Persian / Farsi (فارسی)",
};

const DIALECT_INSTRUCTIONS: Record<string, string> = {
  auto: "Use natural everyday Iraqi Arabic (recognizing Baghdadi, Southern/Basrawi, and Moslawi expressions appropriately).",
  baghdadi: "Prefer natural Baghdadi Iraqi Arabic phrasing and vocabulary.",
  southern: "Prefer natural Southern Iraqi (Basrawi/Mesopotamian) Arabic phrasing and vocabulary.",
  moslawi: "Prefer natural Moslawi / Northern Iraqi Arabic phrasing and vocabulary.",
};

function getApiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new Error(
      "GEMINI_API_KEY is missing. Add it in the Settings > Secrets panel."
    );
  }
  return key;
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Dedicated v1beta client required for Live API (BidiGenerateContent) and Gemini 3.8 TTS
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes("GEMINI_API_KEY is missing")) {
    return { status: 500, message: raw };
  }
  if (raw.includes("PERMISSION_DENIED") || raw.includes("403")) {
    return {
      status: 403,
      message:
        "Gemini API permission denied. Please check your GEMINI_API_KEY in Settings > Secrets.",
    };
  }
  if (raw.includes("API_KEY_INVALID") || raw.includes("400")) {
    return {
      status: 400,
      message: `Invalid request or API key: ${raw}`,
    };
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    return {
      status: 429,
      message:
        "Rate limit or quota reached. Please wait a moment and try again.",
    };
  }
  return { status: 500, message: raw || "Translation service error." };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "15mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post("/api/translate", async (req: Request, res: Response) => {
    try {
      getApiKey();
      const {
        text,
        sourceLang = "auto",
        targetLang,
        formality = "informal",
        iraqiDialect = "auto",
      } = req.body ?? {};

      if (typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Please enter text to translate." });
        return;
      }
      if (text.length > 5000) {
        res
          .status(400)
          .json({ error: "Input text exceeds the 5,000 character limit." });
        return;
      }
      if (typeof targetLang !== "string" || !VALID_LANGUAGES.has(targetLang)) {
        res.status(400).json({ error: "Invalid target language selected." });
        return;
      }
      if (
        sourceLang !== "auto" &&
        (typeof sourceLang !== "string" || !VALID_LANGUAGES.has(sourceLang))
      ) {
        res.status(400).json({ error: "Invalid source language selected." });
        return;
      }

      const formalityInstruction =
        formality === "formal"
          ? "Use polite, respectful, and formal register natural to educated native speakers of the target language (while keeping Iraqi Arabic genuinely Iraqi rather than stiff Classical Arabic unless formal terminology demands it)."
          : "Use warm, everyday, natural spoken register that native speakers actually say in daily life, shops, travel, and conversation.";

      const dialectHint =
        DIALECT_INSTRUCTIONS[iraqiDialect] ?? DIALECT_INSTRUCTIONS.auto;

      const systemInstruction = `You are a master linguist and native-level translator specializing in:
1. Iraqi Arabic (ar-IQ): Baghdadi, Southern Iraqi (Basrawi), and Moslawi / Northern Iraqi dialects.
2. Kurdish Sorani (ckb): Central Kurdish written in Sorani Arabic-based script (ئ، پ، چ، ژ، ڤ، گ، ڵ، ڕ، ۆ، ێ، ی).
3. Kurdish Kurmanji (kmr): Northern Kurdish written in Latin Hawar script (ç, ê, î, ş, û).
4. Persian / Farsi (fa): Contemporary Iranian Persian.

CRITICAL LINGUISTIC RULES:
- Treat Iraqi Arabic as a distinct spoken dialect, NEVER converting colloquial Iraqi into Modern Standard Arabic (MSA/Fusha) when translating INTO Iraqi Arabic.
- Understand Iraqi slang, idioms, spelling variations (e.g., شكد/شگد، هسه/هسة، باچر/باجر، وين، شكو ماكو، ما عليه، دير بالك، عيني تدلل، هواية، صيرفة، ما أفتهم عليك), typos, and informal chat spelling.
- Translate intended meaning and cultural nuance, NEVER literal word-for-word translation.
- Strictly distinguish Kurdish Sorani (Arabic script) from Kurdish Kurmanji (Latin Hawar script) and from Persian/Farsi. Never mix Sorani and Kurmanji scripts or vocabulary.
- Preserve all proper names, numbers, dates, cities/landmarks (e.g. Baghdad/بغداد, Erbil/أربيل/هەولێر/Hewlêr, Basra/البصرة, Mosul/الموصل, Sulaymaniyah, Tehran), and currencies (e.g. IQD/دينار عراقي, USD, Toman).
- ${formalityInstruction}
- ${dialectHint}
- If a phrase has multiple valid meanings (e.g., masculine vs. feminine addressing, or regional variation, or literal vs. idiomatic), include 1-3 helpful entries in "alternatives".
- If the input is severely ambiguous, incomplete, heavily misspelled beyond clear recovery, or contains mixed/unclear fragments where accuracy cannot be guaranteed, set "uncertain" to true and explain clearly in "uncertaintyReason". Otherwise set "uncertain" to false.
- Provide a concise Latin phonetic "transliteration" of the primaryTranslation so travelers or bilingual speakers can read it aloud easily.
- Provide a brief "culturalNote" only when there is a meaningful idiom, hospitality nuance, or dialect distinction worth noting (otherwise empty string).`;

      const sourceDescription =
        sourceLang === "auto"
          ? "Auto-detect the input language among ar-IQ, ckb, kmr, or fa."
          : `The input language is ${LANGUAGE_LABELS[sourceLang]} (code: ${sourceLang}).`;

      const prompt = `${sourceDescription}
Target language: ${LANGUAGE_LABELS[targetLang]} (code: ${targetLang}).
Requested register: ${formality}.

Text to translate:
"""
${text.trim()}
"""`;

      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: prompt,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedLanguage: {
                type: Type.STRING,
                description: "Detected source language code: ar-IQ, ckb, kmr, or fa.",
              },
              detectedLanguageConfidence: {
                type: Type.STRING,
                description: "Confidence level: high, medium, or low.",
              },
              detectedDialectNote: {
                type: Type.STRING,
                description:
                  "Optional note on Iraqi regional dialect (e.g. Baghdadi, Southern, Moslawi) or Kurdish script detected.",
              },
              primaryTranslation: {
                type: Type.STRING,
                description: "Natural, native-sounding translation in the target language and script.",
              },
              transliteration: {
                type: Type.STRING,
                description: "Easy-to-read Latin phonetic pronunciation of the primary translation.",
              },
              alternatives: {
                type: Type.ARRAY,
                description: "Alternative translations for multiple meanings, gender forms, or registers.",
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    nuance: { type: Type.STRING },
                    register: { type: Type.STRING },
                  },
                  required: ["text", "nuance", "register"],
                },
              },
              culturalNote: {
                type: Type.STRING,
                description: "Brief note explaining slang, cultural hospitality, or idiom meaning.",
              },
              uncertain: {
                type: Type.BOOLEAN,
                description: "True if input ambiguity prevents high-certainty translation.",
              },
              uncertaintyReason: {
                type: Type.STRING,
                description: "Clear explanation when uncertain is true; otherwise empty.",
              },
            },
            required: [
              "detectedLanguage",
              "detectedLanguageConfidence",
              "primaryTranslation",
              "alternatives",
              "uncertain",
            ],
          },
        },
      });

      const rawJson = (response.text ?? "{}").trim();
      const parsed = JSON.parse(rawJson);

      if (!VALID_LANGUAGES.has(parsed.detectedLanguage)) {
        parsed.detectedLanguage = sourceLang === "auto" ? "ar-IQ" : sourceLang;
      }

      res.json(parsed);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post("/api/transcribe", async (req: Request, res: Response) => {
    try {
      getApiKey();
      const { audioBase64, mimeType = "audio/webm", languageHint = "auto" } =
        req.body ?? {};

      if (typeof audioBase64 !== "string" || !audioBase64.trim()) {
        res.status(400).json({ error: "No audio data provided." });
        return;
      }

      const hintText =
        languageHint !== "auto" && LANGUAGE_LABELS[languageHint]
          ? `The speaker is likely speaking ${LANGUAGE_LABELS[languageHint]}.`
          : "The speaker may be speaking Iraqi Arabic, Kurdish Sorani, Kurdish Kurmanji, or Persian/Farsi.";

      const response = await ai.models.generateContent({
        model: "gemini-3.5-transcribe",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            {
              text: `${hintText} Transcribe the speech verbatim in its original language and native script. Keep Iraqi Arabic words exactly as spoken in Iraqi dialect (do not rewrite into Modern Standard Arabic). Return only the transcribed text with punctuation, no commentary.`,
            },
          ],
        },
      });

      const transcript = (response.text ?? "").trim();
      res.json({ transcript });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post("/api/tts", async (req: Request, res: Response) => {
    try {
      getApiKey();
      const { text, language = "ar-IQ", voiceName = "Kore" } = req.body ?? {};

      if (typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "No text provided for speech synthesis." });
        return;
      }

      const langLabel = LANGUAGE_LABELS[language] ?? "natural spoken language";
      const response = await liveAi.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: text.trim(),
                speechMetadata: {
                  style: `Clear, warm, natural native pronunciation in ${langLabel}`,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: typeof voiceName === "string" && voiceName ? voiceName : "Kore",
              },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: "No audio returned by speech synthesizer." });
        return;
      }

      res.json({ audioBase64: base64Audio, mimeType: "audio/wav" });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV === "production") {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);

  // WebSocket bridge for real-time speech-to-speech translation (gemini-4-live-translate)
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    try {
      const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
      if (pathname === "/ws/live-translate") {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit("connection", ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", (clientWs: WebSocket) => {
    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let closedByClient = false;

    const sendSafe = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const cleanupSession = () => {
      if (session) {
        try {
          session.close();
        } catch {
          // Ignore already closed session
        }
        session = null;
      }
    };

    clientWs.on("message", async (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString());

        if (msg.type === "start") {
          getApiKey();
          cleanupSession();

          const targetLanguageCode =
            typeof msg.targetLanguageCode === "string" && msg.targetLanguageCode
              ? msg.targetLanguageCode
              : "ar";
          const voiceName =
            typeof msg.voiceName === "string" && msg.voiceName
              ? msg.voiceName
              : "";
          const echoTargetLanguage = Boolean(msg.echoTargetLanguage);

          const liveConfig: Parameters<typeof liveAi.live.connect>[0]["config"] = {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            translationConfig: {
              targetLanguageCode,
              echoTargetLanguage,
            },
          };

          if (voiceName) {
            liveConfig.speechConfig = {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            };
          }

          session = await liveAi.live.connect({
            model: "gemini-4-live-translate",
            config: liveConfig,
            callbacks: {
              onopen: () => {
                if (!closedByClient) {
                  sendSafe({ type: "ready" });
                }
              },
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;
                if (content?.inputTranscription?.text) {
                  sendSafe({
                    type: "inputTranscript",
                    text: content.inputTranscription.text,
                  });
                }
                if (content?.outputTranscription?.text) {
                  sendSafe({
                    type: "outputTranscript",
                    text: content.outputTranscription.text,
                  });
                }
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendSafe({
                      type: "audio",
                      data: part.inlineData.data,
                    });
                  }
                }
                if (content?.interrupted) {
                  sendSafe({ type: "interrupted" });
                }
                if (content?.turnComplete) {
                  sendSafe({ type: "turnComplete" });
                }
              },
              onerror: (err: unknown) => {
                const formatted = formatGeminiError(err);
                sendSafe({ type: "error", message: formatted.message });
              },
              onclose: (event: { code?: number; reason?: string }) => {
                if (!closedByClient) {
                  sendSafe({
                    type: "closed",
                    code: event?.code,
                    reason: event?.reason || "Live translation session ended.",
                  });
                }
              },
            },
          });
          return;
        }

        if (msg.type === "audio" && typeof msg.data === "string" && session) {
          session.sendRealtimeInput({
            audio: { data: msg.data, mimeType: "audio/pcm;rate=16000" },
          });
          return;
        }

        if (msg.type === "stop") {
          closedByClient = true;
          cleanupSession();
          sendSafe({ type: "stopped" });
        }
      } catch (err) {
        const formatted = formatGeminiError(err);
        sendSafe({ type: "error", message: formatted.message });
      }
    });

    clientWs.on("close", () => {
      closedByClient = true;
      cleanupSession();
    });
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Dijla Translate server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
