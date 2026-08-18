"use client";

import {
  AudioLines,
  FileText,
  Layers,
  LogOut,
  Mic,
  Monitor,
  Sparkles,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Waveform } from "@/components/waveform";
import {
  TranscriptPanel,
  TranscriptSkeleton,
  type TranscriptResult,
} from "@/components/transcript-panel";
import {
  Recorder,
  SOURCE_LABELS,
  SystemAudioUnavailableError,
  canCaptureSystemAudio,
  type AudioSource,
} from "@/lib/recorder";

type Status = "idle" | "recording" | "transcribing";
type Tab = "record" | "upload";

type Clip = {
  blob: Blob;
  name: string;
  seconds?: number;
  origin: "upload" | AudioSource;
};

const SOURCE_OPTIONS: { value: AudioSource; icon: typeof Mic; hint: string }[] = [
  { value: "mic", icon: Mic, hint: "Your microphone only." },
  {
    value: "system",
    icon: Monitor,
    hint: "Share a tab and tick “Share tab audio”. macOS cannot share whole-screen audio.",
  },
  { value: "both", icon: Layers, hint: "Mic and shared audio mixed — good for meeting notes." },
];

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

export function Studio({ locked }: { locked: boolean }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("record");
  const [source, setSource] = useState<AudioSource>("mic");
  const [status, setStatus] = useState<Status>("idle");
  const [clip, setClip] = useState<Clip | null>(null);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [result, setResult] = useState<TranscriptResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [timestamps, setTimestamps] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [dragging, setDragging] = useState(false);

  const recorderRef = useRef<Recorder | null>(null);
  const clipUrlRef = useRef<string | null>(null);
  // Written at audio rate, read once per animation frame — never in React state.
  const levelsRef = useRef<number[]>([]);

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
    levelsRef.current = [];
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
    levelsRef.current = [];

    const recorder = new Recorder({
      onLevel: (level) => {
        const levels = levelsRef.current;
        levels.push(level);
        if (levels.length > 256) levels.splice(0, levels.length - 256);
      },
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

  const onFile = useCallback(
    (file: File | undefined) => {
      if (!file) return;
      setError(null);
      attachClip({ blob: file, name: file.name, origin: "upload" });
    },
    [attachClip],
  );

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
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Transcription failed.");
      setResult(payload as TranscriptResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transcription failed.");
    } finally {
      setStatus("idle");
    }
  };

  const recording = status === "recording";
  const busy = status === "transcribing";
  const activeHint = SOURCE_OPTIONS.find((option) => option.value === source)!.hint;

  return (
    <main
      onDragOver={(event) => {
        event.preventDefault();
        if (!busy) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (busy) return;
        setTab("upload");
        onFile(event.dataTransfer.files[0]);
      }}
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-5 py-10 sm:py-16"
    >
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <AudioLines className="size-6 text-accent" />
            Transcribe
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            Upload audio, record your mic, or capture what your machine is playing.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full border border-edge bg-surface px-3 py-1.5 text-xs text-muted sm:flex">
            <Sparkles className="size-3.5 text-accent" />
            Gemini 2.5 Flash
          </span>
          {locked && (
            <button
              type="button"
              title="Sign out"
              aria-label="Sign out"
              onClick={async () => {
                await fetch("/api/login", { method: "DELETE" });
                router.replace("/login");
                router.refresh();
              }}
              className="rounded-full border border-edge bg-surface p-2 text-muted transition hover:border-accent hover:text-accent"
            >
              <LogOut className="size-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Capture studio */}
      <section className="overflow-hidden rounded-2xl border border-edge bg-surface shadow-sm">
        <div className="flex border-b border-edge">
          {(
            [
              { value: "record", label: "Record", icon: Mic },
              { value: "upload", label: "Upload", icon: Upload },
            ] as const
          ).map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              disabled={recording || busy}
              onClick={() => setTab(value)}
              className={`relative flex flex-1 items-center justify-center gap-2 px-4 py-3.5 text-sm font-medium transition disabled:opacity-40 ${
                tab === value ? "text-accent" : "text-muted hover:text-foreground"
              }`}
            >
              <Icon className="size-4" />
              {label}
              {tab === value && (
                <span className="absolute inset-x-0 -bottom-px h-0.5 bg-accent" />
              )}
            </button>
          ))}
        </div>

        {tab === "record" ? (
          <div className="min-h-[21rem] p-6">
            <div className="grid grid-cols-3 gap-2">
              {SOURCE_OPTIONS.map(({ value, icon: Icon }) => {
                const disabled = recording || busy || (value !== "mic" && !systemAudioSupported);
                return (
                  <button
                    key={value}
                    type="button"
                    disabled={disabled}
                    onClick={() => setSource(value)}
                    title={
                      value !== "mic" && !systemAudioSupported
                        ? "This browser cannot capture system or tab audio."
                        : undefined
                    }
                    className={`flex flex-col items-center gap-2 rounded-xl border px-3 py-3.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      source === value
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-edge text-muted hover:border-muted hover:text-foreground"
                    }`}
                  >
                    <Icon className="size-4" />
                    {SOURCE_LABELS[value]}
                  </button>
                );
              })}
            </div>

            {/* Meter display — always mounted so starting a recording never shifts the layout. */}
            <div className="mt-4 rounded-xl border border-edge bg-sunken px-4 pb-2 pt-3">
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={`font-mono text-2xl tabular-nums ${recording ? "" : "text-muted/60"}`}
                >
                  {formatDuration(recording ? elapsed : 0)}
                </span>
                <span className="text-xs font-medium text-muted">
                  {recording ? (
                    <span className="flex items-center gap-1.5 text-danger">
                      <span className="size-1.5 animate-pulse rounded-full bg-danger" />
                      REC · {SOURCE_LABELS[source].toLowerCase()}
                    </span>
                  ) : (
                    "Ready"
                  )}
                </span>
              </div>
              <Waveform levels={levelsRef} active={recording} />
            </div>

            <div className="mt-5 flex flex-col items-center gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => (recording ? stopRecording() : startRecording())}
                aria-label={recording ? "Stop recording" : "Start recording"}
                className={`relative flex size-16 shrink-0 items-center justify-center rounded-full text-white transition disabled:opacity-40 ${
                  recording
                    ? "pulse-ring bg-danger"
                    : "bg-accent shadow-lg shadow-accent/25 hover:scale-105 active:scale-95"
                }`}
              >
                {recording ? (
                  <span className="relative z-10 size-5 rounded-sm bg-white" />
                ) : (
                  <Mic className="relative z-10 size-6" />
                )}
              </button>
              <p className="max-w-sm text-center text-xs leading-5 text-muted">
                {recording ? "Tap to stop and transcribe." : activeHint}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex min-h-[21rem] flex-col p-6">
            <label
              className={`flex flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-12 text-center transition ${
                dragging ? "border-accent bg-accent-soft" : "border-edge hover:border-accent"
              }`}
            >
              <input
                type="file"
                accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.opus,.flac,.aiff"
                className="hidden"
                disabled={busy}
                onChange={(event) => onFile(event.target.files?.[0])}
              />
              <Upload className="size-6 text-accent" />
              <span className="text-sm font-medium">Drop an audio file, or click to browse</span>
              <span className="text-xs text-muted">
                WAV · MP3 · M4A/AAC · OGG · FLAC · AIFF — up to 100 MB
              </span>
            </label>
          </div>
        )}
      </section>

      {/* Ready to transcribe */}
      {clip && (
        <section className="rounded-2xl border border-edge bg-surface p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{clip.name}</p>
              <p className="mt-0.5 text-xs text-muted">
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
                aria-label="Discard audio"
                className="rounded-lg border border-edge p-2 text-muted transition hover:border-danger hover:text-danger disabled:opacity-40"
              >
                <Trash2 className="size-4" />
              </button>
              <button
                type="button"
                onClick={transcribe}
                disabled={busy}
                className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
              >
                {busy ? (
                  <>
                    <span className="size-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    Transcribing…
                  </>
                ) : (
                  <>
                    <Sparkles className="size-4" />
                    Transcribe
                  </>
                )}
              </button>
            </div>
          </div>

          {clipUrl && <audio controls src={clipUrl} className="mt-4 w-full" />}

          <label className="mt-4 flex w-fit cursor-pointer items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={timestamps}
              disabled={busy}
              onChange={(event) => setTimestamps(event.target.checked)}
              className="size-3.5 accent-[var(--accent)]"
            />
            Include [mm:ss] timestamps
          </label>
        </section>
      )}

      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger/5 p-4 text-sm text-danger">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <p>{error}</p>
        </div>
      )}

      {busy && <TranscriptSkeleton />}
      {result && !busy && <TranscriptPanel result={result} />}

      {!clip && !result && !busy && !error && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-edge px-6 py-14 text-center">
          <FileText className="size-5 text-muted" />
          <p className="text-sm font-medium">No transcript yet</p>
          <p className="max-w-xs text-xs leading-5 text-muted">
            Record or drop in a file, then hit Transcribe. You get punctuated text with speaker
            labels, ready to copy or download.
          </p>
        </div>
      )}
    </main>
  );
}
