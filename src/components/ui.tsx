"use client";

// Shared UI primitives themed to DESIGN.md (Tailwind path — see report re HeroUI gate).
import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

export const DOCTOR_COLORS: Record<string, string> = {
  nadia: "#0d9488",
  kashif: "#7c3aed",
  amna: "#d97706",
};

export const DOCTOR_TINTS: Record<string, string> = {
  nadia: "#ccfbf1",
  kashif: "#e6e0f5",
  amna: "#ffe8d4",
};

export function doctorColor(slug: string): string {
  return DOCTOR_COLORS[slug] ?? "#0d9488";
}

export function doctorTint(slug: string): string {
  return DOCTOR_TINTS[slug] ?? "#ccfbf1";
}

/** "Dr. Nadia Rehman" -> "NR" */
export function initials(name: string): string {
  const parts = name.replace(/^Dr\.\s*/i, "").trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <Loader2 size={size} className="animate-spin" aria-hidden />;
}

type BtnVariant = "primary" | "secondary" | "ghost" | "danger-outline";

const BTN_STYLES: Record<BtnVariant, string> = {
  primary:
    "bg-primary text-white hover:bg-primary-pressed disabled:bg-primary/50",
  secondary:
    "bg-white text-ink border border-hairline hover:bg-surface-soft disabled:opacity-50",
  ghost: "bg-transparent text-slate hover:bg-surface disabled:opacity-50",
  "danger-outline":
    "bg-white text-error border border-error/40 hover:bg-[#fde0ec]/60 disabled:opacity-50",
};

export function Button({
  variant = "primary",
  loading = false,
  className = "",
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: BtnVariant;
  loading?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed ${BTN_STYLES[variant]} ${className}`}
      {...rest}
    >
      {loading ? <Spinner size={16} /> : null}
      {children}
    </button>
  );
}

export function Chip({
  children,
  bg,
  color,
  title,
  className = "",
}: {
  children: ReactNode;
  bg: string;
  color: string;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${className}`}
      style={{ background: bg, color }}
    >
      {children}
    </span>
  );
}

export function StatusChip({ status }: { status: "BOOKED" | "CANCELLED" }) {
  return status === "BOOKED" ? (
    <Chip bg="#d9f3e1" color="#0f6b2a">
      Booked
    </Chip>
  ) : (
    <Chip bg="#fde0ec" color="#b4232a">
      Cancelled
    </Chip>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-hairline-soft ${className}`} aria-hidden />;
}
