import { GoogleGenAI, FileState, createPartFromUri, type Part } from "@google/genai";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 300;

const MODEL = "gemini-2.5-flash";

/** Above this, the Files API is used instead of an inline payload. */
const INLINE_LIMIT_BYTES = 15 * 1024 * 1024;
const MAX_BYTES = 100 * 1024 * 1024;

/** MIME types the Gemini API accepts for audio. */
const SUPPORTED_MIME_TYPES = [
  "audio/wav",
  "audio/mpeg",
  "audio/mp3",
  "audio/aiff",
  "audio/aac",
  "audio/ogg",
  "audio/flac",
];

/** Browsers and OSes label the same formats inconsistently; normalise to what Gemini expects. */
const MIME_ALIASES: Record<string, string> = {
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/x-aiff": "audio/aiff",
  "audio/x-flac": "audio/flac",
  "audio/x-m4a": "audio/aac",
  "audio/m4a": "audio/aac",
  "audio/mp4": "audio/aac",
  "audio/x-aac": "audio/aac",
  "audio/opus": "audio/ogg",
  "audio/vorbis": "audio/ogg",
};

const EXTENSION_MIME_TYPES: Record<string, string> = {
  wav: "audio/wav",
  mp3: "audio/mp3",
  aiff: "audio/aiff",
  aif: "audio/aiff",
  aac: "audio/aac",
  m4a: "audio/aac",
  mp4: "audio/aac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
};

function resolveMimeType(file: File): string | null {
  const declared = file.type.split(";")[0].trim().toLowerCase();
  const normalised = MIME_ALIASES[declared] ?? declared;
  if (SUPPORTED_MIME_TYPES.includes(normalised)) return normalised;

  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIME_TYPES[extension] ?? null;
}

/** Gemini surfaces failures as a JSON blob in `error.message`; pull out the human-readable part. */
function readableError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.error?.message === "string") return parsed.error.message;
  } catch {
    // Not JSON — use the message as-is.
  }
  return raw || "Transcription failed.";
}

function buildPrompt(withTimestamps: boolean) {
  const base = [
    "You are a speech-to-text engine. Transcribe the spoken audio verbatim.",
    "Use correct punctuation, capitalisation and paragraph breaks.",
    "Do not summarise, translate, explain, or add commentary of your own.",
    "If several people speak, label them as Speaker 1, Speaker 2, and so on.",
    "If the audio contains no intelligible speech, reply with exactly: [no speech detected]",
  ];
  if (withTimestamps) {
    base.push("Begin each paragraph with its start time in [mm:ss] format.");
  }
  return base.join(" ");
}

async function toGeminiPart(ai: GoogleGenAI, file: File, mimeType: string): Promise<{ part: Part; fileName?: string }> {
  const bytes = Buffer.from(await file.arrayBuffer());

  if (bytes.byteLength <= INLINE_LIMIT_BYTES) {
    return { part: { inlineData: { mimeType, data: bytes.toString("base64") } } };
  }

  // Large audio goes through the Files API, which stores it for 48 hours.
  let uploaded = await ai.files.upload({
    file: new Blob([new Uint8Array(bytes)], { type: mimeType }),
    config: { mimeType },
  });

  while (uploaded.state === FileState.PROCESSING) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    uploaded = await ai.files.get({ name: uploaded.name! });
  }

  if (uploaded.state === FileState.FAILED || !uploaded.uri) {
    throw new Error("Gemini could not process the uploaded audio file.");
  }

  return {
    part: createPartFromUri(uploaded.uri, uploaded.mimeType ?? mimeType),
    fileName: uploaded.name,
  };
}

export async function POST(request: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY is not set. Add it to .env.local and restart the dev server." },
      { status: 500 },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected a multipart form upload." }, { status: 400 });
  }

  const file = formData.get("audio");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "No audio file was received." }, { status: 400 });
  }

  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `Audio is ${(file.size / 1024 / 1024).toFixed(1)} MB; the limit is 100 MB.` },
      { status: 413 },
    );
  }

  const mimeType = resolveMimeType(file);
  if (!mimeType) {
    return NextResponse.json(
      { error: `Unsupported audio format "${file.type || file.name}". Use WAV, MP3, AAC/M4A, OGG, FLAC or AIFF.` },
      { status: 415 },
    );
  }

  const withTimestamps = formData.get("timestamps") === "true";
  const ai = new GoogleGenAI({ apiKey });
  const startedAt = Date.now();
  let uploadedFileName: string | undefined;

  try {
    const { part, fileName } = await toGeminiPart(ai, file, mimeType);
    uploadedFileName = fileName;

    const response = await ai.models.generateContent({
      model: MODEL,
      contents: [{ role: "user", parts: [part, { text: buildPrompt(withTimestamps) }] }],
      config: {
        temperature: 0,
        // Transcription needs no reasoning budget; this keeps latency down.
        thinkingConfig: { thinkingBudget: 0 },
      },
    });

    const text = response.text?.trim();
    if (!text) {
      return NextResponse.json({ error: "Gemini returned an empty transcript." }, { status: 502 });
    }

    return NextResponse.json({
      text,
      model: MODEL,
      elapsedMs: Date.now() - startedAt,
      bytes: file.size,
    });
  } catch (error) {
    console.error("[transcribe]", error);
    return NextResponse.json({ error: readableError(error) }, { status: 502 });
  } finally {
    if (uploadedFileName) {
      await ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}
