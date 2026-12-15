import { prisma } from "./db";
import { checkGuards, type GuardHit } from "./guards";
import { parseIntent, detectLanguage, type Parsed } from "./parser";
import { loadDraft, saveDraft, clearDraft, mergeDraft, type Draft } from "./draft";
import { aiExtract, mapExtracted } from "./ai";
import { env } from "./env";
import { t, type Lang } from "./templates";
import { doctorBySlug } from "./constants";
import {
  clinicNowUtc, pktToUtc, utcToPkt, formatLong, formatShort, weekdayOf,
} from "./clinic-date";
import { minutesToTime, partOfDayWindow, timeToMinutes, type PartOfDay } from "./clinic-time";
import { freeSlots, nearestAlternatives } from "./schedule";
import {
  proposeBook, proposeReschedule, proposeCancel,
  confirmPending, declinePending, getOpenPending,
} from "./booking";
import type { AlternativeDTO, ChatResult, HistoryMessage } from "./types";

// Orchestration (MASTER_PLAN §6.8): guards -> pending yes/no -> parser+draft
// -> AI only when low confidence -> code validates and proposes. Confirm is
// the only mutation, and it lives in booking.ts.

interface Upcoming {
  id: string; doctorId: string; doctorSlug: string; doctorName: string;
  dateStr: string; timeStr: string; startAt: Date;
}

async function upcomingAppointments(patientId: string): Promise<Upcoming[]> {
  const rows = await prisma.appointment.findMany({
    where: { patientId, status: "BOOKED", startAt: { gt: clinicNowUtc() } },
    include: { doctor: true },
    orderBy: { startAt: "asc" },
  });
  return rows.map((r) => {
    const pkt = utcToPkt(r.startAt);
    return {
      id: r.id, doctorId: r.doctorId, doctorSlug: r.doctor.slug, doctorName: r.doctor.name,
      dateStr: pkt.dateStr, timeStr: pkt.timeStr, startAt: r.startAt,
    };
  });
}

function listLines(appts: Upcoming[]): string {
  return appts.map((a) => `• ${a.doctorName} — ${formatLong(a.dateStr)} at ${a.timeStr}`).join("\n");
}

export async function lastUserLanguage(patientId: string): Promise<Lang> {
  const last = await prisma.chatMessage.findFirst({
    where: { patientId, role: "user" }, orderBy: { createdAt: "desc" },
  });
  return last?.language === "ur" ? "ur" : "en";
}

export async function persistAssistant(patientId: string, result: ChatResult, lang: Lang): Promise<void> {
  await prisma.chatMessage.create({
    data: {
      patientId, role: "assistant", content: result.reply, language: lang,
      pendingId: result.card?.pendingId ?? null,
      meta: {
        card: result.card, alternatives: result.alternatives,
        cardState: result.card?.state ?? null,
        mode: result.mode ?? null, appointmentId: result.appointmentId ?? null,
      } as object,
    },
  });
}

function result(partial: Partial<ChatResult> & { reply: string }, lang: Lang): ChatResult {
  return {
    card: null, alternatives: [], appointmentsChanged: false,
    outcome: "need_info", language: lang, ...partial,
  };
}

function slotToAlternative(
  slot: { dateStr: string; timeStr: string; startAtUtc: Date },
  doctorSlug: string, doctorName: string,
): AlternativeDTO {
  return {
    doctorSlug, doctorName, dateStr: slot.dateStr,
    dateLabel: formatLong(slot.dateStr), dateShort: formatShort(slot.dateStr),
    timeLabel: slot.timeStr, startAtIso: slot.startAtUtc.toISOString(),
  };
}

async function guardReply(hit: GuardHit, patientId: string, lang: Lang): Promise<ChatResult> {
  if (hit === "emergency") return result({ reply: t("emergency", lang), outcome: "guard" }, lang);
  if (hit === "medical") return result({ reply: t("medical", lang), outcome: "guard" }, lang);
  const appts = await upcomingAppointments(patientId);
  const own = appts.length ? listLines(appts) : t("noAppointments", lang);
  return result({ reply: `${t("privacy", lang)}\n${own}`, outcome: "guard" }, lang);
}

