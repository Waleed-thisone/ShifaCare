import { clearCookieHeader, errorResponse } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(): Promise<Response> {
  try {
    return Response.json(
      { ok: true },
      { headers: { "Set-Cookie": clearCookieHeader() } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
