"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function submitCredentials(identifier: string, password: string) {
    setError("");
    if (!identifier || !password) {
      setError("Enter your phone number or email and your password.");
      return;
    }

    setPending(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      });

      const text = await response.text();
      let result: { ok?: boolean; data?: { user?: { role?: string } }; error?: { message?: string } } | null = null;
      try {
        result = text ? JSON.parse(text) : null;
      } catch {
        result = null;
      }

      if (!response.ok || !result?.ok || !result.data?.user?.role) {
        throw new Error(result?.error?.message || "Sign in failed. Please check your details and try again.");
      }

      const destination = result.data.user.role === "staff" || result.data.user.role === "admin" ? "/staff" : "/dashboard";
      router.replace(destination);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const identifier = String(form.get("identifier") ?? "").trim();
    const password = String(form.get("password") ?? "");
    await submitCredentials(identifier, password);
  }

  async function handleDemoSignIn() {
    if (pending) return;
    setError("");
    setPending(true);
    try {
      const response = await fetch("/api/auth/demo-login", { method: "POST" });
      const text = await response.text();
      let result: { ok?: boolean; data?: { user?: { role?: string } }; error?: { message?: string } } | null = null;
      try {
        result = text ? JSON.parse(text) : null;
      } catch {
        result = null;
      }
      if (!response.ok || !result?.ok || !result.data?.user?.role) {
        throw new Error(result?.error?.message || "Demo sign-in failed.");
      }
      const destination = result.data.user.role === "staff" || result.data.user.role === "admin" ? "/staff" : "/dashboard";
      router.replace(destination);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo sign-in failed. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card space-y-5 p-6 sm:p-8" noValidate>
      <div>
        <h1 className="text-2xl font-bold">Welcome back</h1>
        <p className="mt-1 text-sm text-ink-500">Sign in with your phone number or email address.</p>
      </div>

      <div>
        <label className="label" htmlFor="identifier">Phone number or email</label>
        <input
          className="input"
          id="identifier"
          name="identifier"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          disabled={pending}
          placeholder="076 123 456 or you@example.com"
        />
        <p className="mt-1 text-xs text-ink-500">
          Use the phone number or email you registered with. International numbers can include + or 00.
        </p>
      </div>

      <div>
        <div className="flex items-center justify-between gap-3">
          <label className="label mb-0" htmlFor="password">Password</label>
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            className="text-xs font-semibold text-brand-700 hover:underline focus:outline-none"
            aria-controls="password"
            aria-pressed={showPassword}
            disabled={pending}
          >
            {showPassword ? "Hide" : "Show"} password
          </button>
        </div>
        <input
          className="input mt-1"
          id="password"
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          disabled={pending}
        />
      </div>

      {error ? (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700" role="alert" aria-live="polite">
          {error}
        </p>
      ) : null}

      <button className="btn-primary w-full" type="submit" disabled={pending} aria-busy={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </button>

      <div className="space-y-3">
        <p className="text-center text-sm text-ink-500">
          New to MyNCRA? <Link href="/register" className="font-semibold text-brand-700 hover:underline">Create an account</Link>
        </p>
        {process.env.NODE_ENV !== "production" ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            <p className="font-semibold">Demo sign-in (local prototype)</p>
            <p className="mt-1">Sign in with the shared demo citizen account. Do not enter real identity data.</p>
            <button
              type="button"
              className="mt-2 text-left font-semibold text-amber-800 underline underline-offset-2"
              disabled={pending}
              onClick={handleDemoSignIn}
            >
              {pending ? "Signing in…" : "Sign in as demo citizen"}
            </button>
          </div>
        ) : null}
      </div>
    </form>
  );
}
