"use client";

import { ArrowRight, CheckCircle2, Clock, XCircle } from "lucide-react";
import type { CardDTO } from "@/lib/types";
import { Button, Chip } from "./ui";

export default function ConfirmCard({
  card,
  onConfirm,
  onDecline,
  busy,
  interactive,
  busyAction,
}: {
  card: CardDTO;
  onConfirm: () => void;
  onDecline: () => void;
  busy: boolean;
  interactive: boolean;
  /** Which button was clicked, so only it shows the spinner. */
  busyAction?: "confirm" | "decline" | null;
}) {
  const live = interactive && card.state === "pending";

  return (
    <div
      className="bubble-in w-full max-w-[420px] overflow-hidden rounded-2xl border-[1.5px] border-primary bg-white shadow-[0_1px_2px_rgba(11,46,53,.05),0_4px_16px_rgba(11,46,53,.05)]"
      aria-label={card.title}
    >
      <div className="flex items-center justify-between gap-2 bg-[#f8f5e8] px-4 py-2.5">
        <p className="text-sm font-semibold text-ink">{card.title}</p>
        {card.state === "confirmed" && (
          <Chip bg="#d9f3e1" color="#0f6b2a">
            <CheckCircle2 size={13} aria-hidden /> Confirmed
          </Chip>
        )}
        {card.state === "declined" && (
          <Chip bg="#eceee9" color="#5b6b65">
            <XCircle size={13} aria-hidden /> Declined
          </Chip>
        )}
        {(card.state === "expired" || card.state === "failed") && (
          <Chip bg="#ffe8d4" color="#9a4a00">
            <Clock size={13} aria-hidden /> {card.state === "expired" ? "Expired" : "Not available"}
          </Chip>
        )}
      </div>

      <dl className="space-y-1.5 px-4 py-3">
        {card.lines.map((line, i) => (
          <div key={i} className="flex items-baseline gap-2 text-sm">
            <dt className="w-20 shrink-0 text-slate">{line.label}</dt>
            <dd className="flex items-center gap-1.5 font-medium break-words text-ink">
              {line.label.toLowerCase() === "to" && (
                <ArrowRight size={14} className="shrink-0 text-primary" aria-hidden />
              )}
              <span className="tabular-nums">{line.value}</span>
            </dd>
          </div>
        ))}
        {card.note && <p className="pt-1 text-[13px] text-slate">{card.note}</p>}
      </dl>

      <div className="border-t border-hairline-soft px-4 py-3">
        {live ? (
          <>
            <div className="flex gap-2">
              <Button
                className="min-h-11 flex-1"
                loading={busy && busyAction === "confirm"}
                disabled={busy}
                onClick={onConfirm}
              >
                {card.confirmLabel}
              </Button>
              <Button
                variant="ghost"
                className="min-h-11"
                loading={busy && busyAction === "decline"}
                disabled={busy}
                onClick={onDecline}
              >
                {card.cancelLabel}
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted">Valid for 10 minutes</p>
          </>
        ) : card.state === "declined" ? (
          <p className="text-sm text-slate">Nothing was changed.</p>
        ) : card.state === "confirmed" ? (
          <p className="text-sm text-slate">All set — this is saved.</p>
        ) : card.state === "expired" ? (
          <p className="text-sm text-slate">
            This request expired. Please use the newest card or ask again.
          </p>
        ) : card.state === "failed" ? (
          <p className="text-sm text-slate">That slot is no longer available.</p>
        ) : (
          <p className="text-sm text-slate">Superseded by a newer request above.</p>
        )}
      </div>
    </div>
  );
}
