"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Recorder,
  SOURCE_LABELS,
  SystemAudioUnavailableError,
  canCaptureSystemAudio,
  type AudioSource,
} from "@/lib/recorder";

type Status = "idle" | "recording" | "transcribing";

type Clip = {
  blob: Blob;
  name: string;
  seconds?: number;
  origin: "upload" | AudioSource;
};

type Result = {
  text: string;
  model: string;
  elapsedMs: number;
};

const SOURCES: AudioSource[] = ["mic", "system", "both"];

function formatDuration(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function formatSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(0)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function Home() {
  const [source, setSource] = useState<AudioSource>("mic");
  const [status, setStatus] = useState<Status>("idle");
  const [clip, setClip] = useState<Clip | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [timestamps, setTimestamps] = useState(false);
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [copied, setCopied] = useState(false);

  const recorderRef = useRef<Recorder | null>(null);
  const clipUrlRef = useRef<string | null>(null);
  const [clipUrl, setClipUrl] = useState<string | null>(null);

  // Only known after hydration; assume supported on the server so the buttons do not flicker.
  const systemAudioSupported = useSyncExternalStore(
    () => () => {},
    canCaptureSystemAudio,
    () => true,
  );

  useEffect(() => {
    if (status !== "recording") return;
    const started = Date.now();
    const timer = setInterval(() => setElapsed((Date.now() - started) / 1000), 200);
    return () => clearInterval(timer);
  }, [status]);

  const attachClip = useCallback((next: Clip | null) => {
    if (clipUrlRef.current) URL.revokeObjectURL(clipUrlRef.current);
    clipUrlRef.current = next ? URL.createObjectURL(next.blob) : null;
    setClipUrl(clipUrlRef.current);
    setClip(next);
    setResult(null);
  }, []);

  useEffect(
    () => () => {
      if (clipUrlRef.current) URL.revokeObjectURL(clipUrlRef.current);
    },
    [],
  );

  const stopRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    setStatus("idle");
    setLevel(0);
    if (!recorder) return;

    const recording = await recorder.stop();
    if (!recording) {
      setError("Nothing was captured — no audio reached the recorder.");
      return;
    }
    attachClip({
      blob: recording.blob,
      name: `recording-${new Date().toISOString().slice(11, 19).replace(/:/g, "-")}.wav`,
      seconds: recording.seconds,
      origin: source,
    });
  }, [attachClip, source]);

  const startRecording = useCallback(async () => {
    setError(null);
    setResult(null);
    setElapsed(0);

    const recorder = new Recorder({
      onLevel: setLevel,
      // Fires when the user hits Chrome's "Stop sharing" bar.
      onSourceEnded: () => void stopRecording(),
    });

    try {
      await recorder.start(source);
      recorderRef.current = recorder;
      setStatus("recording");
    } catch (err) {
      if (err instanceof SystemAudioUnavailableError) setError(err.message);
      else if (err instanceof DOMException && err.name === "NotAllowedError")
        setError("Permission denied. Allow access to the microphone or the shared tab to record.");
      else setError(err instanceof Error ? err.message : "Could not start recording.");
      setStatus("idle");
    }
  }, [source, stopRecording]);

  const onFile = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    attachClip({ blob: file, name: file.name, origin: "upload" });
  };

  const transcribe = async () => {
    if (!clip) return;
    setStatus("transcribing");
    setError(null);
    setResult(null);

    try {
      const body = new FormData();
      body.append("audio", new File([clip.blob], clip.name, { type: clip.blob.type }));
      body.append("timestamps", String(timestamps));

      const response = await fetch("/api/transcribe", { method: "POST", body });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Transcription failed.");
      setResult(payload as Result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transcription failed.");
    } finally {
      setStatus("idle");
    }
  };

  const copyTranscript = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const busy = status === "transcribing";

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-5 py-10 sm:py-14">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Transcribe</h1>
        <p className="text-sm text-muted">
          Speech to text with the Gemini API — upload a file, record your mic, or capture system
          and tab audio.
        </p>
      </header>

      {/* Record */}
      <section className="rounded-xl border border-edge bg-panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-medium">Record</h2>
          <div className="flex flex-wrap gap-1 rounded-lg border border-edge p-1">
            {SOURCES.map((option) => {
              const disabled =
                status !== "idle" || (option !== "mic" && !systemAudioSupported);
              return (
                <button
                  key={option}
                  type="button"
                  disabled={disabled}
                  onClick={() => setSource(option)}
                  title={
                    option !== "mic" && !systemAudioSupported
                      ? "This browser cannot capture system or tab audio."
                      : undefined
                  }
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                    source === option
                      ? "bg-accent text-white"
                      : "text-muted hover:text-foreground"
                  }`}
                >
                  {SOURCE_LABELS[option]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex items-center gap-4">
          <button
            type="button"
            disabled={busy}
            onClick={() => (status === "recording" ? stopRecording() : startRecording())}
            className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40 ${
              status === "recording"
                ? "bg-red-600 text-white"
                : "bg-accent text-white hover:opacity-90"
            }`}
            aria-label={status === "recording" ? "Stop recording" : "Start recording"}
          >
            {status === "recording" ? (
              <span className="block h-4 w-4 rounded-[3px] bg-white" />
            ) : (
              <span className="block h-5 w-5 rounded-full bg-white" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            {status === "recording" ? (
              <>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-lg tabular-nums">{formatDuration(elapsed)}</span>
                  <span className="text-xs text-muted">recording {SOURCE_LABELS[source].toLowerCase()}</span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-edge">
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-100"
                    style={{ width: `${Math.round(level * 100)}%` }}
                  />
                </div>
              </>
            ) : (
              <p className="text-xs text-muted">
                {source === "mic"
                  ? "Captured at 16 kHz mono WAV."
                  : "Chrome or Edge: pick a tab and tick “Share tab audio”. On macOS, whole-screen audio is not available — share a tab."}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Upload */}
      <section className="rounded-xl border border-edge bg-panel p-5">
        <h2 className="text-sm font-medium">Upload</h2>
        <label
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            onFile(event.dataTransfer.files[0]);
          }}
          className="mt-3 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-edge px-4 py-8 text-center transition hover:border-accent"
        >
          <input
            type="file"
            accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.opus,.flac,.aiff"
            className="hidden"
            disabled={status !== "idle"}
            onChange={(event) => onFile(event.target.files?.[0])}
          />
          <span className="text-sm">Drop an audio file or click to browse</span>
          <span className="text-xs text-muted">WAV, MP3, M4A/AAC, OGG, FLAC, AIFF · up to 100 MB</span>
        </label>
      </section>

      {/* Selected clip */}
      {clip && (
        <section className="rounded-xl border border-edge bg-panel p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{clip.name}</p>
              <p className="text-xs text-muted">
                {clip.origin === "upload" ? "Uploaded file" : SOURCE_LABELS[clip.origin]} ·{" "}
                {formatSize(clip.blob.size)}
                {clip.seconds ? ` · ${formatDuration(clip.seconds)}` : ""}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => attachClip(null)}
                disabled={busy}
                className="rounded-lg border border-edge px-3 py-2 text-xs text-muted transition hover:text-foreground disabled:opacity-40"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={transcribe}
                disabled={busy}
                className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-50"
              >
                {busy ? "Transcribing…" : "Transcribe"}
              </button>
            </div>
          </div>

          {clipUrl && <audio controls src={clipUrl} className="mt-4 w-full" />}

          <label className="mt-4 flex w-fit items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={timestamps}
              disabled={busy}
              onChange={(event) => setTimestamps(event.target.checked)}
              className="accent-[var(--accent)]"
            />
            Include [mm:ss] timestamps
          </label>
        </section>
      )}

      {error && (
        <p className="rounded-xl border border-red-500/40 bg-red-500/5 p-4 text-sm text-red-500">
          {error}
        </p>
      )}

      {result && (
        <section className="rounded-xl border border-edge bg-panel p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-medium">Transcript</h2>
            <div className="flex items-center gap-3">
              <span className="text-xs text-muted">
                {result.model} · {(result.elapsedMs / 1000).toFixed(1)}s
              </span>
              <button
                type="button"
                onClick={copyTranscript}
                className="rounded-lg border border-edge px-3 py-1.5 text-xs transition hover:border-accent"
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-7">{result.text}</p>
        </section>
      )}
    </main>
  );
}
