import type { Doctor } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { clinicNowUtc, pktToUtc } from "@/lib/clinic-date";
import { DOCTORS } from "@/lib/constants";
import {
  daySlots,
  doctorDaysLabel,
  doctorFromText,
  freeSlots,
  isWorkingDay,
  minutesLabel,
  nearestAlternatives,
  type Db,
} from "@/lib/schedule";

// Schedule tests (MASTER_PLAN §12.1). Clinic today = Tue 15 Dec 2026.
// DB-touching paths are exercised through a fake Db so these stay pure;
// real-DB coverage lives in tests/booking.test.ts.

const doc = (slug: string): Doctor => {
  const def = DOCTORS.find((d) => d.slug === slug)!;
  return { id: `id-${slug}`, ...def };
};
const nadia = doc("nadia");
const kashif = doc("kashif");
const amna = doc("amna");

const fakeDb = (booked: { doctor: Date[]; patient: Date[] }): Db =>
  ({
    appointment: {
      findMany: async ({ where }: any) =>
        (where.doctorId ? booked.doctor : booked.patient).map((startAt) => ({
          startAt,
        })),
    },
  }) as unknown as Db;
const emptyDb = fakeDb({ doctor: [], patient: [] });

describe("daySlots", () => {
  it("Nadia Wed 16 Dec: 10:00..12:30, 6 slots", () => {
    expect(daySlots(nadia, "2026-12-16").map((s) => s.timeStr)).toEqual([
      "10:00", "10:30", "11:00", "11:30", "12:00", "12:30",
    ]);
  });
  it("Kashif Wed 16 Dec: 15:00..17:30, 6 slots", () => {
    expect(daySlots(kashif, "2026-12-16").map((s) => s.timeStr)).toEqual([
      "15:00", "15:30", "16:00", "16:30", "17:00", "17:30",
    ]);
  });
  it("Amna Thu 17 Dec: 11:00..13:30, 6 slots", () => {
    expect(daySlots(amna, "2026-12-17").map((s) => s.timeStr)).toEqual([
      "11:00", "11:30", "12:00", "12:30", "13:00", "13:30",
    ]);
  });
  it("weekend is empty for everyone", () => {
    for (const d of [nadia, kashif, amna]) {
      expect(daySlots(d, "2026-12-19")).toEqual([]); // Saturday
      expect(daySlots(d, "2026-12-20")).toEqual([]); // Sunday
    }
  });
  it("off-days are empty", () => {
    expect(daySlots(kashif, "2026-12-17")).toEqual([]); // Thu, Kashif Mon/Wed/Fri
    expect(daySlots(amna, "2026-12-16")).toEqual([]); // Wed, Amna Tue/Thu
    expect(isWorkingDay(nadia, "2026-12-18")).toBe(true); // Friday
    expect(isWorkingDay(amna, "2026-12-18")).toBe(false);
  });
  it("slot startAtUtc is the UTC instant of the PKT wall time", () => {
    const slot = daySlots(nadia, "2026-12-18").find((s) => s.timeStr === "11:00")!;
    expect(slot.startAtUtc.toISOString()).toBe("2026-12-18T06:00:00.000Z");
  });
});

describe("labels and aliases", () => {
  it("minutesLabel", () => {
    expect(minutesLabel(600)).toBe("10:00");
    expect(minutesLabel(660)).toBe("11:00");
    expect(minutesLabel(1050)).toBe("17:30");
  });
  it("doctorDaysLabel", () => {
    expect(doctorDaysLabel(kashif)).toBe("Mondays, Wednesdays and Fridays");
    expect(doctorDaysLabel(amna)).toBe("Tuesdays and Thursdays");
    expect(doctorDaysLabel(nadia)).toBe(
      "Mondays, Tuesdays, Wednesdays, Thursdays and Fridays",
    );
  });
  it("doctorFromText aliases with word boundaries", () => {
    expect(doctorFromText("book me with the dentist")).toBe("kashif");
    expect(doctorFromText("Dr. Nadia please")).toBe("nadia");
    expect(doctorFromText("my bacha is sick, paediatrician?")).toBe("amna");
    expect(doctorFromText("general physician tomorrow")).toBe("nadia");
    expect(doctorFromText("daant mein dard hai")).toBe("kashif");
    expect(doctorFromText("hello there")).toBeUndefined();
  });
});

describe("freeSlots (fake Db)", () => {
  it("excludes doctor-booked and patient-conflicting slots", async () => {
    const db = fakeDb({
      doctor: [pktToUtc("2026-12-18", "11:00")],
      patient: [pktToUtc("2026-12-18", "11:30")],
    });
    const free = await freeSlots(nadia, "2026-12-18", { patientId: "p1", db });
    expect(free.map((s) => s.timeStr)).toEqual(["10:00", "10:30", "12:00", "12:30"]);
  });
  it("past day has no free slots", async () => {
    expect(await freeSlots(nadia, "2026-12-14", { db: emptyDb })).toEqual([]);
  });
  it("today's slots after clinic-now (09:00) are bookable", async () => {
    const free = await freeSlots(nadia, "2026-12-15", { db: emptyDb });
    expect(free).toHaveLength(6);
    expect(free[0].startAtUtc.getTime()).toBeGreaterThan(clinicNowUtc().getTime());
  });
});

describe("nearestAlternatives (fake Db)", () => {
  it("Saturday desire offers Mon/Tue/Wed at the desired time, never weekend", async () => {
    const alts = await nearestAlternatives(nadia, pktToUtc("2026-12-19", "11:00"), {
      db: emptyDb,
    });
    expect(alts.map((a) => a.dateStr)).toEqual([
      "2026-12-21", "2026-12-22", "2026-12-23",
    ]);
    expect(alts.every((a) => a.timeLabel === "11:00")).toBe(true);
  });
  it("off-day desire for Amna offers only Tue/Thu", async () => {
    const alts = await nearestAlternatives(amna, pktToUtc("2026-12-16", "11:00"), {
      db: emptyDb,
    });
    expect(alts.map((a) => a.dateStr)).toEqual([
      "2026-12-17", "2026-12-22", "2026-12-24",
    ]);
  });
  it("same-day alternatives are closest-first and skip taken slots", async () => {
    const db = fakeDb({ doctor: [pktToUtc("2026-12-18", "11:00")], patient: [] });
    const alts = await nearestAlternatives(nadia, pktToUtc("2026-12-18", "11:00"), {
      db,
    });
    expect(alts.map((a) => a.timeLabel)).toEqual(["10:30", "11:30", "10:00"]);
    expect(alts.every((a) => a.dateStr === "2026-12-18")).toBe(true);
  });
  it("never returns past slots", async () => {
    const alts = await nearestAlternatives(nadia, pktToUtc("2026-12-14", "11:00"), {
      db: emptyDb,
    });
    expect(alts.length).toBeGreaterThan(0);
    for (const alt of alts) {
      expect(new Date(alt.startAtIso).getTime()).toBeGreaterThan(
        clinicNowUtc().getTime(),
      );
    }
  });
  it("part-of-day filter applies", async () => {
    const alts = await nearestAlternatives(kashif, pktToUtc("2026-12-16", "16:00"), {
      db: emptyDb,
      partOfDay: "evening",
    });
    expect(alts.every((a) => a.timeLabel >= "17:00")).toBe(true);
  });
});
