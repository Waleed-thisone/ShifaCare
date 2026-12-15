import { z } from "zod";
import {
  ApiError,
  errorResponse,
  sessionCookieHeader,
  signSession,
  verifyPassword,
} from "@/lib/auth";
import {
  clinicToday,
  formatClinicDateShort,
  formatLong,
} from "@/lib/clinic-date";
import { prisma } from "@/lib/db";
import type { Role, UserDTO } from "@/lib/types";

export const runtime = "nodejs";

const BodySchema = z.object({
  email: z.string().trim().min(1).max(200),
  password: z.string().min(1).max(200),
});

export async function POST(req: Request): Promise<Response> {
  try {
    const body = BodySchema.parse(await req.json().catch(() => null));
    const email = body.email.toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email },
      include: { doctor: { select: { slug: true } } },
    });
    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }
    const token = await signSession({
      sub: user.id,
      role: user.role as Role,
      name: user.name,
      ...(user.doctorId ? { doctorId: user.doctorId } : {}),
    });
    const dto: UserDTO = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role as Role,
      ...(user.doctor ? { doctorSlug: user.doctor.slug } : {}),
    };
    return Response.json(
      {
        user: dto,
        clinicDateLabel: formatLong(clinicToday()),
        clinicDateShort: formatClinicDateShort(),
      },
      { headers: { "Set-Cookie": sessionCookieHeader(token) } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
