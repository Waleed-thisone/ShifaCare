import { z } from "zod";
import { requireRole, errorResponse } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { confirmPending } from "@/lib/booking";
import { clearDraft } from "@/lib/draft";
import { lastUserLanguage, persistAssistant } from "@/lib/chat-engine";

export const runtime = "nodejs";

const input = z.object({ pendingId: z.string().min(1) });

export async function POST(req: Request) {
  try {
    const session = await requireRole(req, ["PATIENT"]);
    const { pendingId } = input.parse(await req.json());
    const lang = await lastUserLanguage(session.sub);
    const before = await prisma.pendingAction.findFirst({
      where: { id: pendingId, patientId: session.sub }, select: { state: true },
    });
    const result = await confirmPending(session.sub, pendingId, lang);
    await clearDraft(session.sub);
    // Persist the reply for refresh; skip on idempotent double-click replays.
    if (before?.state === "OPEN") await persistAssistant(session.sub, result, lang);
    return Response.json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
