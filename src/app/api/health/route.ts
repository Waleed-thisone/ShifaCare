import { clinicToday } from "@/lib/clinic-date";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";

export const runtime = "nodejs";

// Public health probe (MASTER_PLAN §5.2, §7). Never throws, never leaks secrets.
export async function GET(): Promise<Response> {
  let dbOk = false;
  let indexOk = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbOk = true;
    const rows = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes
      WHERE indexname IN ('appointments_doctor_slot_booked', 'appointments_patient_slot_booked')`;
    indexOk = rows.length === 2;
  } catch {
    dbOk = false;
    indexOk = false;
  }
  const aiKeysAvailable = env.AI_API_KEYS.split(",")
    .map((k) => k.trim())
    .filter(Boolean).length;
  return Response.json({
    ok: dbOk && indexOk,
    dbOk,
    indexOk,
    clinicDate: clinicToday(),
    aiKeysAvailable,
    version: "1.0.0",
  });
}
