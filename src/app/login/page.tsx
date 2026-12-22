"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  LogOut,
  MailCheck,
  ShieldCheck,
} from "lucide-react";
import { useAppState } from "@/components/providers/AppStateProvider";

type AuthMode = "sign-in" | "sign-up";

export default function LoginPage() {
  const router = useRouter();
  const { auth, refreshState, signOut } = useAppState();
  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [verifyingCallback, setVerifyingCallback] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Complete Neon Auth OAuth / email-verification callback handoff when verifier is in URL
  useEffect(() => {
    const url = new URL(window.location.href);
    const verifier = url.searchParams.get("neon_auth_session_verifier");
    if (!verifier) return;

    setVerifyingCallback(true);
    setError(null);
    fetch(
      `/api/auth/get-session?neon_auth_session_verifier=${encodeURIComponent(verifier)}`,
      { method: "GET", credentials: "include" }
    )
      .then(async (res) => {
        if (!res.ok) {
          throw new Error("Could not complete sign-in verification.");
        }
        url.searchParams.delete("neon_auth_session_verifier");
        window.history.replaceState({}, "", url.pathname + url.search);
        await refreshState();
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : "Sign-in verification failed."
        );
      })
      .finally(() => {
        setVerifyingCallback(false);
      });
  }, [refreshState]);

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const callbackURL = `${window.location.origin}/login`;
      const res = await fetch("/api/auth/sign-in/social", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ provider: "google", callbackURL }),
      });
      const data = (await res.json()) as {
        url?: string;
        redirect?: boolean;
        message?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.url) {
        throw new Error(
          data.message ??
            data.error?.message ??
            "Google sign-in is unavailable. Check Neon Auth console settings."
        );
      }
      window.location.href = data.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      const endpoint =
        mode === "sign-in"
          ? "/api/auth/sign-in/email"
          : "/api/auth/sign-up/email";
      const payload =
        mode === "sign-in"
          ? { email: email.trim(), password }
          : {
              name: name.trim() || email.split("@")[0] || "Coordinator",
              email: email.trim(),
              password,
              callbackURL: `${window.location.origin}/login`,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        message?: string;
        error?: { message?: string } | string;
        user?: { emailVerified?: boolean };
      };

      if (!res.ok) {
        const errText =
          typeof data.error === "string"
            ? data.error
            : data.error?.message ?? data.message ?? "Authentication failed.";
        throw new Error(errText);
      }

      await refreshState();

      if (mode === "sign-up") {
        setMessage(
          "Account created! Check your inbox to verify your email address. Standard accounts have read-only viewer access; verified coordinator emails unlock editing."
        );
      } else if (data.user && data.user.emailVerified === false) {
        setMessage(
          "Signed in as a viewer. Verify your email address if your account is an authorized coordinator."
        );
      } else {
        router.push("/");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.user?.email) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/auth/send-verification-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email: auth.user.email,
          callbackURL: `${window.location.origin}/login`,
        }),
      });
      if (!res.ok) {
        throw new Error("Could not send verification email. Please retry.");
      }
      setMessage(
        `Verification email sent to ${auth.user.email}. Check your inbox and spam folder.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to send verification email."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-6">
      <div className="mb-5">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Timetable
        </Link>
      </div>

      <section className="rounded-xl border border-[#e6e3dd] bg-white p-6 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0b192c] text-white">
            <ShieldCheck className="h-5 w-5 text-blue-400" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              Sign In to ClassRescue
            </h1>
            <p className="text-xs text-slate-500">
              Anyone can create a free viewer account. Verified coordinator emails
              unlock editing and history.
            </p>
          </div>
        </div>

        {verifyingCallback && (
          <div className="mt-5 flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-xs text-blue-800">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Completing sign-in verification…
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
        )}

        {message && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800"
          >
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
              aria-hidden="true"
            />
            <span>{message}</span>
          </div>
        )}

        {/* Already authenticated state */}
        {auth.authenticated && auth.user ? (
          <div className="mt-5 space-y-4">
            {auth.isCoordinator ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
                <p className="font-semibold">Coordinator access active</p>
                <p className="mt-1">
                  Signed in as <span className="font-medium">{auth.user.email}</span>{" "}
                  (verified).
                </p>
                <Link
                  href="/rescue"
                  className="mt-3 inline-flex rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800"
                >
                  Open AI Rescue
                </Link>
              </div>
            ) : !auth.emailVerified ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                <div className="flex items-center gap-2 font-semibold">
                  <MailCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Email verification required</span>
                </div>
                <p className="mt-1">
                  Signed in as <span className="font-medium">{auth.user.email}</span>,
                  but this email is not yet verified. Verify it to unlock coordinator
                  permissions.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleResendVerification()}
                  className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  Resend verification email
                </button>
              </div>
            ) : (
              <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-xs text-blue-900">
                <p className="font-semibold">Viewer account active (read-only)</p>
                <p className="mt-1">
                  Signed in as <span className="font-medium">{auth.user.email}</span>.
                  You can view the live timetable and student notices, while editing,
                  disruptions, proposals, and history require a verified coordinator
                  email.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link
                    href="/timetable"
                    className="inline-flex rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    View Timetable
                  </Link>
                  <Link
                    href="/notices"
                    className="inline-flex rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100"
                  >
                    View Notices
                  </Link>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void signOut()}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#d4d0c8] bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-stone-50 cursor-pointer"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {/* Google Sign-In */}
            <button
              type="button"
              disabled={busy || verifyingCallback}
              onClick={() => void handleGoogleSignIn()}
              className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-[#d4d0c8] bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-stone-50 disabled:opacity-50 cursor-pointer"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              Continue with Google
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[#e6e3dd]" />
              <span className="mx-3 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                or email
              </span>
              <div className="flex-grow border-t border-[#e6e3dd]" />
            </div>

            {/* Mode tabs */}
            <div className="grid grid-cols-2 rounded-lg border border-[#e6e3dd] bg-[#f4f2ee] p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setMode("sign-in");
                  setError(null);
                  setMessage(null);
                }}
                className={`rounded-md py-1.5 cursor-pointer transition-colors ${
                  mode === "sign-in"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("sign-up");
                  setError(null);
                  setMessage(null);
                }}
                className={`rounded-md py-1.5 cursor-pointer transition-colors ${
                  mode === "sign-up"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Create Account
              </button>
            </div>

            <form onSubmit={handleEmailSubmit} className="space-y-3">
              {mode === "sign-up" && (
                <div>
                  <label
                    htmlFor="login-name"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Name
                  </label>
                  <input
                    id="login-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#d4d0c8] bg-[#faf9f6] px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    placeholder="Coordinator Name"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-medium text-slate-700"
                >
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#d4d0c8] bg-[#faf9f6] px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  placeholder="coordinator@college.edu"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-slate-700"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete={
                    mode === "sign-in" ? "current-password" : "new-password"
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#d4d0c8] bg-[#faf9f6] px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  placeholder="At least 8 characters"
                />
              </div>

              <button
                type="submit"
                disabled={busy || verifyingCallback}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {busy && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                {mode === "sign-in" ? "Sign In" : "Create Account"}
              </button>
            </form>
          </div>
        )}
      </section>
    </div>
  );
}
