"use client";

import { useState } from "react";
import type { AlternativeDTO } from "@/lib/types";
import { Spinner } from "./ui";

export default function AlternativesRow({
  alternatives,
  onPick,
  busy,
  showDoctor = false,
}: {
  alternatives: AlternativeDTO[];
  onPick: (alt: AlternativeDTO) => void;
  busy: boolean;
  showDoctor?: boolean;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  if (alternatives.length === 0) return null;

  return (
    <div className="bubble-in">
      <p className="mb-1.5 text-[13px] text-slate">Nearest free slots:</p>
      <div className="flex flex-wrap gap-2">
        {alternatives.map((alt) => {
          const key = `${alt.doctorSlug}-${alt.dateStr}-${alt.timeLabel}`;
          const isPicked = picked === key;
          return (
            <button
              key={key}
              type="button"
              disabled={busy}
              onClick={() => {
                setPicked(key);
                onPick(alt);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-primary/50 bg-white px-3.5 py-1.5 text-sm font-medium text-primary-deep transition-colors hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy && isPicked && <Spinner size={14} />}
              <span className="tabular-nums">
                {alt.dateShort} {alt.timeLabel}
              </span>
              {showDoctor && <span className="text-slate">· {alt.doctorName}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
