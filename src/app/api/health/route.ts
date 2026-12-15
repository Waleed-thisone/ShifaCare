import { clinicToday } from "@/lib/clinic-date";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";

export const runtime = "nodejs";

// Public health probe (MASTER_PLAN §5.2, §7). Never throws, never leaks secrets.
export async function GET(): Promise<Response> {
  let dbOk = false;
  let indexOk = false;
  let dbError: string | null = null;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbOk = true;
    const rows = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes
      WHERE indexname IN ('appointments_doctor_slot_booked', 'appointments_patient_slot_booked')`;
    indexOk = rows.length === 2;
  } catch (e) {
    dbOk = false;
    indexOk = false;
    // Error code only (e.g. Prisma P1000) — never the message or URL.
    const err = e as { code?: unknown; errorCode?: unknown; name?: unknown };
    const code = err?.errorCode ?? err?.code;
    dbError = typeof code === "string" ? code : typeof err?.name === "string" ? err.name : "DB_ERROR";
    console.error("health db check failed:", dbError);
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
    ...(dbError ? { dbError } : {}),
    version: "1.0.0",
  });
}
