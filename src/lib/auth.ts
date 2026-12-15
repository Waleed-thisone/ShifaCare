import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { ZodError } from "zod";
import { env } from "@/lib/env";
import type { ErrorCode, Role } from "@/lib/types";

// Auth + API error plumbing (MASTER_PLAN §6.10, §7).

export class ApiError extends Error {
  status: number;
  code: ErrorCode;
  constructor(status: number, code: ErrorCode, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function toApiError(e: unknown): { code: ErrorCode; message: string } {
  if (e instanceof ApiError) return { code: e.code, message: e.message };
  if (e instanceof ZodError) {
    const first = e.issues[0];
    return { code: "VALIDATION", message: first?.message ?? "Invalid input." };
  }
  return { code: "INTERNAL", message: "Something went wrong. Please try again." };
}

export function errorResponse(e: unknown): Response {
  const { code, message } = toApiError(e);
  const status =
    e instanceof ApiError ? e.status : e instanceof ZodError ? 400 : 500;
  if (status >= 500) console.error("API error:", e);
  return Response.json({ error: { code, message } }, { status });
}

export async function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, 10);
}

export async function verifyPassword(pw: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(pw, hash);
  } catch {
    return false;
  }
}

export type SessionPayload = {
  sub: string;
  role: Role;
  name: string;
  doctorId?: string;
};

const secretKey = () => new TextEncoder().encode(env.SESSION_SECRET);
const SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 days, seconds

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secretKey());
}

const ROLES: Role[] = ["RECEPTION", "PATIENT", "DOCTOR"];

export async function verifySession(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey());
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    if (typeof payload.role !== "string" || !ROLES.includes(payload.role as Role)) return null;
    if (typeof payload.name !== "string") return null;
    return {
      sub: payload.sub,
      role: payload.role as Role,
      name: payload.name,
      ...(typeof payload.doctorId === "string" && payload.doctorId
        ? { doctorId: payload.doctorId }
        : {}),
    };
  } catch {
    return null;
  }
}

export const SESSION_COOKIE = "session";

export function sessionCookieHeader(token: string): string {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${SESSION_MAX_AGE}`,
  ];
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  return parts.join("; ");
}

export function clearCookieHeader(): string {
  const parts = [
    `${SESSION_COOKIE}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ];
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  return parts.join("; ");
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    try {
      out[name] = decodeURIComponent(value);
    } catch {
      out[name] = value;
    }
  }
  return out;
}

export async function requireAuth(req: Request): Promise<SessionPayload> {
  const token = parseCookies(req.headers.get("cookie"))[SESSION_COOKIE];
  const session = token ? await verifySession(token) : null;
  if (!session) throw new ApiError(401, "UNAUTHENTICATED", "Please log in.");
  return session;
}

export async function requireRole(req: Request, roles: Role[]): Promise<SessionPayload> {
  const session = await requireAuth(req);
  if (!roles.includes(session.role)) {
    throw new ApiError(403, "FORBIDDEN", "You do not have access to this.");
  }
  return session;
}
