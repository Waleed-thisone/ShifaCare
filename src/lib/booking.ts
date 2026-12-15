import type { Doctor, PendingAction } from "@prisma/client";
import { ApiError } from "@/lib/auth";
import {
  addDays,
  clinicNowUtc,
  clinicToday,
  formatLong,
  formatShort,
  utcToPkt,
} from "@/lib/clinic-date";
import { prisma } from "@/lib/db";
import {
  doctorDaysLabel,
  isWorkingDay,
  minutesLabel,
  nearestAlternatives,
  type AlternativeSlot,
  type Db,
} from "@/lib/schedule";
import { CARD_TITLES, t, type Lang } from "@/lib/templates";
import type { CardDTO, CardState, ChatResult, Outcome } from "@/lib/types";

// Propose/confirm booking engine (MASTER_PLAN §6.4).
// Law 1: propose NEVER writes Appointment/ChangeLog. Only confirm mutates.

export type RejectCode =
  | "WEEKEND_CLOSED"
  | "DOCTOR_OFF_DAY"
  | "OUTSIDE_HOURS"
  | "OFF_GRID"
  | "IN_PAST"
  | "PATIENT_CONFLICT"
  | "SLOT_TAKEN";

export type SlotCheck =
  | { ok: true }
  | {
      ok: false;
      code: RejectCode;
      alternatives: AlternativeSlot[];
      ctx: Record<string, string>;
    };

const REJECT_TEMPLATE: Record<RejectCode, string> = {
  WEEKEND_CLOSED: "closed",
  DOCTOR_OFF_DAY: "doctorOffDay",
  OUTSIDE_HOURS: "outsideHours",
  OFF_GRID: "offGrid",
  IN_PAST: "inPast",
  PATIENT_CONFLICT: "patientConflict",
  SLOT_TAKEN: "slotTaken",
};

const REJECT_OUTCOME: Record<RejectCode, Outcome> = {
  WEEKEND_CLOSED: "closed",
  DOCTOR_OFF_DAY: "off_day",
  OUTSIDE_HOURS: "outside_hours",
  OFF_GRID: "off_grid",
  IN_PAST: "in_past",
  PATIENT_CONFLICT: "patient_conflict",
  SLOT_TAKEN: "slot_taken",
};

const DAY_NAMES = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];

function baseCtx(doctor: Doctor, startAtUtc: Date): Record<string, string> {
  const { dateStr, timeStr, weekday } = utcToPkt(startAtUtc);
  let nextDateLong = "";
  for (let offset = 1; offset <= 14; offset++) {
    const candidate = addDays(dateStr, offset);
    if (isWorkingDay(doctor, candidate)) {
      nextDateLong = formatLong(candidate);
      break;
    }
  }
  return {
    doctor: doctor.name,
    dateLong: formatLong(dateStr),
    dateShort: formatShort(dateStr),
    time: timeStr,
    weekday: DAY_NAMES[weekday],
    days: doctorDaysLabel(doctor),
    start: minutesLabel(doctor.startMinute),
    end: minutesLabel(doctor.endMinute),
    last: minutesLabel(doctor.endMinute - 30),
    nextDateLong,
    pronoun: doctor.gender === "f" ? "She" : "He",
    todayShort: formatShort(clinicToday()),
    otherDoctor: "",
  };
}

