import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  confirmPending,
  declinePending,
  proposeBook,
  proposeCancel,
  proposeReschedule,
} from "@/lib/booking";
import { pktToUtc } from "@/lib/clinic-date";
import { prisma } from "@/lib/db";
import { seedDatabase } from "@/lib/seed";

// Booking integration tests (MASTER_PLAN §12.1). Guarded: the suite skips
// when DATABASE_URL is unreachable so `npm test` stays green without a DB.

async function probeDb(): Promise<boolean> {
  try {
    await Promise.race([
      // Probe the migrated schema, not just connectivity: pre-migration the
      // suite must skip, not fail.
      prisma.$queryRaw`SELECT 1 FROM "Doctor" LIMIT 1`,
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 3000)),
    ]);
    return true;
  } catch {
    return false;
  }
}

const dbAvailable = await probeDb();

describe.skipIf(!dbAvailable)("booking (DB integration)", () => {
  let bilalId: string;
  let hiraId: string;
  let usamaId: string;
  let rabiaId: string;
  let nadia: Awaited<ReturnType<typeof prisma.doctor.findFirstOrThrow>>;
  let amna: Awaited<ReturnType<typeof prisma.doctor.findFirstOrThrow>>;

  beforeAll(async () => {
    await seedDatabase();
    const user = async (email: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    bilalId = await user("bilal@shifacare.example");
    hiraId = await user("hira@shifacare.example");
    usamaId = await user("usama@shifacare.example");
    rabiaId = await user("rabia@shifacare.example");
    nadia = await prisma.doctor.findUniqueOrThrow({ where: { slug: "nadia" } });
    amna = await prisma.doctor.findUniqueOrThrow({ where: { slug: "amna" } });
  });

  afterAll(async () => {
    await seedDatabase(); // leave the DB exactly as seeded
  });

  it("propose does not mutate; decline is a no-op", async () => {
    const changesBefore = await prisma.changeLog.count();
    const result = await proposeReschedule(
      bilalId,
      "seed-bilal",
      pktToUtc("2026-12-18", "11:00"),
      "en",
    );
    expect(result.outcome).toBe("ok");
    expect(result.card?.type).toBe("reschedule");
    expect(result.appointmentsChanged).toBe(false);

    const appt = await prisma.appointment.findUniqueOrThrow({
      where: { id: "seed-bilal" },
    });
    expect(appt.startAt.toISOString()).toBe(pktToUtc("2026-12-17", "11:00").toISOString());
    expect(await prisma.changeLog.count()).toBe(changesBefore);

    const declined = await declinePending(bilalId, result.card!.pendingId, "en");
    expect(declined.appointmentsChanged).toBe(false);
    const after = await prisma.appointment.findUniqueOrThrow({
      where: { id: "seed-bilal" },
    });
    expect(after.startAt.toISOString()).toBe(appt.startAt.toISOString());
    const pending = await prisma.pendingAction.findUniqueOrThrow({
      where: { id: result.card!.pendingId },
    });
    expect(pending.state).toBe("DECLINED");
  });

  it("confirm mutates, writes ChangeLog, and is idempotent", async () => {
    const proposal = await proposeReschedule(
      bilalId,
      "seed-bilal",
      pktToUtc("2026-12-18", "11:00"),
      "en",
    );
    const pendingId = proposal.card!.pendingId;
    const confirmed = await confirmPending(bilalId, pendingId, "en");
    expect(confirmed.outcome).toBe("ok");
    expect(confirmed.appointmentsChanged).toBe(true);
    expect(confirmed.reply).toContain("Friday 18 December 2026");

    const appt = await prisma.appointment.findUniqueOrThrow({
      where: { id: "seed-bilal" },
    });
    expect(appt.startAt.toISOString()).toBe(pktToUtc("2026-12-18", "11:00").toISOString());

    const log = await prisma.changeLog.findFirstOrThrow({
      where: { appointmentId: "seed-bilal", action: "RESCHEDULED" },
      orderBy: { createdAt: "desc" },
    });
    expect(log.oldStartAt?.toISOString()).toBe(pktToUtc("2026-12-17", "11:00").toISOString());
    expect(log.newStartAt?.toISOString()).toBe(pktToUtc("2026-12-18", "11:00").toISOString());
    expect(log.byRole).toBe("PATIENT");

    const changesAfter = await prisma.changeLog.count();
    const again = await confirmPending(bilalId, pendingId, "en");
    expect(again.appointmentsChanged).toBe(true);
    expect(again.reply).toBe(confirmed.reply);
    expect(await prisma.changeLog.count()).toBe(changesAfter);
  });

  it("double-book is blocked with alternatives and creates nothing", async () => {
    const result = await proposeBook(
      hiraId,
      nadia,
      pktToUtc("2026-12-18", "11:00"), // Bilal's new slot
      "en",
    );
    expect(result.outcome).toBe("slot_taken");
    expect(result.card).toBeNull();
    expect(result.alternatives.length).toBeGreaterThan(0);
    expect(
      await prisma.pendingAction.count({ where: { patientId: hiraId, state: "OPEN" } }),
    ).toBe(0);
    expect(await prisma.appointment.count({ where: { patientId: hiraId } })).toBe(0);
  });

  it("reschedule frees the old slot for another patient", async () => {
    const proposal = await proposeBook(
      usamaId,
      nadia,
      pktToUtc("2026-12-17", "11:00"), // Bilal's old slot
      "en",
    );
    expect(proposal.outcome).toBe("ok");
    const confirmed = await confirmPending(usamaId, proposal.card!.pendingId, "en");
    expect(confirmed.appointmentsChanged).toBe(true);
  });

  it("weekend and patient-conflict rejections carry alternatives", async () => {
    const closed = await proposeBook(hiraId, nadia, pktToUtc("2026-12-19", "11:00"), "en");
    expect(closed.outcome).toBe("closed");
    expect(closed.alternatives[0]?.dateStr).toBe("2026-12-21");

    // Rabia holds Amna Thu 17 Dec 11:00; Nadia at the same instant conflicts.
    const conflict = await proposeBook(rabiaId, nadia, pktToUtc("2026-12-17", "11:00"), "en");
    // Usama just took Nadia Thu 11:00 above, so patient-conflict is checked
    // before slot-taken and must win (§6.4 order).
    expect(conflict.outcome).toBe("patient_conflict");
    expect(conflict.alternatives.length).toBeGreaterThan(0);
  });

  it("cancel frees the slot", async () => {
    const proposal = await proposeCancel(rabiaId, "seed-rabia", "en");
    expect(proposal.card?.type).toBe("cancel");
    const confirmed = await confirmPending(rabiaId, proposal.card!.pendingId, "en");
    expect(confirmed.appointmentsChanged).toBe(true);
    const appt = await prisma.appointment.findUniqueOrThrow({
      where: { id: "seed-rabia" },
    });
    expect(appt.status).toBe("CANCELLED");

    const rebook = await proposeBook(hiraId, amna, pktToUtc("2026-12-17", "11:00"), "en");
    expect(rebook.outcome).toBe("ok");
    await declinePending(hiraId, rebook.card!.pendingId, "en");
  });
});
