// Typed API client (MASTER_PLAN §7 + §10.7). All calls same-origin with credentials.
import type {
  AlternativeDTO,
  AppointmentDTO,
  ChatResult,
  DoctorDTO,
  ErrorCode,
  HistoryEntry,
  HistoryMessage,
  Role,
  StreamEvent,
  UserDTO,
} from "@/lib/types";

export class ApiError extends Error {
  code: ErrorCode;
  status: number;
  constructor(code: ErrorCode, message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
  static from(body: unknown, status: number): ApiError {
    const err = (body as { error?: { code?: ErrorCode; message?: string } } | null)?.error;
    return new ApiError(err?.code ?? "INTERNAL", err?.message ?? "Something went wrong. Please retry.", status);
  }
}

export function roleHome(role: Role): string {
  return role === "RECEPTION" ? "/reception" : role === "DOCTOR" ? "/doctor" : "/patient";
}

function redirectToLogin() {
  if (typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.href = "/login";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: "include",
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
      ...init,
    });
  } catch {
    throw new ApiError("INTERNAL", "Connection problem. Please retry.", 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && path !== "/api/login") redirectToLogin();
    throw ApiError.from(body, res.status);
  }
  return body as T;
}

export interface SessionResponse {
  user: UserDTO;
  clinicDateLabel: string;
  clinicDateShort: string;
}

export interface HealthResponse {
  ok: boolean;
  dbOk: boolean;
  indexOk: boolean;
  clinicDate: string;
  aiKeysAvailable?: number;
  version?: string;
}

export function login(email: string, password: string): Promise<SessionResponse> {
  return request("/api/login", { method: "POST", body: JSON.stringify({ email, password }) });
}

export function logout(): Promise<{ ok: true }> {
  return request("/api/logout", { method: "POST" });
}

export function me(): Promise<SessionResponse> {
  return request("/api/me");
}

export function health(): Promise<HealthResponse> {
  return request("/api/health");
}

export function myAppointments(): Promise<{ appointments: AppointmentDTO[] }> {
  return request("/api/my-appointments");
}

export function chatHistory(): Promise<{ messages: HistoryMessage[] }> {
  return request("/api/chat/history");
}

export async function streamChat(
  message: string,
  onStage: (t: string) => void,
  signal?: AbortSignal,
): Promise<ChatResult> {
  let res: Response;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      credentials: "include",
      signal,
      headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
      body: JSON.stringify({ message }),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError("INTERNAL", "Connection problem. Please retry.", 0);
  }
  if (res.status === 401) {
    redirectToLogin();
    throw new ApiError("UNAUTHENTICATED", "Session expired", 401);
  }
  if (!(res.headers.get("content-type") ?? "").includes("ndjson")) {
    // JSON fallback (buffered proxy / error)
    const body = await res.json().catch(() => null);
    if (!res.ok) throw ApiError.from(body, res.status);
    return body as ChatResult;
  }
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let result: ChatResult | null = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    for (let i; (i = buf.indexOf("\n")) >= 0; ) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const ev = JSON.parse(line) as StreamEvent;
      if (ev.type === "stage") onStage(ev.text);
      else if (ev.type === "result") {
        const { type, ...r } = ev;
        void type;
        result = r as ChatResult;
      } else if (ev.type === "error") throw new ApiError(ev.error.code, ev.error.message, 500);
    }
  }
  if (!result) throw new ApiError("INTERNAL", "No response from the assistant.", 500);
  return result;
}

export const sendChat = streamChat;

export function confirmPending(pendingId: string): Promise<ChatResult> {
  return request("/api/chat/confirm", { method: "POST", body: JSON.stringify({ pendingId }) });
}

export function declinePending(pendingId: string): Promise<ChatResult> {
  return request("/api/chat/decline", { method: "POST", body: JSON.stringify({ pendingId }) });
}

export function pickAlternative(args: {
  alt: AlternativeDTO;
  mode: "book" | "reschedule";
  appointmentId?: string;
}): Promise<ChatResult> {
  return request("/api/chat/pick-alternative", {
    method: "POST",
    body: JSON.stringify({
      doctorSlug: args.alt.doctorSlug,
      dateStr: args.alt.dateStr,
      timeLabel: args.alt.timeLabel,
      mode: args.mode,
      appointmentId: args.appointmentId,
    }),
  });
}

export function receptionAppointments(): Promise<{
  appointments: AppointmentDTO[];
  doctors: DoctorDTO[];
}> {
  return request("/api/reception/appointments");
}

export function receptionHistory(): Promise<{ entries: HistoryEntry[] }> {
  return request("/api/reception/history");
}

export function resetDemo(): Promise<{ ok: true }> {
  return request("/api/reception/reset", { method: "POST" });
}

export function doctorAppointments(): Promise<{ appointments: AppointmentDTO[] }> {
  return request("/api/doctor/appointments");
}
