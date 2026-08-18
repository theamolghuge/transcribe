"use client";

import { Check, Copy, Download, FileText } from "lucide-react";
import { useState } from "react";

export type TranscriptResult = {
  text: string;
  model: string;
  elapsedMs: number;
};

function stats(text: string) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return { words, minutes: Math.max(1, Math.round(words / 220)) };
}

export function TranscriptSkeleton() {
  return (
    <section className="rounded-2xl border border-edge bg-surface p-6">
      <div className="flex items-center gap-2 text-sm text-muted">
        <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
        Gemini is listening to your audio…
      </div>
      <div className="mt-5 space-y-3">
        {[100, 92, 97, 74, 88, 45].map((width, index) => (
          <div
            key={index}
            className="shimmer h-3 rounded-full bg-sunken"
            style={{ width: `${width}%` }}
          />
        ))}
      </div>
    </section>
  );
}

export function TranscriptPanel({ result }: { result: TranscriptResult }) {
  const [copied, setCopied] = useState(false);
  const { words, minutes } = stats(result.text);

  const copy = async () => {
    await navigator.clipboard.writeText(result.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([result.text], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `transcript-${new Date().toISOString().slice(0, 10)}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-edge bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-edge px-6 py-4">
        <div className="flex items-center gap-2">
          <FileText className="size-4 text-accent" />
          <h2 className="text-sm font-medium">Transcript</h2>
          <span className="text-xs text-muted">
            {words.toLocaleString()} words · ~{minutes} min read
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={download}
            className="flex items-center gap-1.5 rounded-lg border border-edge px-3 py-1.5 text-xs font-medium transition hover:border-accent hover:text-accent"
          >
            <Download className="size-3.5" />
            .txt
          </button>
          <button
            type="button"
            onClick={copy}
            className="flex items-center gap-1.5 rounded-lg border border-edge px-3 py-1.5 text-xs font-medium transition hover:border-accent hover:text-accent"
          >
            {copied ? <Check className="size-3.5 text-accent" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </header>

      <p className="max-h-[32rem] overflow-y-auto whitespace-pre-wrap px-6 py-5 text-[0.9375rem] leading-7">
        {result.text}
      </p>

      <footer className="border-t border-edge bg-sunken px-6 py-3 text-xs text-muted">
        {result.model} · transcribed in {(result.elapsedMs / 1000).toFixed(1)}s
      </footer>
    </section>
  );
}
