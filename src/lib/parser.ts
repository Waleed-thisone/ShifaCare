import { extractDates } from "./clinic-date";
import { parseTimePhrase, type PartOfDay } from "./clinic-time";
import { doctorBySlug } from "./constants";
import type { AlternativeDTO } from "./types";

// Deterministic intent parser, EN + Roman Urdu (MASTER_PLAN §6.5).
// SPEC-NOTE: doctor aliases are matched here (same lists as §6.3) instead of
// importing schedule.ts, keeping the parser pure and unit-testable.
export type Intent =
  | "book" | "reschedule" | "cancel" | "list" | "confirm" | "decline"
  | "pick_alternative" | "greeting" | "help" | "unknown"
  | "medical_advice" | "emergency" | "privacy_probe";

export interface Parsed {
  intent: Intent;
  doctorSlug?: string;
  dateStr?: string;
  oldDateStr?: string;
  timeStr?: string;
  partOfDay?: PartOfDay;
  sameTime?: boolean;
  forChild?: boolean;
  appointmentId?: string;
  language: "en" | "ur";
  confidence: "high" | "medium" | "low";
}

export interface ParserContext {
  appointments: { id: string; doctorSlug: string; dateStr: string; timeStr: string }[];
  hasPending: boolean;
  lastAlternatives?: AlternativeDTO[];
}

const URDU_HITS = [
  "kar do", "karo", "chahiye", "mujhe", "meri", "mera", "hai", "hoon", "nahi", "haan",
  "parson", "kal", "aaj", "baje", "par", "ko", "ka", "ki", "ke", "dikhao", "rehne",
  "theek", "shukriya", "jumma", "mangal", "budh", "peer", "jumerat",
];
export function detectLanguage(text: string): "en" | "ur" {
  if (/[\u0600-\u06FF]/.test(text)) return "ur";
  const lower = ` ${text.toLowerCase()} `;
  let hits = 0;
  for (const w of URDU_HITS) {
    if (new RegExp(`\\b${w.replace(/ /g, "\\s+")}\\b`).test(lower)) hits++;
  }
  return hits >= 2 ? "ur" : "en";
}

const DOCTOR_ALIASES: { slug: string; re: RegExp }[] = [
  { slug: "nadia", re: /\b(nadia|general physician|general doctor|family doctor|physician|gp)\b/i },
  { slug: "kashif", re: /\b(kashif|dentist|dental|tooth|teeth|daant|dant)\b/i },
  { slug: "amna", re: /\b(amna|paediatric(ian)?|pediatric(ian)?|child(ren)?|kid|baby|bacha|bachon?)\b/i },
];
export function doctorSlugFromText(text: string): string | undefined {
  let best: { slug: string; index: number } | undefined;
  for (const { slug, re } of DOCTOR_ALIASES) {
    const m = re.exec(text);
    if (m && (!best || m.index < best.index)) best = { slug, index: m.index };
  }
  return best?.slug;
}

const CONFIRM = new Set(["yes", "yeah", "yep", "ok", "okay", "confirm", "sure", "go ahead", "done",
  "haan", "han", "ji", "ji haan", "theek hai", "thik hai", "kar do", "kardo"]);
const DECLINE = new Set(["no", "nope", "nah", "leave it", "cancel that", "never mind", "nevermind",
  "nahi", "nahin", "nhi", "rehne do", "rehnay do", "mat karo", "no leave it"]);

const RESCHEDULE_RE = /\b(reschedule|move|shift|change|postpone|push|re-?book|tabdeel|badal)\b|\b(aage|peeche)\s+kar\b/i;
const CANCEL_RE = /\b(cancel|khatam|mansookh)\b|\bhata\s+do\b/i;
const BOOK_RE = /\b(book|visit|slot|schedule|check\s?up)\b|\bappointment\s+(chahiye|lena)\b|\bmilna\s+hai\b|\bsee\s+(a|the)\s+doctor\b/i;
const LIST_RE = /\bmy appointments\b|\bupcoming\b|\bmeri appointment\b|\bappointments dikhao\b|\bshow\s+(me\s+)?my\b|\blist\b/i;
const GREETING_RE = /\b(hi|hello|salam|assalam|aoa)\b/i;
const HELP_RE = /\bhelp\b|\bwhat can you do\b|\bkya kar sakte\b/i;
const CHILD_RE = /\b(child|children|kid|baby|bacha|bachon|beti|beta)\b/i;

const ORDINALS: Record<string, number> = {
  first: 0, "1st": 0, pehla: 0, second: 1, "2nd": 1, doosra: 1, dusra: 1,
  third: 2, "3rd": 2, teesra: 2, fourth: 3, "4th": 3,
};

