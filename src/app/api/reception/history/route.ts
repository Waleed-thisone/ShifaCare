import { errorResponse, requireRole } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { toHistoryEntry } from "@/lib/serialize";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<Response> {
  try {
    await requireRole(req, ["RECEPTION"]);
    const changes = await prisma.changeLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        appointment: { include: { patient: true, doctor: true } },
      },
    });
    return Response.json({ entries: changes.map(toHistoryEntry) });
  } catch (e) {
    return errorResponse(e);
  }
}
