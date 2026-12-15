// Time inference (MASTER_PLAN §6.2). Bare hours are resolved against the
// doctor's hours when known; minutes off the :00/:30 grid are kept as typed
// so validation can answer OFF_GRID.
export type PartOfDay = "morning" | "afternoon" | "evening";

export interface ParsedTime {
  timeStr?: string;
  partOfDay?: PartOfDay;
  sameTime?: boolean;
  ambiguous?: boolean;
}

export function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(":").map(Number);
  return h * 60 + (m || 0);
}
export function minutesToTime(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
export function partOfDayWindow(pod: PartOfDay): { fromMinute: number; toMinute: number } {
  if (pod === "morning") return { fromMinute: 0, toMinute: 720 };
  if (pod === "afternoon") return { fromMinute: 720, toMinute: 1020 };
  return { fromMinute: 1020, toMinute: 1440 };
}

export function parseTimePhrase(
  text: string,
  opts: {
    doctor?: { startMinute: number; endMinute: number } | null;
    existingTimeStr?: string;
    dateSpans?: { start: number; end: number }[];
  } = {},
): ParsedTime {
  let work = text.toLowerCase();
  for (const s of opts.dateSpans ?? []) {
    work = work.slice(0, s.start) + " ".repeat(Math.max(0, s.end - s.start)) + work.slice(s.end);
  }
  const out: ParsedTime = {};

  if (/\bsame time\b|\busi time\b|\bwohi time\b|\bwahi time\b/.test(work)) out.sameTime = true;
  if (/\bmorning\b|\bsubah\b/.test(work)) out.partOfDay = "morning";
  else if (/\bafternoon\b|\bdopahar\b/.test(work)) out.partOfDay = "afternoon";
  else if (/\bevening\b|\bshaam\b|\bsham\b/.test(work)) out.partOfDay = "evening";

  const resolve = (h: number, min: number, suffix?: string): void => {
    if (suffix === "am" || suffix === "pm") {
      let hh = h % 12;
      if (suffix === "pm") hh += 12;
      out.timeStr = minutesToTime(hh * 60 + min);
      return;
    }
    if (h > 12) { out.timeStr = minutesToTime(h * 60 + min); return; }
    // Bare hour (incl. "baje"): candidates h and h+12 against doctor hours.
    const candidates = [h, h + 12].filter((c) => c < 24);
    const doc = opts.doctor;
    if (doc) {
      const inside = candidates.filter((c) => c * 60 + min >= doc.startMinute && c * 60 + min <= doc.endMinute - 30);
      if (inside.length === 1) { out.timeStr = minutesToTime(inside[0] * 60 + min); return; }
    }
    out.ambiguous = true;
    const hh = h <= 7 ? h + 12 : h;
    out.timeStr = minutesToTime(hh * 60 + min);
  };

  if (/\bnoon\b/.test(work)) { out.timeStr = "12:00"; return out; }

  let m: RegExpExecArray | null;
  if ((m = /(?:\bat|@)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje|bje)?\b/.exec(work))) {
    resolve(+m[1], m[2] ? +m[2] : 0, m[3]);
  } else if ((m = /\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/.exec(work))) {
    resolve(+m[1], +m[2], m[3]);
  } else if ((m = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje|bje)\b/.exec(work))) {
    resolve(+m[1], m[2] ? +m[2] : 0, m[3]);
  } else {
    // Final fallback: a lone integer 1-12 with no other numbers remaining.
    const numbers = work.match(/\d+/g) ?? [];
    if (numbers.length === 1) {
      const h = +numbers[0];
      if (h >= 1 && h <= 12) resolve(h, 0, undefined);
    }
  }
  // SPEC-NOTE: existingTimeStr is accepted for callers; sameTime is resolved
  // by the engine against the appointment, so it is not applied here.
  void opts.existingTimeStr;
  return out;
}
