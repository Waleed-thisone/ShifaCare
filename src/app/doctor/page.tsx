"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck, Clock, Loader2 } from "lucide-react";
import type { AppointmentDTO, UserDTO } from "@/lib/types";
import { ApiError, doctorAppointments, me, roleHome } from "@/lib/api";
import AppHeader from "@/components/AppHeader";
import { Skeleton, StatusChip } from "@/components/ui";

export default function DoctorPage() {
  const router = useRouter();
  const [session, setSession] = useState<{
    user: UserDTO;
    clinicDateShort: string;
    clinicDateLabel: string;
  } | null>(null);
  const [appointments, setAppointments] = useState<AppointmentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    me()
      .then((res) => {
        if (res.user.role !== "DOCTOR") {
          router.replace(roleHome(res.user.role));
          return;
        }
        setSession(res);
        doctorAppointments()
          .then((r) => setAppointments(r.appointments))
          .catch((e) =>
            setError(e instanceof ApiError ? e.message : "Connection problem. Please retry."),
          )
          .finally(() => setLoading(false));
      })
      .catch((e) => {
        if (!(e instanceof ApiError) || e.status !== 401) router.replace("/login");
      });
  }, [router]);

  if (!session) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-surface">
        <Loader2 className="animate-spin text-primary" size={28} aria-label="Loading" />
      </main>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <AppHeader
        user={session.user}
        clinicDateShort={session.clinicDateShort}
        clinicDateLabel={session.clinicDateLabel}
      />
      <main className="mx-auto w-full max-w-[800px] flex-1 px-4 py-5 sm:px-5">
        <h1 className="text-xl font-semibold text-ink">Your upcoming appointments</h1>
        <p className="mt-1 text-sm text-slate">{session.user.name}</p>

        <div className="mt-4 space-y-3">
          {loading ? (
            <>
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-20 w-full" />
            </>
          ) : error ? (
            <div role="alert" className="rounded-2xl bg-[#fde0ec]/70 px-4 py-3 text-sm text-ink">
              {error}
            </div>
          ) : appointments.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-hairline bg-white px-4 py-10 text-center">
              <CalendarCheck size={32} strokeWidth={1.5} className="text-primary" aria-hidden />
              <p className="text-sm text-slate">No upcoming appointments.</p>
            </div>
          ) : (
            appointments.map((appt) => (
              <article
                key={appt.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-hairline bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(11,46,53,.05),0_4px_16px_rgba(11,46,53,.05)]"
              >
                <p className="font-semibold text-ink">{appt.patientName ?? "Patient"}</p>
                <span className="text-sm text-charcoal">{appt.dateLabel}</span>
                <span className="inline-flex items-center gap-1 font-semibold text-ink tabular-nums">
                  <Clock size={15} className="text-primary" aria-hidden />
                  {appt.timeLabel}
                </span>
                {appt.forChild && <span className="text-[13px] text-slate">for child</span>}
                <span className="ml-auto">
                  <StatusChip status={appt.status} />
                </span>
              </article>
            ))
          )}
        </div>
      </main>
    </div>
  );
}