export async function validateSlot(args: {
  doctor: Doctor;
  startAtUtc: Date;
  patientId: string;
  excludeApptId?: string;
  tx?: Db;
}): Promise<SlotCheck> {
  const { doctor, startAtUtc, patientId, excludeApptId } = args;
  const db: Db = args.tx ?? prisma;
  const { timeStr, weekday } = utcToPkt(startAtUtc);
  const [hh, mm] = timeStr.split(":").map(Number);
  const minutes = hh * 60 + mm;
  const ctx = baseCtx(doctor, startAtUtc);

  const reject = async (
    code: RejectCode,
    extra: Record<string, string> = {},
  ): Promise<SlotCheck> => ({
    ok: false,
    code,
    alternatives: await nearestAlternatives(doctor, startAtUtc, {
      excludeApptId,
      patientId,
      db,
    }),
    ctx: { ...ctx, ...extra },
  });

  // Exact check order (§6.4): the order decides the message.
  if (weekday === 0 || weekday === 6) return reject("WEEKEND_CLOSED");
  if (!doctor.workingDays.includes(weekday)) return reject("DOCTOR_OFF_DAY");
  if (minutes < doctor.startMinute || minutes > doctor.endMinute - 30) {
    return reject("OUTSIDE_HOURS");
  }
  if (minutes % 30 !== 0) return reject("OFF_GRID");
  if (startAtUtc.getTime() <= clinicNowUtc().getTime()) return reject("IN_PAST");

  const exclude = excludeApptId ? { id: { not: excludeApptId } } : {};
  const patientClash = await db.appointment.findFirst({
    where: { patientId, status: "BOOKED", startAt: startAtUtc, ...exclude },
    include: { doctor: true },
  });
  if (patientClash) {
    return reject("PATIENT_CONFLICT", { otherDoctor: patientClash.doctor.name });
  }

  const taken = await db.appointment.findFirst({
    where: { doctorId: doctor.id, status: "BOOKED", startAt: startAtUtc, ...exclude },
    select: { id: true },
  });
  if (taken) return reject("SLOT_TAKEN");

  return { ok: true };
}

function rejectionResult(
  check: Extract<SlotCheck, { ok: false }>,
  lang: Lang,
  mode: "book" | "reschedule" | undefined,
  appointmentId: string | undefined,
  outcomeOverride?: Outcome,
): ChatResult {
  return {
    reply: t(REJECT_TEMPLATE[check.code], lang, check.ctx),
    card: null,
    alternatives: check.alternatives,
    appointmentsChanged: false,
    outcome: outcomeOverride ?? REJECT_OUTCOME[check.code],
    language: lang,
    ...(mode ? { mode } : {}),
    ...(appointmentId ? { appointmentId } : {}),
  };
}

function needInfoResult(
  lang: Lang,
  mode: "book" | "reschedule" | undefined,
  appointmentId?: string,
): ChatResult {
  return {
    reply: t("noneToChange", lang),
    card: null,
    alternatives: [],
    appointmentsChanged: false,
    outcome: "need_info",
    language: lang,
    ...(mode ? { mode } : {}),
    ...(appointmentId ? { appointmentId } : {}),
  };
}

// Keep the originating chat message's card state in sync (§6.4 step 6).
async function setCardState(pendingId: string, state: CardState): Promise<void> {
  const messages = await prisma.chatMessage.findMany({
    where: { pendingId },
    select: { id: true, meta: true },
  });
  for (const message of messages) {
    const meta =
      message.meta && typeof message.meta === "object" && !Array.isArray(message.meta)
        ? (message.meta as Record<string, unknown>)
        : {};
    await prisma.chatMessage.update({
      where: { id: message.id },
      data: { meta: { ...meta, cardState: state } },
    });
  }
}

async function supersedeOpenPendings(patientId: string): Promise<void> {
  const open = await prisma.pendingAction.findMany({
    where: { patientId, state: "OPEN" },
    select: { id: true },
  });
  if (open.length === 0) return;
  await prisma.pendingAction.updateMany({
    where: { id: { in: open.map((p) => p.id) } },
    data: { state: "SUPERSEDED" },
  });
  for (const pending of open) await setCardState(pending.id, "expired");
}

function cardLines(
  type: "book" | "reschedule" | "cancel",
  doctor: Doctor,
  newStartAt: Date,
  oldStartAt?: Date,
): { label: string; value: string }[] {
  const fmt = (d: Date) => {
    const { dateStr, timeStr } = utcToPkt(d);
    return { dateStr, timeStr };
  };
  if (type === "reschedule" && oldStartAt) {
    const from = fmt(oldStartAt);
    const to = fmt(newStartAt);
    return [
      { label: "Doctor", value: doctor.name },
      { label: "From", value: `${formatShort(from.dateStr)} ${from.dateStr.slice(0, 4)}, ${from.timeStr}` },
      { label: "To", value: `${formatShort(to.dateStr)} ${to.dateStr.slice(0, 4)}, ${to.timeStr}` },
    ];
  }
  const when = fmt(newStartAt);
  return [
    { label: "Doctor", value: doctor.name },
    { label: "Date", value: formatLong(when.dateStr) },
    { label: "Time", value: when.timeStr },
  ];
}