function resolveTarget(appts: Upcoming[], draft: Draft, forCancel = false): Upcoming | "ambiguous" | null {
  if (draft.appointmentId) {
    const byId = appts.find((a) => a.id === draft.appointmentId);
    if (byId) return byId;
  }
  if (appts.length === 0) return null;
  if (appts.length === 1) return appts[0];
  let candidates = appts;
  if (draft.doctorSlug) {
    const byDoctor = candidates.filter((a) => a.doctorSlug === draft.doctorSlug);
    if (byDoctor.length) candidates = byDoctor;
  }
  const dateKey = draft.oldDateStr ?? (forCancel ? draft.dateStr : undefined);
  if (dateKey) {
    const byDate = candidates.filter((a) => a.dateStr === dateKey);
    if (byDate.length) candidates = byDate;
  }
  return candidates.length === 1 ? candidates[0] : "ambiguous";
}

export async function handleMessage(
  patientId: string, text: string, emit: (stageText: string) => void,
): Promise<ChatResult> {
  // Language: detected, falling back to the last user message for short
  // fragments ("haan", "Friday") that carry no language signal of their own.
  let lang: Lang = detectLanguage(text);
  if (lang === "en" && text.trim().split(/\s+/).length <= 3) {
    lang = await lastUserLanguage(patientId);
    if (detectLanguage(text) === "ur") lang = "ur";
  }
  await prisma.chatMessage.create({
    data: { patientId, role: "user", content: text, language: lang },
  });

  const finish = async (res: ChatResult, draftAction: Draft | "clear" | "keep"): Promise<ChatResult> => {
    const finalRes: ChatResult = { ...res, language: lang };
    if (draftAction === "clear") await clearDraft(patientId);
    else if (draftAction !== "keep") await saveDraft(patientId, draftAction);
    await persistAssistant(patientId, finalRes, lang);
    return finalRes;
  };

  const guard = checkGuards(text);
  if (guard) return finish(await guardReply(guard, patientId, lang), "keep");

  const [pending, appts, draft] = await Promise.all([
    getOpenPending(patientId), upcomingAppointments(patientId), loadDraft(patientId),
  ]);
  const ctx = {
    appointments: appts.map((a) => ({ id: a.id, doctorSlug: a.doctorSlug, dateStr: a.dateStr, timeStr: a.timeStr })),
    hasPending: Boolean(pending),
    lastAlternatives: draft.lastAlternatives,
  };
  let parsed: Parsed = parseIntent(text, ctx);
  if (parsed.language === "ur") lang = "ur";

  if (pending && parsed.intent === "confirm") {
    emit("Confirming your appointment…");
    return finish(await confirmPending(patientId, pending.id, lang), "clear");
  }
  if (pending && parsed.intent === "decline") {
    return finish(await declinePending(patientId, pending.id, lang), "clear");
  }
  if (!pending && (parsed.intent === "confirm" || parsed.intent === "decline")) {
    return finish(result({ reply: t("inactive", lang) }, lang), "keep");
  }

  emit("Understanding your request…");
  let merged = mergeDraft(draft, parsed);

  // SPEC-NOTE: a fragment filling an in-progress draft ("Friday" after
  // "move my appointment") routes from the draft without an AI call.
  const draftFilling = Boolean(draft.intent) && parsed.intent === "unknown" &&
    Boolean(parsed.dateStr || parsed.timeStr || parsed.doctorSlug || parsed.partOfDay);
  if (parsed.confidence === "low" && !draftFilling && env.AI_DISABLED !== "true") {
    emit("Understanding your request with the AI assistant…");
    const extracted = await aiExtract({
      message: text,
      myAppointments: appts.map((a, i) => ({ ref: i + 1, doctor: a.doctorSlug, date: a.dateStr, time: a.timeStr })),
      draft,
    });
    if (extracted) {
      parsed = mapExtracted(extracted, ctx);
      if (parsed.language === "ur") lang = "ur";
      if (parsed.intent === "emergency" || parsed.intent === "privacy_probe" || parsed.intent === "medical_advice") {
        const hit: GuardHit = parsed.intent === "privacy_probe" ? "privacy"
          : parsed.intent === "medical_advice" ? "medical" : "emergency";
        return finish(await guardReply(hit, patientId, lang), "keep");
      }
      if (pending && parsed.intent === "confirm") {
        emit("Confirming your appointment…");
        return finish(await confirmPending(patientId, pending.id, lang), "clear");
      }
      if (pending && parsed.intent === "decline") {
        return finish(await declinePending(patientId, pending.id, lang), "clear");
      }
      merged = mergeDraft(draft, parsed);
    }
  }

  const intent = merged.intent ?? "unknown";

  // After a proposal: clear on a card; keep alternatives pickable otherwise.
  const afterProposal = (res: ChatResult): Promise<ChatResult> => {
    if (res.card) return finish(res, "clear");
    if (res.alternatives.length) {
      return finish(res, {
        ...merged,
        mode: res.mode ?? merged.mode,
        appointmentId: res.appointmentId ?? merged.appointmentId,
        lastAlternatives: res.alternatives,
      });
    }
    return finish(res, merged);
  };

  if (intent === "list") {
    emit("Fetching your appointments…");
    const reply = appts.length
      ? `${t("listHeader", lang)}\n${listLines(appts)}`
      : t("noAppointments", lang);
    return finish(result({ reply, outcome: "ok" }, lang), "clear");
  }
  if (intent === "greeting") {
    const user = await prisma.user.findUnique({ where: { id: patientId } });
    return finish(result({ reply: t("greeting", lang, { name: user?.name ?? "" }), outcome: "ok" }, lang), "keep");
  }
  if (intent === "help") {
    return finish(result({ reply: t("help", lang), outcome: "ok" }, lang), "keep");
  }

  if (intent === "pick_alternative") {
    const alts = draft.lastAlternatives ?? [];
    const match = alts.find((a) =>
      a.timeLabel === merged.timeStr &&
      (!merged.dateStr || a.dateStr === merged.dateStr) &&
      (!merged.doctorSlug || a.doctorSlug === merged.doctorSlug));
    if (!match) return finish(result({ reply: t("parserFallback", lang) }, lang), draft);
    const doctor = await prisma.doctor.findUnique({ where: { slug: match.doctorSlug } });
    if (!doctor) return finish(result({ reply: t("parserFallback", lang) }, lang), draft);
    emit(`Checking ${doctor.name}'s availability on ${formatLong(match.dateStr)}…`);
    const startAt = pktToUtc(match.dateStr, match.timeLabel);
    if ((draft.mode ?? merged.mode) === "reschedule" && (draft.appointmentId ?? merged.appointmentId)) {
      return afterProposal(await proposeReschedule(
        patientId, (draft.appointmentId ?? merged.appointmentId)!, startAt, lang));
    }
    return afterProposal(await proposeBook(patientId, doctor, startAt, lang, { forChild: merged.forChild }));
  }

  if (intent === "book") {
    if (!merged.doctorSlug) return finish(result({ reply: t("askDoctor", lang) }, lang), merged);
    if (!merged.dateStr) return finish(result({ reply: t("askDate", lang) }, lang), merged);
    const doctor = await prisma.doctor.findUnique({ where: { slug: merged.doctorSlug } });
    const def = doctorBySlug(merged.doctorSlug);
    if (!doctor || !def) return finish(result({ reply: t("askDoctor", lang) }, lang), merged);

    if (!merged.timeStr) {
      const wd = weekdayOf(merged.dateStr);
      const working = wd !== 0 && wd !== 6 && def.workingDays.includes(wd);
      if (working) {
        emit(`Checking ${doctor.name}'s availability on ${formatLong(merged.dateStr)}…`);
        let slots = await freeSlots(doctor, merged.dateStr, { patientId });
        if (merged.partOfDay) {
          const win = partOfDayWindow(merged.partOfDay as PartOfDay);
          slots = slots.filter((s) => {
            const mins = timeToMinutes(s.timeStr);
            return mins >= win.fromMinute && mins < win.toMinute;
          });
        }
        if (slots.length) {
          const alternatives = slots.map((s) => slotToAlternative(s, doctor.slug, doctor.name));
          return finish(result({
            reply: t("askTime", lang, { doctor: doctor.name, dateLong: formatLong(merged.dateStr) }),
            alternatives, mode: "book",
          }, lang), { ...merged, mode: "book", lastAlternatives: alternatives });
        }
      }
      // Closed / off-day / full day: let validation explain with alternatives.
      merged = { ...merged, timeStr: minutesToTime(def.startMinute) };
    }
    const bookDate = merged.dateStr!;
    emit(`Checking ${doctor.name}'s availability on ${formatLong(bookDate)}…`);
    return afterProposal(await proposeBook(
      patientId, doctor, pktToUtc(bookDate, merged.timeStr!), lang, { forChild: merged.forChild }));
  }

  if (intent === "reschedule") {
    const target = resolveTarget(appts, merged);
    if (!target) return finish(result({ reply: t("noneToChange", lang) }, lang), "clear");
    if (target === "ambiguous") {
      return finish(result({
        reply: `${t("askWhich", lang)}\n${listLines(appts)}`,
      }, lang), merged);
    }
    const withTarget: Draft = { ...merged, appointmentId: target.id, doctorSlug: target.doctorSlug, mode: "reschedule" };
    if (!merged.dateStr) return finish(result({ reply: t("askDate", lang) }, lang), withTarget);

    const doctor = await prisma.doctor.findUnique({ where: { slug: target.doctorSlug } });
    if (!doctor) return finish(result({ reply: t("noneToChange", lang) }, lang), "clear");

    if (!merged.timeStr && merged.partOfDay) {
      emit(`Checking ${doctor.name}'s availability on ${formatLong(merged.dateStr)}…`);
      const win = partOfDayWindow(merged.partOfDay as PartOfDay);
      const slots = (await freeSlots(doctor, merged.dateStr, { excludeApptId: target.id, patientId }))
        .filter((s) => {
          const mins = timeToMinutes(s.timeStr);
          return mins >= win.fromMinute && mins < win.toMinute;
        });
      const alternatives = slots.length
        ? slots.map((s) => slotToAlternative(s, doctor.slug, doctor.name))
        : (await nearestAlternatives(
            doctor, pktToUtc(merged.dateStr, minutesToTime(win.fromMinute)),
            { excludeApptId: target.id, patientId, partOfDay: merged.partOfDay as PartOfDay },
          )).map((a) => ({
            doctorSlug: a.doctorSlug, doctorName: a.doctorName, dateStr: a.dateStr,
            dateLabel: a.dateLabel, dateShort: a.dateShort, timeLabel: a.timeLabel, startAtIso: a.startAtIso,
          }));
      return finish(result({
        reply: t("askTime", lang, { doctor: doctor.name, dateLong: formatLong(merged.dateStr) }),
        alternatives, mode: "reschedule", appointmentId: target.id,
      }, lang), { ...withTarget, lastAlternatives: alternatives });
    }

    const timeStr = merged.timeStr ?? target.timeStr;
    emit(`Checking ${doctor.name}'s availability on ${formatLong(merged.dateStr)}…`);
    return afterProposal(await proposeReschedule(
      patientId, target.id, pktToUtc(merged.dateStr, timeStr), lang));
  }

  if (intent === "cancel") {
    const target = resolveTarget(appts, merged, true);
    if (!target) return finish(result({ reply: t("noneToChange", lang) }, lang), "clear");
    if (target === "ambiguous") {
      return finish(result({
        reply: `${t("askWhich", lang)}\n${listLines(appts)}`,
      }, lang), merged);
    }
    emit("Preparing your confirmation…");
    return afterProposal(await proposeCancel(patientId, target.id, lang));
  }

  return finish(result({ reply: t("parserFallback", lang) }, lang), merged.intent ? merged : "keep");
}

