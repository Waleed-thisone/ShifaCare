"use client";

import { CalendarCheck, Clock, RefreshCw } from "lucide-react";
import type { AppointmentDTO } from "@/lib/types";
import { Button, Chip, Skeleton, Spinner, StatusChip, doctorColor, doctorTint, initials } from "./ui";

export default function AppointmentsPanel({
  appointments,
  loading,
  onRefresh,
  onReschedule,
  onCancel,
}: {
  appointments: AppointmentDTO[];
  loading: boolean;
  onRefresh: () => void;
  onReschedule: (appt: AppointmentDTO) => void;
  onCancel: (appt: AppointmentDTO) => void;
}) {
  return (
    <section aria-label="My appointments" className="flex min-h-0 flex-col">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold text-ink">My appointments</h2>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh appointments"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate transition-colors hover:bg-white hover:text-primary-deep focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
        >
          {loading ? <Spinner size={16} /> : <RefreshCw size={16} aria-hidden />}
        </button>
      </div>

      <div className="chat-scroll min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
        {loading && appointments.length === 0 ? (
          <>
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-32 w-full" />
          </>
        ) : appointments.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-hairline bg-white px-4 py-10 text-center">
            <CalendarCheck size={32} strokeWidth={1.5} className="text-primary" aria-hidden />
            <p className="text-sm text-slate">
              No upcoming appointments. Ask the assistant to book one.
            </p>
          </div>
        ) : (
          appointments.map((appt) => (
            <article
              key={appt.id}
              className="bubble-in rounded-2xl border border-hairline bg-white p-4 shadow-[0_1px_2px_rgba(11,46,53,.05),0_4px_16px_rgba(11,46,53,.05)]"
              style={{ borderLeft: `4px solid ${doctorColor(appt.doctorSlug)}` }}
            >
              <div className="flex items-start gap-3">
                <div
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
                  style={{ background: doctorTint(appt.doctorSlug), color: doctorColor(appt.doctorSlug) }}
                  aria-hidden
                >
                  {initials(appt.doctorName)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-ink">{appt.doctorName}</p>
                  <p className="text-[13px] text-slate">
                    {appt.speciality}
                    {appt.forChild ? " · for your child" : ""}
                  </p>
                </div>
                <StatusChip status={appt.status} />
              </div>

              <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-sm text-charcoal">{appt.dateLabel}</span>
                <span className="inline-flex items-center gap-1 text-lg font-semibold text-ink tabular-nums">
                  <Clock size={16} className="text-primary" aria-hidden />
                  {appt.timeLabel}
                </span>
                {appt.lastChange?.action === "RESCHEDULED" && (
                  <Chip bg="#dcecfa" color="#1d4e79">
                    Rescheduled
                  </Chip>
                )}
              </div>
              {appt.lastChange && (
                <p className="mt-1 text-xs text-muted">{appt.lastChange.label}</p>
              )}

              <div className="mt-3 flex gap-2">
                <Button variant="secondary" className="min-h-9 flex-1 text-[13px]" onClick={() => onReschedule(appt)}>
                  Reschedule
                </Button>
                <Button variant="ghost" className="min-h-9 flex-1 text-[13px] text-error hover:bg-[#fde0ec]/60" onClick={() => onCancel(appt)}>
                  Cancel
                </Button>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
