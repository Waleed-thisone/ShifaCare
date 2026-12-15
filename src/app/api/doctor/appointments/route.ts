import { errorResponse, requireRole } from "@/lib/auth";
import { clinicNowUtc } from "@/lib/clinic-date";
import { prisma } from "@/lib/db";
import { APPT_INCLUDE, toAppointmentDTO } from "@/lib/serialize";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<Response> {
  try {
    const session = await requireRole(req, ["DOCTOR"]);
    // SPEC-NOTE: a doctor session without doctorId sees an empty list.
    if (!session.doctorId) return Response.json({ appointments: [] });
    const appointments = await prisma.appointment.findMany({
      where: {
        doctorId: session.doctorId,
        status: "BOOKED",
        startAt: { gt: clinicNowUtc() },
      },
      include: APPT_INCLUDE,
      orderBy: { startAt: "asc" },
    });
    return Response.json({ appointments: appointments.map(toAppointmentDTO) });
  } catch (e) {
    return errorResponse(e);
  }
}
