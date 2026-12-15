import { env } from "./env";

// Dates and PKT wall-time helpers (MASTER_PLAN §6.1). All business dates are
// derived from CLINIC_TODAY, never from the real system clock.
export const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function pktToUtc(dateStr: string, timeStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - PKT_OFFSET_MS);
}
export function utcToPkt(date: Date): { dateStr: string; timeStr: string; weekday: number } {
  const s = new Date(date.getTime() + PKT_OFFSET_MS).toISOString();
  return { dateStr: s.slice(0, 10), timeStr: s.slice(11, 16), weekday: new Date(s.slice(0, 10) + "T00:00:00Z").getUTCDay() };
}
export const weekdayOf = (dateStr: string) => new Date(dateStr + "T00:00:00Z").getUTCDay();
export function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const clinicToday = () => env.CLINIC_TODAY;
export const clinicNowUtc = () => pktToUtc(env.CLINIC_TODAY, "09:00");
export const formatLong = (ds: string) =>
  `${DAYS[weekdayOf(ds)]} ${+ds.slice(8)} ${MONTHS[+ds.slice(5, 7) - 1]} ${ds.slice(0, 4)}`;
export const formatShort = (ds: string) =>
  `${DAYS[weekdayOf(ds)].slice(0, 3)} ${+ds.slice(8)} ${MONTHS[+ds.slice(5, 7) - 1].slice(0, 3)}`;
export const formatClinicDateShort = () => `${formatShort(env.CLINIC_TODAY)} ${env.CLINIC_TODAY.slice(0, 4)}`;

export interface ExtractedDate { dateStr: string; phrase: string; start: number; end: number }

const MONTH_LOOKUP: Record<string, number> = {};
MONTHS.forEach((m, i) => { MONTH_LOOKUP[m.toLowerCase()] = i + 1; MONTH_LOOKUP[m.slice(0, 3).toLowerCase()] = i + 1; });
MONTH_LOOKUP["sept"] = 9;
const MONTH_RE = Object.keys(MONTH_LOOKUP).sort((a, b) => b.length - a.length).join("|");

const WEEKDAY_LOOKUP: Record<string, number> = {
  sunday: 0, sun: 0, itwar: 0, itwaar: 0, ittwar: 0,
  monday: 1, mon: 1, peer: 1, pir: 1,
  tuesday: 2, tue: 2, tues: 2, mangal: 2, mangl: 2,
  wednesday: 3, wed: 3, budhwar: 3, budh: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, jumerat: 4, jummerat: 4, jumeraat: 4,
  friday: 5, fri: 5, jumma: 5, juma: 5, jumah: 5,
  saturday: 6, sat: 6, hafta: 6,
};
const WEEKDAY_RE = Object.keys(WEEKDAY_LOOKUP).sort((a, b) => b.length - a.length).join("|");

function plainWeekday(today: string, wd: number): string {
  let delta = (wd - weekdayOf(today) + 7) % 7;
  if (delta === 0) delta = 7;
  return addDays(today, delta);
}
function weekdayWithPrefix(today: string, wd: number, prefix?: string): string {
  const plain = plainWeekday(today, wd);
  if (prefix === "next" || prefix === "agla" || prefix === "agle") {
    const weekStart = addDays(today, -((weekdayOf(today) + 6) % 7));
    const weekEnd = addDays(weekStart, 6);
    return plain <= weekEnd ? addDays(plain, 7) : plain;
  }
  return plain;
}

function validDateStr(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const ds = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const dt = new Date(ds + "T00:00:00Z");
  return dt.toISOString().slice(0, 10) === ds ? ds : null;
}

/** Every date phrase in order of appearance (§6.1 priority + span blanking). */
export function extractDates(text: string): ExtractedDate[] {
  const today = clinicToday();
  const defaultYear = +today.slice(0, 4);
  let work = text.toLowerCase();
  const found: ExtractedDate[] = [];

  const scan = (re: RegExp, toDate: (m: RegExpExecArray) => string | null) => {
    let m: RegExpExecArray | null;
    const rx = new RegExp(re.source, "gi");
    while ((m = rx.exec(work)) !== null) {
      const dateStr = toDate(m);
      if (!dateStr) continue;
      found.push({ dateStr, phrase: text.slice(m.index, m.index + m[0].length), start: m.index, end: m.index + m[0].length });
      work = work.slice(0, m.index) + " ".repeat(m[0].length) + work.slice(m.index + m[0].length);
      rx.lastIndex = m.index + m[0].length;
    }
  };

  // 1. Explicit dates.
  scan(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_RE})\\b(?:\\s*,?\\s*(\\d{4}))?`, "i"),
    (m) => validDateStr(m[3] ? +m[3] : defaultYear, MONTH_LOOKUP[m[2]], +m[1]));
  scan(new RegExp(`\\b(${MONTH_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:\\s*,?\\s*(\\d{4}))?`, "i"),
    (m) => validDateStr(m[3] ? +m[3] : defaultYear, MONTH_LOOKUP[m[1]], +m[2]));
  scan(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/,
    (m) => validDateStr(m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : defaultYear, +m[2], +m[1]));

  // 2-4. Relative days.
  scan(/\bday after tomorrow\b|\bparsoon\b|\bparson\b/, () => addDays(today, 2));
  scan(/\btomorrow\b|\bkal\b/, () => addDays(today, 1));
  scan(/\btoday\b|\baaj\b|\baj\b/, () => today);

  // 5. Next week (only when no other weekday word is present; "hafta" alone
  //    is Saturday, so it does not count as the blocking weekday here).
  const otherWeekday = new RegExp(`\\b(${Object.keys(WEEKDAY_LOOKUP).filter((w) => w !== "hafta").join("|")})\\b`, "i");
  if (!otherWeekday.test(work)) {
    scan(/\bnext week\b|\bagle hafte\b|\bagla hafta\b|\bagle hafta\b/, () => addDays(today, 7));
  }

  // 6. Weekday words with optional next/this/agla/agle prefix
  //    ("agle hafte jumma" / "next week Friday" count as next-prefixed).
  scan(new RegExp(`\\b(?:(next|this|agla|agle)(?:\\s+(?:week|hafte|hafta))?\\s+)?(${WEEKDAY_RE})\\b`, "i"),
    (m) => weekdayWithPrefix(today, WEEKDAY_LOOKUP[m[2]], m[1]));

  return found.sort((a, b) => a.start - b.start);
}

/** The target date: last date phrase in the text, if any. */
export function resolveDatePhrase(text: string): ExtractedDate | undefined {
  const dates = extractDates(text);
  return dates[dates.length - 1];
}