async function createPendingCard(args: {
  patientId: string;
  type: "BOOK" | "RESCHEDULE" | "CANCEL";
  doctor: Doctor;
  appointmentId?: string;
  newStartAt: Date;
  oldStartAt?: Date;
  forChild: boolean;
  lang: Lang;
}): Promise<CardDTO> {
  await supersedeOpenPendings(args.patientId);
  const pending = await prisma.pendingAction.create({
    data: {
      patientId: args.patientId,
      type: args.type,
      state: "OPEN",
      appointmentId: args.appointmentId ?? null,
      doctorId: args.doctor.id,
      newStartAt: args.type === "CANCEL" ? null : args.newStartAt,
      forChild: args.forChild,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000), // real clock, §6.4
    },
  });
  const cardType = args.type.toLowerCase() as "book" | "reschedule" | "cancel";
  return {
    pendingId: pending.id,
    type: cardType,
    title: CARD_TITLES[cardType],
    lines: cardLines(cardType, args.doctor, args.newStartAt, args.oldStartAt),
    ...(args.doctor.slug === "amna"
      ? { note: t("childNote", args.lang) }
      : {}),
    confirmLabel: "Confirm",
    cancelLabel: "Cancel",
    expiresAtIso: pending.expiresAt.toISOString(),
    state: "pending",
  };
}

export async function proposeBook(
  patientId: string,
  doctor: Doctor,
  startAtUtc: Date,
  lang: Lang,
  opts?: { forChild?: boolean },
): Promise<ChatResult> {
  const check = await validateSlot({ doctor, startAtUtc, patientId });
  if (!check.ok) return rejectionResult(check, lang, "book", undefined);

  // SPEC-NOTE: paediatric bookings default to forChild unless told otherwise.
  const forChild = opts?.forChild ?? doctor.slug === "amna";
  const card = await createPendingCard({
    patientId,
    type: "BOOK",
    doctor,
    newStartAt: startAtUtc,
    forChild,
    lang,
  });
  const { dateStr, timeStr } = utcToPkt(startAtUtc);
  return {
    reply: t("bookAsk", lang, {
      doctor: doctor.name,
      dateLong: formatLong(dateStr),
      time: timeStr,
    }),
    card,
    alternatives: [],
    appointmentsChanged: false,
    outcome: "ok",
    language: lang,
    mode: "book",
  };
}

async function loadOwnBooked(patientId: string, appointmentId: string) {
  return prisma.appointment.findFirst({
    where: { id: appointmentId, patientId, status: "BOOKED" },
    include: { doctor: true },
  });
}

export async function proposeReschedule(
  patientId: string,
  appointmentId: string,
  newStartAtUtc: Date,
  lang: Lang,
): Promise<ChatResult> {
  const appt = await loadOwnBooked(patientId, appointmentId);
  if (!appt) return needInfoResult(lang, "reschedule", appointmentId);

  const check = await validateSlot({
    doctor: appt.doctor,
    startAtUtc: newStartAtUtc,
    patientId,
    excludeApptId: appt.id,
  });
  if (!check.ok) return rejectionResult(check, lang, "reschedule", appt.id);

  const card = await createPendingCard({
    patientId,
    type: "RESCHEDULE",
    doctor: appt.doctor,
    appointmentId: appt.id,
    newStartAt: newStartAtUtc,
    oldStartAt: appt.startAt,
    forChild: appt.forChild,
    lang,
  });
  const oldPkt = utcToPkt(appt.startAt);
  const newPkt = utcToPkt(newStartAtUtc);
  return {
    reply: t("rescheduleAsk", lang, {
      doctor: appt.doctor.name,
      dateLong: formatLong(newPkt.dateStr),
      time: newPkt.timeStr,
      oldShort: formatShort(oldPkt.dateStr),
      oldTime: oldPkt.timeStr,
      newShort: formatShort(newPkt.dateStr),
      newTime: newPkt.timeStr,
    }),
    card,
    alternatives: [],
    appointmentsChanged: false,
    outcome: "ok",
    language: lang,
    mode: "reschedule",
    appointmentId: appt.id,
  };
}

