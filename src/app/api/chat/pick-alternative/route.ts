import { z } from "zod";
import { requireRole, errorResponse, ApiError } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { pktToUtc } from "@/lib/clinic-date";
import { proposeBook, proposeReschedule } from "@/lib/booking";
import { clearDraft, saveDraft } from "@/lib/draft";
import { lastUserLanguage, persistAssistant } from "@/lib/chat-engine";

export const runtime = "nodejs";

const input = z.object({
  doctorSlug: z.string().min(1),
  dateStr: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timeLabel: z.string().regex(/^\d{2}:\d{2}$/),
  mode: z.enum(["book", "reschedule"]),
  appointmentId: z.string().min(1).optional(),
});

export async function POST(req: Request) {
  try {
    const session = await requireRole(req, ["PATIENT"]);
    const body = input.parse(await req.json());
    const lang = await lastUserLanguage(session.sub);
    // Re-validate everything server-side; client labels are never trusted.
    const doctor = await prisma.doctor.findUnique({ where: { slug: body.doctorSlug } });
    if (!doctor) throw new ApiError(404, "NOT_FOUND", "Doctor not found.");
    const startAtUtc = pktToUtc(body.dateStr, body.timeLabel);

    let result;
    if (body.mode === "reschedule") {
      if (!body.appointmentId) throw new ApiError(400, "VALIDATION", "appointmentId is required to reschedule.");
      result = await proposeReschedule(session.sub, body.appointmentId, startAtUtc, lang);
    } else {
      result = await proposeBook(session.sub, doctor, startAtUtc, lang);
    }

    if (result.card) {
      await clearDraft(session.sub);
    } else if (result.alternatives.length) {
      await saveDraft(session.sub, {
        intent: body.mode, mode: body.mode, appointmentId: body.appointmentId,
        doctorSlug: body.doctorSlug, dateStr: body.dateStr, timeStr: body.timeLabel,
        lastAlternatives: result.alternatives,
      });
    }
    await persistAssistant(session.sub, result, lang);
    return Response.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