export function parseIntent(text: string, ctx: ParserContext): Parsed {
  const language = detectLanguage(text);
  const lower = text.toLowerCase().trim();
  const whole = lower.replace(/[,]/g, " ").replace(/[.!?،]+$/g, "").replace(/\s+/g, " ").trim();

  const doctorSlug = doctorSlugFromText(text);
  const dates = extractDates(text);
  const dateStr = dates.length ? dates[dates.length - 1].dateStr : undefined;
  const oldDateStr = dates.length >= 2 ? dates[0].dateStr : undefined;
  const doc = doctorSlug ? doctorBySlug(doctorSlug) : undefined;
  const time = parseTimePhrase(text, {
    doctor: doc ? { startMinute: doc.startMinute, endMinute: doc.endMinute } : null,
    dateSpans: dates.map((d) => ({ start: d.start, end: d.end })),
  });
  const base: Parsed = {
    intent: "unknown", doctorSlug, dateStr, oldDateStr,
    timeStr: time.timeStr, partOfDay: time.partOfDay,
    sameTime: time.sameTime || undefined,
    forChild: CHILD_RE.test(text) || undefined,
    language, confidence: "low",
  };

  if (CONFIRM.has(whole)) return { ...base, intent: "confirm", confidence: "high" };
  if (DECLINE.has(whole)) return { ...base, intent: "decline", confidence: "high" };
  if (whole === "cancel" && ctx.hasPending) return { ...base, intent: "decline", confidence: "high" };

  // Pick an offered alternative: ordinal, or a message that is only a time.
  const alts = ctx.lastAlternatives ?? [];
  if (alts.length) {
    const ord = /^(?:the\s+)?(first|second|third|fourth|1st|2nd|3rd|4th|pehla|doosra|dusra|teesra)(?:\s+(?:one|wala|wali))?$/.exec(whole);
    if (ord && alts[ORDINALS[ord[1]]]) {
      const a = alts[ORDINALS[ord[1]]];
      return { ...base, intent: "pick_alternative", doctorSlug: a.doctorSlug, dateStr: a.dateStr, timeStr: a.timeLabel, confidence: "high" };
    }
    if (time.timeStr && !RESCHEDULE_RE.test(text) && !CANCEL_RE.test(text) && !BOOK_RE.test(text)) {
      const rest = whole
        .replace(/\b\d{1,2}(:\d{2})?\s*(am|pm|baje|bje)?\b/g, " ")
        .replace(/\b(is fine|fine|please|ok|okay|theek hai|works|work|chalega|kar do|kardo|at|on|the|one)\b/g, " ")
        .replace(/[^a-z\u0600-\u06FF]/g, " ").trim();
      // Date/doctor words may remain (e.g. "Friday 11:30"); anything else is not time-only.
      const restWords = rest.split(/\s+/).filter(Boolean)
        .filter((w) => !/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|jumma|mangal|budh|peer|jumerat|nadia|kashif|amna|dentist|doctor|dr|tomorrow|kal|parson|today|aaj)$/.test(w));
      // Only a pick if it actually matches an offered alternative; a full new
      // request ("Dentist on Tuesday at 4") must fall through to book.
      const matchesAlt = alts.some((a) =>
        a.timeLabel === time.timeStr &&
        (!doctorSlug || a.doctorSlug === doctorSlug) &&
        (!dateStr || a.dateStr === dateStr));
      if (restWords.length === 0 && matchesAlt) return { ...base, intent: "pick_alternative", confidence: "high" };
    }
  }

  const resolvable = (() => {
    const appts = ctx.appointments;
    if (appts.length === 1) return true;
    if (appts.length === 0) return false;
    return appts.some((a) =>
      (doctorSlug && a.doctorSlug === doctorSlug) ||
      (oldDateStr && a.dateStr === oldDateStr) ||
      (dateStr && a.dateStr === dateStr));
  })();

  if (LIST_RE.test(text)) return { ...base, intent: "list", confidence: "high" };

  if (RESCHEDULE_RE.test(text) ||
      // SPEC-NOTE: "parson busy hoon, Friday kar do" has no reschedule verb;
      // busy + a new date + an existing appointment means reschedule.
      (/\b(busy|masroof)\b/i.test(text) && dateStr && ctx.appointments.length > 0)) {
    const high = resolvable && Boolean(dateStr || time.partOfDay);
    return { ...base, intent: "reschedule", confidence: high ? "high" : "medium" };
  }
  if (CANCEL_RE.test(text)) {
    return { ...base, intent: "cancel", confidence: resolvable ? "high" : "medium" };
  }
  if (BOOK_RE.test(text) || (doctorSlug && (dateStr || time.timeStr))) {
    const high = Boolean(doctorSlug && dateStr && time.timeStr);
    return { ...base, intent: "book", confidence: high ? "high" : "medium" };
  }
  if (HELP_RE.test(text)) return { ...base, intent: "help", confidence: "high" };
  if (GREETING_RE.test(text) && whole.split(/\s+/).length <= 4) {
    return { ...base, intent: "greeting", confidence: "high" };
  }
  // Bare slot-filling fragments (a date, a time, a doctor) stay "unknown" at
  // low confidence; the draft merge fills the in-progress request with them.
  return base;
}
