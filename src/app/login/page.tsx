"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CalendarDays, Eye, EyeOff, HeartPulse } from "lucide-react";
import { ApiError, health, login, roleHome } from "@/lib/api";
import { Button, Chip } from "@/components/ui";

const DEMO_ACCOUNTS = [
  { label: "Reception", email: "reception@shifacare.example" },
  { label: "Bilal", email: "bilal@shifacare.example" },
  { label: "Usama", email: "usama@shifacare.example" },
  { label: "Rabia", email: "rabia@shifacare.example" },
  { label: "Hira", email: "hira@shifacare.example" },
];

/** "2026-12-15" -> "Tue 15 Dec 2026" (parsed as plain parts, no timezone games). */
function formatClinicDate(dateStr: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return null;
  const [, y, mo, d] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${weekdays[date.getUTCDay()]} ${Number(d)} ${months[Number(mo) - 1]} ${y}`;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clinicDate, setClinicDate] = useState<string | null>(null);

  useEffect(() => {
    health()
      .then((h) => setClinicDate(formatClinicDate(h.clinicDate)))
      .catch(() => {
        // Warm-up ping only; the chip just stays hidden if it fails.
      });
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await login(email.trim().toLowerCase(), password);
      router.replace(roleHome(res.user.role));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Connection problem. Please retry.",
      );
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-col bg-surface">
      <div className="bg-[#0b2e35] px-4 pt-10 pb-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-white">
          <HeartPulse size={30} strokeWidth={1.75} />
        </div>
        <h1 className="mt-4 text-[28px] leading-tight font-semibold text-white">
          ShifaCare Family Clinic
        </h1>
        <p className="mt-1 text-[15px] text-[#a7c4bc]">AI Clinic Booking Assistant</p>
        {clinicDate && (
          <div className="mt-4">
            <Chip bg="#134e4a" color="#ccfbf1">
              <CalendarDays size={13} aria-hidden />
              Clinic date: {clinicDate}
            </Chip>
          </div>
        )}
      </div>

      <div className="mx-auto -mt-10 w-full max-w-md px-4 pb-10">
        <form
          onSubmit={onSubmit}
          className="rounded-[20px] border border-hairline bg-white p-6 shadow-[0_8px_32px_rgba(11,46,53,.12)]"
        >
          <h2 className="text-lg font-semibold text-ink">Log in</h2>

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg bg-[#fde0ec]/70 px-3.5 py-2.5 text-sm text-ink"
            >
              <AlertCircle size={17} className="mt-0.5 shrink-0 text-error" aria-hidden />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-4">
            <label htmlFor="email" className="mb-1 block text-sm font-medium text-charcoal">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@shifacare.example"
              className="min-h-11 w-full rounded-lg border border-hairline bg-white px-3.5 py-2.5 text-[15px] text-ink placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-primary/30 focus:outline-none"
            />
          </div>

          <div className="mt-4">
            <label htmlFor="password" className="mb-1 block text-sm font-medium text-charcoal">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password"
                className="min-h-11 w-full rounded-lg border border-hairline bg-white px-3.5 py-2.5 pr-11 text-[15px] text-ink placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-primary/30 focus:outline-none"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate hover:text-primary-deep focus-visible:outline-2 focus-visible:outline-primary"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <Button type="submit" loading={submitting} className="mt-5 min-h-11 w-full">
            Log in
          </Button>

          <div className="mt-6 rounded-lg bg-[#dcecfa]/60 px-4 py-3">
            <p className="text-[13px] font-semibold text-charcoal">Demo accounts</p>
            <p className="mt-0.5 text-[13px] text-slate">
              Tap a name to fill the form. Password for all:{" "}
              <span className="font-mono font-medium text-ink">Demo123!</span>
            </p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  onClick={() => {
                    setEmail(acct.email);
                    setPassword("Demo123!");
                    setError(null);
                  }}
                  className="rounded-full border border-hairline bg-white px-3 py-1.5 text-[13px] font-medium text-charcoal transition-colors hover:border-primary/50 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {acct.label}
                </button>
              ))}
            </div>
          </div>
        </form>
      </div>
    </main>
  );
}
