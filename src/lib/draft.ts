import { prisma } from "./db";
import type { Parsed } from "./parser";
import type { AlternativeDTO } from "./types";

// Slot-filling memory in ChatState (MASTER_PLAN §6.6).
export interface Draft {
  intent?: string;
  doctorSlug?: string;
  dateStr?: string;
  oldDateStr?: string;
  timeStr?: string;
  partOfDay?: string;
  appointmentId?: string;
  forChild?: boolean;
  mode?: "book" | "reschedule";
  lastAlternatives?: AlternativeDTO[];
  updatedAt?: string;
}

const MAX_AGE_MS = 15 * 60 * 1000;

export async function loadDraft(patientId: string): Promise<Draft> {
  const row = await prisma.chatState.findUnique({ where: { patientId } });
  if (!row) return {};
  if (Date.now() - row.updatedAt.getTime() > MAX_AGE_MS) {
    await clearDraft(patientId);
    return {};
  }
  return (row.draft ?? {}) as Draft;
}

export async function saveDraft(patientId: string, draft: Draft): Promise<void> {
  const data = { ...draft, updatedAt: new Date().toISOString() } as object;
  await prisma.chatState.upsert({
    where: { patientId },
    create: { patientId, draft: data },
    update: { draft: data },
  });
}

export async function clearDraft(patientId: string): Promise<void> {
  await prisma.chatState.deleteMany({ where: { patientId } });
}

/** Merge a parsed message into the draft. A new explicit intent of a
 *  different kind replaces the draft; fragments/unknown fill fields. */
export function mergeDraft(draft: Draft, parsed: Parsed): Draft {
  const fields: Draft = {};
  if (parsed.doctorSlug) fields.doctorSlug = parsed.doctorSlug;
  if (parsed.dateStr) fields.dateStr = parsed.dateStr;
  if (parsed.oldDateStr) fields.oldDateStr = parsed.oldDateStr;
  if (parsed.timeStr) fields.timeStr = parsed.timeStr;
  if (parsed.partOfDay) fields.partOfDay = parsed.partOfDay;
  if (parsed.forChild) fields.forChild = true;
  if (parsed.appointmentId) fields.appointmentId = parsed.appointmentId;

  const replacing =
    parsed.intent !== "unknown" &&
    parsed.intent !== "pick_alternative" &&
    draft.intent !== undefined &&
    draft.intent !== parsed.intent;

  const merged: Draft = replacing
    ? { ...fields, intent: parsed.intent }
    : { ...draft, ...fields, intent: parsed.intent === "unknown" ? draft.intent : parsed.intent };

  if (merged.intent === "book") merged.mode = "book";
  if (merged.intent === "reschedule") merged.mode = "reschedule";
  return merged;
}
