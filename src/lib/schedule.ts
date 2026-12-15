import type { Doctor, Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  addDays,
  clinicNowUtc,
  formatLong,
  formatShort,
  pktToUtc,
  utcToPkt,
  weekdayOf,
} from "@/lib/clinic-date";
import type { AlternativeDTO } from "@/lib/types";

// Schedule computation (MASTER_PLAN §6.3). All availability is decided here
// and in booking.ts, never by model text (Law 2).

export type Db = PrismaClient | Prisma.TransactionClient;

export type Slot = { dateStr: string; timeStr: string; startAtUtc: Date };
export type AlternativeSlot = AlternativeDTO & { doctorId: string };

export type PartOfDay = "morning" | "afternoon" | "evening";

export function minutesLabel(min: number): string {
  const hh = Math.floor(min / 60);
  const mm = min % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

const DAY_NAMES = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];

export function doctorDaysLabel(doc: Doctor): string {
  const days = [...doc.workingDays]
    .sort((a, b) => a - b)
    .map((d) => `${DAY_NAMES[d]}s`);
  if (days.length === 0) return "no days";
  if (days.length === 1) return days[0];
  return `${days.slice(0, -1).join(", ")} and ${days[days.length - 1]}`;
}

export function isWorkingDay(doc: Doctor, dateStr: string): boolean {
  const wd = weekdayOf(dateStr);
  return wd !== 0 && wd !== 6 && doc.workingDays.includes(wd);
}

export function daySlots(doc: Doctor, dateStr: string): Slot[] {
  if (!isWorkingDay(doc, dateStr)) return [];
  const slots: Slot[] = [];
  for (let m = doc.startMinute; m <= doc.endMinute - 30; m += 30) {
    const timeStr = minutesLabel(m);
    slots.push({ dateStr, timeStr, startAtUtc: pktToUtc(dateStr, timeStr) });
  }
  return slots;
}

export async function freeSlots(
  doc: Doctor,
  dateStr: string,
  opts?: { excludeApptId?: string; patientId?: string; db?: Db },
): Promise<Slot[]> {
  const db = opts?.db ?? prisma;
  const slots = daySlots(doc, dateStr);
  if (slots.length === 0) return [];

  const dayStart = pktToUtc(dateStr, "00:00");
  const dayEnd = pktToUtc(addDays(dateStr, 1), "00:00");
  const exclude = opts?.excludeApptId ? { id: { not: opts.excludeApptId } } : {};

  const doctorBooked = await db.appointment.findMany({
    where: {
      doctorId: doc.id,
      status: "BOOKED",
      startAt: { gte: dayStart, lt: dayEnd },
      ...exclude,
    },
    select: { startAt: true },
  });
  const taken = new Set(doctorBooked.map((a) => a.startAt.getTime()));

  if (opts?.patientId) {
    const patientBooked = await db.appointment.findMany({
      where: {
        patientId: opts.patientId,
        status: "BOOKED",
        startAt: { gte: dayStart, lt: dayEnd },
        ...exclude,
      },
      select: { startAt: true },
    });
    for (const a of patientBooked) taken.add(a.startAt.getTime());
  }

  const now = clinicNowUtc().getTime();
  return slots.filter(
    (s) => s.startAtUtc.getTime() > now && !taken.has(s.startAtUtc.getTime()),
  );
}

export function slotToAlternative(doc: Doctor, slot: Slot): AlternativeSlot {
  return {
    doctorId: doc.id,
    doctorSlug: doc.slug,
    doctorName: doc.name,
    dateStr: slot.dateStr,
    dateLabel: formatLong(slot.dateStr),
    dateShort: formatShort(slot.dateStr),
    timeLabel: slot.timeStr,
    startAtIso: slot.startAtUtc.toISOString(),
  };
}