export async function getHistory(patientId: string): Promise<HistoryMessage[]> {
  const rows = await prisma.chatMessage.findMany({
    where: { patientId }, orderBy: { createdAt: "desc" }, take: 50,
  });
  const messages = rows.reverse();
  const pendingIds = messages.map((m) => m.pendingId).filter((x): x is string => Boolean(x));
  const pendings = pendingIds.length
    ? await prisma.pendingAction.findMany({ where: { id: { in: pendingIds }, patientId } })
    : [];
  const byId = new Map(pendings.map((p) => [p.id, p]));

  return messages.map((m) => {
    const meta = (m.meta ?? {}) as {
      card?: ChatResult["card"]; alternatives?: AlternativeDTO[];
      mode?: "book" | "reschedule" | null; appointmentId?: string | null;
    };
    let card = meta.card ?? undefined;
    if (card) {
      const pending = m.pendingId ? byId.get(m.pendingId) : undefined;
      const state = !pending ? "expired"
        : pending.state === "OPEN" ? (pending.expiresAt.getTime() < Date.now() ? "expired" : "pending")
        : pending.state === "CONFIRMED" ? "confirmed"
        : pending.state === "DECLINED" ? "declined"
        : pending.state === "FAILED" ? "failed" : "expired";
      card = { ...card, state };
    }
    return {
      id: m.id,
      role: m.role === "user" ? "user" : "assistant",
      content: m.content,
      card,
      alternatives: meta.alternatives?.length ? meta.alternatives : undefined,
      mode: meta.mode ?? undefined,
      appointmentId: meta.appointmentId ?? undefined,
      createdAtIso: m.createdAt.toISOString(),
    } satisfies HistoryMessage;
  });
}
