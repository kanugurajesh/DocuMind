"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";

const inputClass = "field";
const labelClass = "mb-1.5 block font-semibold";

export function LocalSignInForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    const result = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });

    if (result?.error) {
      setError(
        result.code?.startsWith("rate_limited")
          ? "Too many sign-in attempts. Wait 15 minutes, then try again."
          : "That email and password don't match an account.",
      );
      setSubmitting(false);
      return;
    }

    router.push("/dashboard");
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <p
          className="enter rounded-lg bg-destructive-tint px-4 py-3 text-destructive"
          role="alert"
        >
          {error}
        </p>
      )}
      <div>
        <label htmlFor="email" className={labelClass}>
          Email
        </label>
        <input
          id="email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="password" className={labelClass}>
          Password
        </label>
        <input
          id="password"
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />
      </div>
      <Button type="submit" disabled={submitting} size="lg" className="w-full">
        {submitting ? "Signing in…" : "Sign in"}
      </Button>
      <p className="text-center text-muted-foreground">
        Don&apos;t have an account?{" "}
        <Link href="/sign-up" className="link font-semibold text-foreground">
          Sign up
        </Link>
      </p>
    </form>
  );
}
