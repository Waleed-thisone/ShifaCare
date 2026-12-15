import { errorResponse, requireRole } from "@/lib/auth";
import { seedDatabase } from "@/lib/seed";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  try {
    await requireRole(req, ["RECEPTION"]);
    await seedDatabase();
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