function inPartOfDay(timeStr: string, partOfDay?: PartOfDay): boolean {
  if (!partOfDay) return true;
  const [hh, mm] = timeStr.split(":").map(Number);
  const minutes = hh * 60 + mm;
  if (partOfDay === "morning") return minutes < 12 * 60;
  if (partOfDay === "afternoon") return minutes >= 12 * 60 && minutes < 17 * 60;
  return minutes >= 17 * 60;
}

export async function nearestAlternatives(
  doc: Doctor,
  desiredStartUtc: Date,
  opts?: {
    excludeApptId?: string;
    patientId?: string;
    count?: number;
    partOfDay?: PartOfDay;
    db?: Db;
  },
): Promise<AlternativeSlot[]> {
  const count = opts?.count ?? 3;
  const desired = utcToPkt(desiredStartUtc);
  const [dh, dm] = desired.timeStr.split(":").map(Number);
  const desiredMinutes = dh * 60 + dm;
  const freeOpts = {
    excludeApptId: opts?.excludeApptId,
    patientId: opts?.patientId,
    db: opts?.db,
  };
  const results: Slot[] = [];

  // Step 1: same day, if it is a working day — closest free slots first.
  if (isWorkingDay(doc, desired.dateStr)) {
    const sameDay = (await freeSlots(doc, desired.dateStr, freeOpts))
      .filter((s) => inPartOfDay(s.timeStr, opts?.partOfDay))
      .sort(
        (a, b) =>
          Math.abs(a.startAtUtc.getTime() - desiredStartUtc.getTime()) -
            Math.abs(b.startAtUtc.getTime() - desiredStartUtc.getTime()) ||
          a.startAtUtc.getTime() - b.startAtUtc.getTime(),
      );
    results.push(...sameDay.slice(0, count));
  }

  // Steps 2-3: following working days (never weekend/off-day/past),
  // one slot per day, closest to the desired time-of-day.
  for (let offset = 1; offset <= 14 && results.length < count; offset++) {
    const dateStr = addDays(desired.dateStr, offset);
    if (!isWorkingDay(doc, dateStr)) continue;
    const free = (await freeSlots(doc, dateStr, freeOpts)).filter((s) =>
      inPartOfDay(s.timeStr, opts?.partOfDay),
    );
    if (free.length === 0) continue;
    const closest = free.reduce((best, s) => {
      const [h, m] = s.timeStr.split(":").map(Number);
      const [bh, bm] = best.timeStr.split(":").map(Number);
      return Math.abs(h * 60 + m - desiredMinutes) <
        Math.abs(bh * 60 + bm - desiredMinutes)
        ? s
        : best;
    });
    results.push(closest);
  }

  return results.slice(0, count).map((s) => slotToAlternative(doc, s));
}

const DOCTOR_ALIASES: { slug: string; patterns: RegExp[] }[] = [
  {
    slug: "nadia",
    patterns: [
      /\bnadia\b/i,
      /\bgeneral physician\b/i,
      /\bgeneral doctor\b/i,
      /\bfamily doctor\b/i,
      /\bphysician\b/i,
      /\bgp\b/i,
    ],
  },
  {
    slug: "kashif",
    patterns: [
      /\bkashif\b/i,
      /\bdentist\b/i,
      /\bdental\b/i,
      /\btooth\b/i,
      /\bteeth\b/i,
      /\bdaant\b/i,
      /\bdant\b/i,
    ],
  },
  {
    slug: "amna",
    patterns: [
      /\bamna\b/i,
      /\bpaediatric(?:ian)?\b/i,
      /\bpediatric(?:ian)?\b/i,
      /\bchild(?:ren)?\b/i,
      /\bkid\b/i,
      /\bbaby\b/i,
      /\bbacha\b/i,
      /\bbachon?\b/i,
    ],
  },
];

export function doctorFromText(text: string): string | undefined {
  // SPEC-NOTE: earliest alias match in the text wins when several appear.
  let best: { slug: string; index: number } | undefined;
  for (const { slug, patterns } of DOCTOR_ALIASES) {
    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (match && (!best || match.index < best.index)) {
        best = { slug, index: match.index };
      }
    }
  }
  return best?.slug;
}
