import { z } from "zod";
import { errorResponse, requireRole } from "@/lib/auth";
import { addDays, pktToUtc } from "@/lib/clinic-date";
import { DOCTORS } from "@/lib/constants";
import { prisma } from "@/lib/db";
import { APPT_INCLUDE, toAppointmentDTO, toDoctorDTO } from "@/lib/serialize";

export const runtime = "nodejs";

const QuerySchema = z.object({
  doctorSlug: z.string().trim().min(1).max(50).optional(),
  dateStr: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export async function GET(req: Request): Promise<Response> {
  try {
    await requireRole(req, ["RECEPTION"]);
    const url = new URL(req.url);
    const query = QuerySchema.parse({
      doctorSlug: url.searchParams.get("doctorSlug") ?? undefined,
      dateStr: url.searchParams.get("dateStr") ?? undefined,
    });

    const appointments = await prisma.appointment.findMany({
      where: {
        ...(query.doctorSlug ? { doctor: { slug: query.doctorSlug } } : {}),
        ...(query.dateStr
          ? {
              startAt: {
                gte: pktToUtc(query.dateStr, "00:00"),
                lt: pktToUtc(addDays(query.dateStr, 1), "00:00"),
              },
            }
          : {}),
      },
      include: APPT_INCLUDE,
      orderBy: { startAt: "asc" },
    });

    const doctors = await prisma.doctor.findMany();
    const order = new Map(DOCTORS.map((d, i) => [d.slug, i]));
    doctors.sort((a, b) => (order.get(a.slug) ?? 99) - (order.get(b.slug) ?? 99));

    return Response.json({
      appointments: appointments.map(toAppointmentDTO),
      doctors: doctors.map(toDoctorDTO),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
