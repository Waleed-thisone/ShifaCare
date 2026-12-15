"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  CalendarPlus,
  CalendarX,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import type { AppointmentDTO, DoctorDTO, HistoryEntry, UserDTO } from "@/lib/types";
import {
  ApiError,
  me,
  receptionAppointments,
  receptionHistory,
  resetDemo,
  roleHome,
} from "@/lib/api";
import AppHeader from "@/components/AppHeader";
import { Button, Chip, Skeleton, Spinner, StatusChip, doctorColor, doctorTint } from "@/components/ui";

const HISTORY_ICON = {
  BOOKED: CalendarPlus,
  RESCHEDULED: CalendarClock,
  CANCELLED: CalendarX,
} as const;

function minuteLabel(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export default function ReceptionPage() {
  const router = useRouter();
  const [session, setSession] = useState<{
    user: UserDTO;
    clinicDateShort: string;
    clinicDateLabel: string;
  } | null>(null);
  const [appointments, setAppointments] = useState<AppointmentDTO[]>([]);
  const [doctors, setDoctors] = useState<DoctorDTO[]>([]);
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doctorFilter, setDoctorFilter] = useState<string>("all");
  const [dateFilter, setDateFilter] = useState<string>("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());
  const prevRef = useRef<Map<string, string>>(new Map());
  const firstLoadRef = useRef(true);

  const fetchAll = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const [apptRes, histRes] = await Promise.all([
        receptionAppointments(),
        receptionHistory(),
      ]);
      const next = new Map(
        apptRes.appointments.map((a) => [a.id, `${a.startAtIso}|${a.status}`]),
      );
      if (!firstLoadRef.current) {
        const changed = new Set<string>();
        for (const [id, sig] of next) {
          if (prevRef.current.get(id) !== sig) changed.add(id);
        }
        if (changed.size > 0) {
          setFlashIds(changed);
          setTimeout(() => setFlashIds(new Set()), 1700);
        }
      }
      firstLoadRef.current = false;
      prevRef.current = next;
      setAppointments(apptRes.appointments);
      setDoctors(apptRes.doctors);
      setEntries(histRes.entries);
      setError(null);
      const now = new Date();
      setLastUpdated(
        `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
      );
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return;
      setError(e instanceof ApiError ? e.message : "Connection problem. Please retry.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    me()
      .then((res) => {
        if (res.user.role !== "RECEPTION") {
          router.replace(roleHome(res.user.role));
          return;
        }
        setSession(res);
        void fetchAll();
      })
      .catch((e) => {
        if (!(e instanceof ApiError) || e.status !== 401) router.replace("/login");
      });
  }, [router, fetchAll]);

  // Auto-refresh every 15s while the tab is visible.
  useEffect(() => {
    if (!session) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void fetchAll();
    }, 15000);
    return () => clearInterval(id);
  }, [session, fetchAll]);

  const visible = useMemo(
    () =>
      appointments
        .filter((a) => doctorFilter === "all" || a.doctorSlug === doctorFilter)
        .filter((a) => !dateFilter || a.dateStr === dateFilter)
        .filter((a) => showCancelled || a.status !== "CANCELLED")
        .sort((a, b) => a.startAtIso.localeCompare(b.startAtIso)),
    [appointments, doctorFilter, dateFilter, showCancelled],
  );

  const stripDoctor = doctors.find((d) => d.slug === doctorFilter);
  const stripSlots = useMemo(() => {
    if (!stripDoctor || !dateFilter) return null;
    const [y, mo, d] = dateFilter.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
    if (!stripDoctor.workingDays.includes(weekday)) return { offDay: true, slots: [] as { label: string; booked: boolean }[] };
    const bookedTimes = new Set(
      appointments
        .filter(
          (a) =>
            a.doctorSlug === stripDoctor.slug &&
            a.dateStr === dateFilter &&
            a.status === "BOOKED",
        )
        .map((a) => a.timeLabel),
    );
    const slots: { label: string; booked: boolean }[] = [];
    for (let m = stripDoctor.startMinute; m <= stripDoctor.endMinute - 30; m += 30) {
      const label = minuteLabel(m);
      slots.push({ label, booked: bookedTimes.has(label) });
    }
    return { offDay: false, slots };
  }, [stripDoctor, dateFilter, appointments]);

  async function onReset() {
    setResetting(true);
    try {
      await resetDemo();
      setResetOpen(false);
      setNotice("Demo data reset to the original seed.");
      firstLoadRef.current = true;
      await fetchAll();
      setTimeout(() => setNotice(null), 5000);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Connection problem. Please retry.");
      setResetOpen(false);
    } finally {
      setResetting(false);
    }
  }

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
      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-5 sm:px-5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold text-ink">Reception</h1>
          <span className="text-sm text-slate">All appointments and changes</span>
          <div className="ml-auto flex items-center gap-2">
            {lastUpdated && (
              <span className="text-[13px] text-muted tabular-nums">
                Last updated {lastUpdated}
              </span>
            )}
            <Button variant="secondary" loading={refreshing} onClick={() => void fetchAll(true)}>
              {!refreshing && <RefreshCw size={15} aria-hidden />} Refresh
            </Button>
            <Button variant="danger-outline" onClick={() => setResetOpen(true)}>
              <Trash2 size={15} aria-hidden /> Reset demo data
            </Button>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-lg bg-[#d9f3e1] px-4 py-2.5 text-sm text-ink"
          >
            <CheckCircle2 size={17} className="text-success" aria-hidden /> {notice}
          </div>
        )}
        {error && (
          <div role="alert" className="mt-4 rounded-lg bg-[#fde0ec]/70 px-4 py-2.5 text-sm text-ink">
            {error}
          </div>
        )}

        {/* Toolbar */}
        <div className="mt-4 flex flex-wrap items-end gap-3 rounded-2xl border border-hairline bg-white px-4 py-3">
          <div>
            <label htmlFor="doctor-filter" className="mb-1 block text-[13px] font-medium text-charcoal">
              Doctor
            </label>
            <select
              id="doctor-filter"
              value={doctorFilter}
              onChange={(e) => setDoctorFilter(e.target.value)}
              className="min-h-10 rounded-lg border border-hairline bg-white px-3 py-2 text-sm text-ink focus:border-primary focus:ring-2 focus:ring-primary/30 focus:outline-none"
            >
              <option value="all">All doctors</option>
              {doctors.map((d) => (
                <option key={d.slug} value={d.slug}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="date-filter" className="mb-1 block text-[13px] font-medium text-charcoal">
              Date
            </label>
            <input
              id="date-filter"
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="min-h-10 rounded-lg border border-hairline bg-white px-3 py-2 text-sm text-ink tabular-nums focus:border-primary focus:ring-2 focus:ring-primary/30 focus:outline-none"
            />
          </div>
          {dateFilter && (
            <Button variant="ghost" onClick={() => setDateFilter("")}>
              Clear date
            </Button>
          )}
          <label className="ml-auto flex min-h-10 cursor-pointer items-center gap-2 text-sm text-charcoal">
            <input
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => setShowCancelled(e.target.checked)}
              className="h-4 w-4 accent-[#0d9488]"
            />
            Show cancelled
          </label>
        </div>

        {/* Availability strip */}
        {stripDoctor && dateFilter && stripSlots && (
          <div className="mt-4 rounded-2xl border border-hairline bg-white px-4 py-3">
            <p className="text-sm font-medium text-ink">
              {stripDoctor.name} — availability on {dateFilter}
            </p>
            {stripSlots.offDay ? (
              <p className="mt-1.5 text-sm text-slate">
                {stripDoctor.name} does not work on this day (clinic closed or off day).
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {stripSlots.slots.map((slot) =>
                  slot.booked ? (
                    <span
                      key={slot.label}
                      className="rounded-full px-3 py-1 text-[13px] font-medium text-white tabular-nums"
                      style={{ background: doctorColor(stripDoctor.slug) }}
                      title="Booked"
                    >
                      {slot.label} booked
                    </span>
                  ) : (
                    <span
                      key={slot.label}
                      className="rounded-full border border-hairline bg-white px-3 py-1 text-[13px] font-medium text-slate tabular-nums"
                      title="Free"
                    >
                      {slot.label} free
                    </span>
                  ),
                )}
              </div>
            )}
          </div>
        )}

        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_360px]">
          {/* Table */}
          <section
            aria-label="Appointments"
            className="overflow-hidden rounded-2xl border border-hairline bg-white"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-hairline bg-surface-soft">
                    {["Patient", "Doctor", "Date", "Time", "Status", "Last change"].map((h) => (
                      <th
                        key={h}
                        className="px-4 py-2.5 text-[11px] font-semibold tracking-wide text-slate uppercase"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-4">
                        <Skeleton className="h-8 w-full" />
                        <Skeleton className="mt-2 h-8 w-full" />
                        <Skeleton className="mt-2 h-8 w-full" />
                      </td>
                    </tr>
                  ) : visible.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate">
                        No appointments match these filters.
                      </td>
                    </tr>
                  ) : (
                    visible.map((appt) => (
                      <tr
                        key={appt.id}
                        className={`border-b border-hairline-soft last:border-0 ${
                          appt.status === "CANCELLED" ? "opacity-50" : ""
                        } ${flashIds.has(appt.id) ? "row-flash" : ""}`}
                      >
                        <td className="px-4 py-3 font-medium whitespace-nowrap text-ink">
                          {appt.patientName ?? "—"}
                          {appt.forChild && (
                            <span className="block text-xs font-normal text-muted">for child</span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <Chip bg={doctorTint(appt.doctorSlug)} color={doctorColor(appt.doctorSlug)}>
                            {appt.doctorName}
                          </Chip>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-charcoal">{appt.dateShort}</td>
                        <td className="px-4 py-3 font-semibold whitespace-nowrap text-ink tabular-nums">
                          {appt.timeLabel}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusChip status={appt.status} />
                        </td>
                        <td className="px-4 py-3 text-[13px] text-slate">
                          {appt.lastChange ? (
                            <>
                              {appt.lastChange.action === "RESCHEDULED" && (
                                <Chip bg="#dcecfa" color="#1d4e79" className="mr-1.5">
                                  Rescheduled
                                </Chip>
                              )}
                              {appt.lastChange.label}
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* History feed */}
          <section
            aria-label="Change history"
            className="rounded-2xl border border-hairline bg-white px-4 py-3"
          >
            <h2 className="text-base font-semibold text-ink">Change history</h2>
            <div className="chat-scroll mt-2 max-h-[560px] space-y-1 overflow-y-auto">
              {loading ? (
                <>
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </>
              ) : entries.length === 0 ? (
                <p className="py-4 text-sm text-slate">No changes yet.</p>
              ) : (
                entries.map((entry) => {
                  const Icon = HISTORY_ICON[entry.action];
                  return (
                    <div
                      key={entry.id}
                      className="flex items-start gap-2.5 rounded-lg px-2 py-2 hover:bg-surface-soft"
                    >
                      <span
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                        style={{
                          background: doctorTint(entry.doctorSlug),
                          color: doctorColor(entry.doctorSlug),
                        }}
                        aria-hidden
                      >
                        <Icon size={15} strokeWidth={1.75} />
                      </span>
                      <p className="text-[13px] leading-snug break-words text-charcoal">
                        {entry.text}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </main>

      {/* Reset modal */}
      {resetOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(11,46,53,.45)] px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-title"
        >
          <div className="w-full max-w-md rounded-[20px] bg-white p-6 shadow-[0_8px_32px_rgba(11,46,53,.12)]">
            <div className="flex items-start justify-between">
              <h2 id="reset-title" className="text-lg font-semibold text-ink">
                Reset demo data?
              </h2>
              <button
                type="button"
                aria-label="Close"
                disabled={resetting}
                onClick={() => setResetOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate hover:bg-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>
            <p className="mt-2 text-sm text-slate">
              All appointments and chats will be restored to the original seed.
            </p>
            <div className="mt-5 flex gap-2">
              <Button
                variant="danger-outline"
                className="min-h-11 flex-1"
                loading={resetting}
                onClick={() => void onReset()}
              >
                {!resetting && <Trash2 size={15} aria-hidden />} Reset demo data
              </Button>
              <Button
                variant="ghost"
                className="min-h-11"
                disabled={resetting}
                onClick={() => setResetOpen(false)}
              >
                Cancel
              </Button>
            </div>
            {resetting && (
              <p className="mt-3 flex items-center gap-2 text-[13px] text-slate">
                <Spinner size={14} /> Restoring seed data…
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
