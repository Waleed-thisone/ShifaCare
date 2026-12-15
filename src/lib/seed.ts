import { hashPassword } from "@/lib/auth";
import { pktToUtc } from "@/lib/clinic-date";
import { DEMO_PASSWORD, DEMO_USERS, DOCTORS, SEED_APPOINTMENTS } from "@/lib/constants";
import { prisma } from "@/lib/db";

// Seed + demo reset (MASTER_PLAN §5.3). One function used by prisma/seed.ts
// and POST /api/reception/reset. Restores exactly the §1.4 seed.
export async function seedDatabase(): Promise<void> {
  let cachedHash: string | undefined;
  const demoHash = async () => {
    // Hash only when a user actually needs creating (bcrypt is slow).
    cachedHash ??= await hashPassword(DEMO_PASSWORD);
    return cachedHash;
  };

  await prisma.$transaction(
    async (tx) => {
      const doctorIdBySlug = new Map<string, string>();
      for (const doc of DOCTORS) {
        const row = await tx.doctor.upsert({
          where: { slug: doc.slug },
          update: {
            name: doc.name,
            speciality: doc.speciality,
            gender: doc.gender,
            workingDays: doc.workingDays,
            startMinute: doc.startMinute,
            endMinute: doc.endMinute,
          },
          create: {
            slug: doc.slug,
            name: doc.name,
            speciality: doc.speciality,
            gender: doc.gender,
            workingDays: doc.workingDays,
            startMinute: doc.startMinute,
            endMinute: doc.endMinute,
          },
        });
        doctorIdBySlug.set(doc.slug, row.id);
      }

      const userIdByEmail = new Map<string, string>();
      for (const user of DEMO_USERS) {
        const doctorId = user.doctorSlug
          ? (doctorIdBySlug.get(user.doctorSlug) ?? null)
          : null;
        const existing = await tx.user.findUnique({ where: { email: user.email } });
        const row = existing
          ? await tx.user.update({
              where: { email: user.email },
              data: { name: user.name, role: user.role, doctorId },
            })
          : await tx.user.create({
              data: {
                email: user.email,
                passwordHash: await demoHash(),
                name: user.name,
                role: user.role,
                doctorId,
              },
            });
        userIdByEmail.set(user.email, row.id);
      }

      await tx.changeLog.deleteMany();
      await tx.pendingAction.deleteMany();
      await tx.chatMessage.deleteMany();
      await tx.chatState.deleteMany();
      await tx.appointment.deleteMany();

      const receptionId = userIdByEmail.get("reception@shifacare.example");
      if (!receptionId) throw new Error("Seed failed: reception user missing.");

      for (const seed of SEED_APPOINTMENTS) {
        const patientId = userIdByEmail.get(seed.patientEmail);
        const doctorId = doctorIdBySlug.get(seed.doctorSlug);
        if (!patientId || !doctorId) {
          throw new Error(`Seed failed: unresolved seed appointment ${seed.id}.`);
        }
        const startAt = pktToUtc(seed.dateStr, seed.timeStr);
        await tx.appointment.create({
          data: {
            id: seed.id,
            patientId,
            doctorId,
            startAt,
            status: "BOOKED",
            forChild: seed.forChild,
          },
        });
        await tx.changeLog.create({
          data: {
            appointmentId: seed.id,
            action: "BOOKED",
            newStartAt: startAt,
            byUserId: receptionId,
            byRole: "RECEPTION",
            note: "Seed data",
          },
        });
      }
    },
    { maxWait: 10_000, timeout: 30_000 },
  );
}