export async function proposeCancel(
  patientId: string,
  appointmentId: string,
  lang: Lang,
): Promise<ChatResult> {
  const appt = await loadOwnBooked(patientId, appointmentId);
  if (!appt) return needInfoResult(lang, undefined, appointmentId);

  const card = await createPendingCard({
    patientId,
    type: "CANCEL",
    doctor: appt.doctor,
    appointmentId: appt.id,
    newStartAt: appt.startAt,
    forChild: appt.forChild,
    lang,
  });
  const { dateStr, timeStr } = utcToPkt(appt.startAt);
  return {
    reply: t("cancelAsk", lang, {
      doctor: appt.doctor.name,
      dateLong: formatLong(dateStr),
      time: timeStr,
    }),
    card,
    alternatives: [],
    appointmentsChanged: false,
    outcome: "ok",
    language: lang,
    appointmentId: appt.id,
  };
}

export async function getOpenPending(
  patientId: string,
): Promise<PendingAction | null> {
  return prisma.pendingAction.findFirst({
    where: { patientId, state: "OPEN", expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
}

function modeFor(pending: PendingAction): "book" | "reschedule" | undefined {
  if (pending.type === "BOOK") return "book";
  if (pending.type === "RESCHEDULE") return "reschedule";
  return undefined;
}

class SlotReject extends Error {
  check: Extract<SlotCheck, { ok: false }>;
  constructor(check: Extract<SlotCheck, { ok: false }>) {
    super(check.code);
    this.check = check;
  }
}
class AlreadyHandled extends Error {}
class TargetGone extends Error {}

function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; message?: string };
  return (
    err?.code === "P2002" ||
    /duplicate key|unique constraint/i.test(err?.message ?? "")
  );
}

export async function confirmPending(
  patientId: string,
  pendingId: string,
  lang: Lang,
): Promise<ChatResult> {
  const pending = await prisma.pendingAction.findFirst({
    where: { id: pendingId, patientId },
  });
  if (!pending) {
    throw new ApiError(404, "PENDING_NOT_FOUND", "That request was not found.");
  }
  const mode = modeFor(pending);
  const appointmentId = pending.appointmentId ?? undefined;

  // Idempotent double-click: replay the stored success (§6.4 step 2).
  if (pending.state === "CONFIRMED") {
    return {
      reply: pending.resultReply ?? t("declined", lang),
      card: null,
      alternatives: [],
      appointmentsChanged: true,
      outcome: "ok",
      language: lang,
      ...(mode ? { mode } : {}),
      ...(appointmentId ? { appointmentId } : {}),
    };
  }
  if (pending.state !== "OPEN") {
    // SPEC-NOTE: no "inactive" outcome exists; superseded reads as expired.
    return {
      reply: t("inactive", lang),
      card: null,
      alternatives: [],
      appointmentsChanged: false,
      outcome: pending.state === "SUPERSEDED" ? "expired" : "error",
      language: lang,
      ...(mode ? { mode } : {}),
      ...(appointmentId ? { appointmentId } : {}),
    };
  }

  // Expired card: supersede and re-propose from the stored fields (§6.4 step 3).
  if (pending.expiresAt.getTime() < Date.now()) {
    await prisma.pendingAction.update({
      where: { id: pending.id },
      data: { state: "SUPERSEDED" },
    });
    await setCardState(pending.id, "expired");
    let fresh: ChatResult;
    if (pending.type === "BOOK" && pending.doctorId && pending.newStartAt) {
      const doctor = await prisma.doctor.findUnique({ where: { id: pending.doctorId } });
      fresh = doctor
        ? await proposeBook(patientId, doctor, pending.newStartAt, lang, {
            forChild: pending.forChild,
          })
        : needInfoResult(lang, "book");
    } else if (
      pending.type === "RESCHEDULE" &&
      pending.appointmentId &&
      pending.newStartAt
    ) {
      fresh = await proposeReschedule(
        patientId,
        pending.appointmentId,
        pending.newStartAt,
        lang,
      );
    } else if (pending.type === "CANCEL" && pending.appointmentId) {
      fresh = await proposeCancel(patientId, pending.appointmentId, lang);
    } else {
      fresh = needInfoResult(lang, mode, appointmentId);
    }
    return {
      ...fresh,
      reply: `${t("expired", lang)} ${fresh.reply}`,
      outcome: "expired",
    };
  }

  // Live confirm: one interactive transaction, re-validated (§6.4 step 4).
  try {
    const applied = await prisma.$transaction(async (tx) => {
      const claimed = await tx.pendingAction.updateMany({
        where: { id: pending.id, state: "OPEN" },
        data: { state: "CONFIRMED" },
      });
      if (claimed.count === 0) throw new AlreadyHandled();

      let reply: string;
      let resultAppointmentId: string | undefined = appointmentId;

      if (pending.type === "BOOK") {
        if (!pending.doctorId || !pending.newStartAt) throw new TargetGone();
        const doctor = await tx.doctor.findUnique({ where: { id: pending.doctorId } });
        if (!doctor) throw new TargetGone();
        const check = await validateSlot({
          doctor,
          startAtUtc: pending.newStartAt,
          patientId,
          tx,
        });
        if (!check.ok) throw new SlotReject(check);
        const created = await tx.appointment.create({
          data: {
            patientId,
            doctorId: doctor.id,
            startAt: pending.newStartAt,
            status: "BOOKED",
            forChild: pending.forChild,
          },
        });
        await tx.changeLog.create({
          data: {
            appointmentId: created.id,
            action: "BOOKED",
            newStartAt: pending.newStartAt,
            byUserId: patientId,
            byRole: "PATIENT",
          },
        });
        resultAppointmentId = created.id;
        const { dateStr, timeStr } = utcToPkt(pending.newStartAt);
        reply = t("doneBook", lang, {
          doctor: doctor.name,
          dateLong: formatLong(dateStr),
          time: timeStr,
        });
      } else if (pending.type === "RESCHEDULE") {
        if (!pending.appointmentId || !pending.newStartAt) throw new TargetGone();
        const appt = await tx.appointment.findFirst({
          where: { id: pending.appointmentId, patientId, status: "BOOKED" },
          include: { doctor: true },
        });
        if (!appt) throw new TargetGone();
        const check = await validateSlot({
          doctor: appt.doctor,
          startAtUtc: pending.newStartAt,
          patientId,
          excludeApptId: appt.id,
          tx,
        });
        if (!check.ok) throw new SlotReject(check);
        await tx.appointment.update({
          where: { id: appt.id },
          data: { startAt: pending.newStartAt },
        });
        await tx.changeLog.create({
          data: {
            appointmentId: appt.id,
            action: "RESCHEDULED",
            oldStartAt: appt.startAt,
            newStartAt: pending.newStartAt,
            byUserId: patientId,
            byRole: "PATIENT",
          },
        });
        const { dateStr, timeStr } = utcToPkt(pending.newStartAt);
        reply = t("doneReschedule", lang, {
          doctor: appt.doctor.name,
          dateLong: formatLong(dateStr),
          time: timeStr,
        });
      } else {
        // CANCEL
        if (!pending.appointmentId) throw new TargetGone();
        const appt = await tx.appointment.findFirst({
          where: { id: pending.appointmentId, patientId, status: "BOOKED" },
          include: { doctor: true },
        });
        if (!appt) throw new TargetGone();
        await tx.appointment.update({
          where: { id: appt.id },
          data: { status: "CANCELLED" },
        });
        await tx.changeLog.create({
          data: {
            appointmentId: appt.id,
            action: "CANCELLED",
            oldStartAt: appt.startAt,
            byUserId: patientId,
            byRole: "PATIENT",
          },
        });
        const { dateStr, timeStr } = utcToPkt(appt.startAt);
        reply = t("doneCancel", lang, {
          doctor: appt.doctor.name,
          dateLong: formatLong(dateStr),
          time: timeStr,
        });
      }

      await tx.pendingAction.update({
        where: { id: pending.id },
        data: { state: "CONFIRMED", resultReply: reply },
      });
      return { reply, appointmentId: resultAppointmentId };
    });

    await setCardState(pending.id, "confirmed");
    return {
      reply: applied.reply,
      card: null,
      alternatives: [],
      appointmentsChanged: true,
      outcome: "ok",
      language: lang,
      ...(mode ? { mode } : {}),
      ...(applied.appointmentId ? { appointmentId: applied.appointmentId } : {}),
    };
  } catch (e) {
    if (e instanceof AlreadyHandled) {
      const current = await prisma.pendingAction.findFirst({
        where: { id: pending.id, patientId },
      });
      if (current?.state === "CONFIRMED") {
        return {
          reply: current.resultReply ?? t("declined", lang),
          card: null,
          alternatives: [],
          appointmentsChanged: true,
          outcome: "ok",
          language: lang,
          ...(mode ? { mode } : {}),
          ...(appointmentId ? { appointmentId } : {}),
        };
      }
      return {
        reply: t("inactive", lang),
        card: null,
        alternatives: [],
        appointmentsChanged: false,
        outcome: "error",
        language: lang,
        ...(mode ? { mode } : {}),
        ...(appointmentId ? { appointmentId } : {}),
      };
    }

    if (e instanceof SlotReject) {
      await prisma.pendingAction.updateMany({
        where: { id: pending.id, state: "OPEN" },
        data: { state: "FAILED" },
      });
      await setCardState(pending.id, "failed");
      return rejectionResult(e.check, lang, mode, appointmentId);
    }

    if (e instanceof TargetGone) {
      await prisma.pendingAction.updateMany({
        where: { id: pending.id, state: "OPEN" },
        data: { state: "FAILED" },
      });
      await setCardState(pending.id, "failed");
      return needInfoResult(lang, mode, appointmentId);
    }

    if (isUniqueViolation(e)) {
      // Lost the race at the database (§6.4 step 5): re-validate outside the
      // aborted transaction for the precise code + fresh alternatives.
      await prisma.pendingAction.updateMany({
        where: { id: pending.id, state: "OPEN" },
        data: { state: "FAILED" },
      });
      await setCardState(pending.id, "failed");
      const doctor = pending.doctorId
        ? await prisma.doctor.findUnique({ where: { id: pending.doctorId } })
        : null;
      if (doctor && pending.newStartAt) {
        const check = await validateSlot({
          doctor,
          startAtUtc: pending.newStartAt,
          patientId,
          excludeApptId:
            pending.type === "RESCHEDULE" ? (pending.appointmentId ?? undefined) : undefined,
        });
        if (!check.ok) {
          return rejectionResult(check, lang, mode, appointmentId, "slot_taken");
        }
        const alternatives = await nearestAlternatives(doctor, pending.newStartAt, {
          patientId,
        });
        return rejectionResult(
          {
            ok: false,
            code: "SLOT_TAKEN",
            alternatives,
            ctx: baseCtx(doctor, pending.newStartAt),
          },
          lang,
          mode,
          appointmentId,
          "slot_taken",
        );
      }
      return {
        reply: t("inactive", lang),
        card: null,
        alternatives: [],
        appointmentsChanged: false,
        outcome: "slot_taken",
        language: lang,
        ...(mode ? { mode } : {}),
        ...(appointmentId ? { appointmentId } : {}),
      };
    }

    throw e;
  }
}

export async function declinePending(
  patientId: string,
  pendingId: string,
  lang: Lang,
): Promise<ChatResult> {
  const pending = await prisma.pendingAction.findFirst({
    where: { id: pendingId, patientId },
  });
  if (!pending) {
    throw new ApiError(404, "PENDING_NOT_FOUND", "That request was not found.");
  }
  const mode = modeFor(pending);
  const appointmentId = pending.appointmentId ?? undefined;

  if (pending.state === "OPEN") {
    await prisma.pendingAction.update({
      where: { id: pending.id },
      data: { state: "DECLINED" },
    });
    await setCardState(pending.id, "declined");
  } else if (pending.state !== "DECLINED") {
    // SPEC-NOTE: declining an already-confirmed/failed card changes nothing
    // and must not claim "nothing was changed" after a real mutation.
    return {
      reply: t("inactive", lang),
      card: null,
      alternatives: [],
      appointmentsChanged: false,
      outcome: "error",
      language: lang,
      ...(mode ? { mode } : {}),
      ...(appointmentId ? { appointmentId } : {}),
    };
  }

  return {
    reply: t("declined", lang),
    card: null,
    alternatives: [],
    appointmentsChanged: false,
    outcome: "ok",
    language: lang,
    ...(mode ? { mode } : {}),
    ...(appointmentId ? { appointmentId } : {}),
  };
}
