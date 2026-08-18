"use client";

import { AudioLines, LoaderCircle, Lock, TriangleAlert } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error ?? "Could not sign in.");
      }

      // A full navigation so the proxy re-evaluates with the new cookie.
      const next = params.get("next");
      router.replace(next?.startsWith("/") ? next : "/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
      setPassword("");
      setPending(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      className="w-full max-w-sm rounded-2xl border border-edge bg-surface p-7 shadow-sm"
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="flex size-11 items-center justify-center rounded-full bg-accent-soft">
          <Lock className="size-5 text-accent" />
        </span>
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Private app</h1>
          <p className="mt-1 text-sm text-muted">Enter the password to continue.</p>
        </div>
      </div>

      <input
        type="password"
        value={password}
        autoFocus
        autoComplete="current-password"
        onChange={(event) => setPassword(event.target.value)}
        placeholder="Password"
        className="mt-6 w-full rounded-lg border border-edge bg-sunken px-3.5 py-2.5 text-sm outline-none transition placeholder:text-muted focus:border-accent"
      />

      {error && (
        <p className="mt-3 flex items-center gap-2 text-xs text-danger">
          <TriangleAlert className="size-3.5 shrink-0" />
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending || password.length === 0}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-40"
      >
        {pending && <LoaderCircle className="size-4 animate-spin" />}
        {pending ? "Checking…" : "Unlock"}
      </button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-5 py-16">
      <div className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <AudioLines className="size-5 text-accent" />
        Transcribe
      </div>
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
