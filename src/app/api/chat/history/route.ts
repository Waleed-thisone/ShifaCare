import { requireRole, errorResponse } from "@/lib/auth";
import { getHistory } from "@/lib/chat-engine";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const session = await requireRole(req, ["PATIENT"]);
    return Response.json({ messages: await getHistory(session.sub) });
  } catch (e) {
    return errorResponse(e);
  }
}
