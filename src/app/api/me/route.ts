import { ApiError, errorResponse, requireAuth } from "@/lib/auth";
import {
  clinicToday,
  formatClinicDateShort,
  formatLong,
} from "@/lib/clinic-date";
import { prisma } from "@/lib/db";
import type { Role, UserDTO } from "@/lib/types";

export const runtime = "nodejs";

export async function GET(req: Request): Promise<Response> {
  try {
    const session = await requireAuth(req);
    const user = await prisma.user.findUnique({
      where: { id: session.sub },
      include: { doctor: { select: { slug: true } } },
    });
    if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Please log in.");
    const dto: UserDTO = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role as Role,
      ...(user.doctor ? { doctorSlug: user.doctor.slug } : {}),
    };
    return Response.json({
      user: dto,
      clinicDateLabel: formatLong(clinicToday()),
      clinicDateShort: formatClinicDateShort(),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
