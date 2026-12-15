import type { Doctor, Prisma } from "@prisma/client";
import { formatLong, formatShort, utcToPkt } from "@/lib/clinic-date";
import type { AppointmentDTO, DoctorDTO, HistoryEntry } from "@/lib/types";

// Prisma row -> DTO mapping (MASTER_PLAN §7, §10.8).

export const APPT_INCLUDE = {
  doctor: true,
  patient: { select: { id: true, name: true, email: true } },
  changes: { orderBy: { createdAt: "desc" }, take: 1 },
} satisfies Prisma.AppointmentInclude;

export type AppointmentWithRelations = Prisma.AppointmentGetPayload<{
  include: typeof APPT_INCLUDE;
}>;

function shortLabel(date: Date): string {
  const { dateStr, timeStr } = utcToPkt(date);
  return `${formatShort(dateStr)} ${timeStr}`;
}

export function toAppointmentDTO(appt: AppointmentWithRelations): AppointmentDTO {
  const { dateStr, timeStr } = utcToPkt(appt.startAt);
  const last = appt.changes[0];
  let lastChange: AppointmentDTO["lastChange"];
  if (last) {
    const label =
      last.action === "RESCHEDULED"
        ? last.oldStartAt
          ? `Rescheduled from ${shortLabel(last.oldStartAt)}`
          : "Rescheduled"
        : last.action === "CANCELLED"
          ? "Cancelled"
          : "Booked";
    lastChange = {
      action: last.action,
      label,
      atIso: last.createdAt.toISOString(),
    };
  }
  return {
    id: appt.id,
    doctorSlug: appt.doctor.slug,
    doctorName: appt.doctor.name,
    speciality: appt.doctor.speciality,
    dateStr,
    dateLabel: formatLong(dateStr),
    dateShort: formatShort(dateStr),
    timeLabel: timeStr,
    startAtIso: appt.startAt.toISOString(),
    status: appt.status,
    patientName: appt.patient.name,
    forChild: appt.forChild,
    ...(lastChange ? { lastChange } : {}),
  };
}

export type ChangeWithRelations = Prisma.ChangeLogGetPayload<{
  include: {
    appointment: { include: { patient: true; doctor: true } };
  };
}>;

export function toHistoryEntry(change: ChangeWithRelations): HistoryEntry {
  const { appointment } = change;
  const oldLabel = change.oldStartAt ? shortLabel(change.oldStartAt) : undefined;
  const newLabel = change.newStartAt ? shortLabel(change.newStartAt) : undefined;
  const byLabel =
    change.byRole === "PATIENT"
      ? "patient"
      : change.byRole === "RECEPTION"
        ? "reception"
        : "doctor";
  const who = `${appointment.patient.name} with ${appointment.doctor.name}`;
  const text =
    change.action === "RESCHEDULED"
      ? `Rescheduled: ${who}, ${oldLabel ?? "?"} \u2192 ${newLabel ?? "?"} (by ${byLabel})`
      : change.action === "CANCELLED"
        ? `Cancelled: ${who}, ${oldLabel ?? newLabel ?? shortLabel(appointment.startAt)} (by ${byLabel})`
        : `Booked: ${who}, ${newLabel ?? shortLabel(appointment.startAt)} (by ${byLabel})`;
  return {
    id: change.id,
    action: change.action,
    appointmentId: change.appointmentId,
    patientName: appointment.patient.name,
    doctorName: appointment.doctor.name,
    doctorSlug: appointment.doctor.slug,
    ...(oldLabel ? { oldLabel } : {}),
    ...(newLabel ? { newLabel } : {}),
    byLabel,
    text,
    createdAtIso: change.createdAt.toISOString(),
  };
}

export function toDoctorDTO(doc: Doctor): DoctorDTO {
  return {
    slug: doc.slug,
    name: doc.name,
    speciality: doc.speciality,
    workingDays: doc.workingDays,
    startMinute: doc.startMinute,
    endMinute: doc.endMinute,
  };
}
