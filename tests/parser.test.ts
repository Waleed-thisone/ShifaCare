process.env.CLINIC_TODAY = "2026-12-15";
import { describe, it, expect } from "vitest";
import { parseIntent, detectLanguage } from "@/lib/parser";
import type { AlternativeDTO } from "@/lib/types";

const bilal = [{ id: "seed-bilal", doctorSlug: "nadia", dateStr: "2026-12-17", timeStr: "11:00" }];
const none: typeof bilal = [];
const alts: AlternativeDTO[] = [
  { doctorSlug: "nadia", doctorName: "Dr. Nadia Rehman", dateStr: "2026-12-18", dateLabel: "Friday 18 December 2026", dateShort: "Fri 18 Dec", timeLabel: "10:30", startAtIso: "2026-12-18T05:30:00.000Z" },
  { doctorSlug: "nadia", doctorName: "Dr. Nadia Rehman", dateStr: "2026-12-18", dateLabel: "Friday 18 December 2026", dateShort: "Fri 18 Dec", timeLabel: "11:30", startAtIso: "2026-12-18T06:30:00.000Z" },
];

describe("parser corpus (§12.3)", () => {
  it("T1 reschedule sentence", () => {
    const p = parseIntent(
      "I'm busy the day after tomorrow, can we move my appointment to Friday, same time?",
      { appointments: bilal, hasPending: false });
    expect(p.intent).toBe("reschedule");
    expect(p.oldDateStr).toBe("2026-12-17");
    expect(p.dateStr).toBe("2026-12-18");
    expect(p.sameTime).toBe(true);
    expect(p.confidence).toBe("high");
    expect(p.language).toBe("en");
  });
  it("roman urdu reschedule", () => {
    const p = parseIntent("parson busy hoon, Friday kar do", { appointments: bilal, hasPending: false });
    expect(p.intent).toBe("reschedule");
    expect(p.oldDateStr).toBe("2026-12-17");
    expect(p.dateStr).toBe("2026-12-18");
    expect(p.language).toBe("ur");
  });
  it("shift to Friday morning -> part of day", () => {
    const p = parseIntent("shift it to Friday morning", { appointments: bilal, hasPending: false });
    expect(p.intent).toBe("reschedule");
    expect(p.dateStr).toBe("2026-12-18");
    expect(p.partOfDay).toBe("morning");
    expect(p.confidence).toBe("high");
  });
  it("dentist Wednesday at 4 -> book kashif 2026-12-16 16:00", () => {
    const p = parseIntent("Book me with the dentist on Wednesday at 4", { appointments: none, hasPending: false });
    expect(p.intent).toBe("book");
    expect(p.doctorSlug).toBe("kashif");
    expect(p.dateStr).toBe("2026-12-16");
    expect(p.timeStr).toBe("16:00");
    expect(p.confidence).toBe("high");
  });
  it("Dr. Nadia Friday 11 (no verb) -> book", () => {
    const p = parseIntent("Dr. Nadia Friday 11", { appointments: none, hasPending: false });
    expect(p.intent).toBe("book");
    expect(p.doctorSlug).toBe("nadia");
    expect(p.dateStr).toBe("2026-12-18");
    expect(p.timeStr).toBe("11:00");
  });
  it("confirm / decline whole message", () => {
    expect(parseIntent("yes", { appointments: bilal, hasPending: true }).intent).toBe("confirm");
    expect(parseIntent("haan", { appointments: bilal, hasPending: true }).intent).toBe("confirm");
    expect(parseIntent("No, leave it", { appointments: bilal, hasPending: true }).intent).toBe("decline");
    expect(parseIntent("cancel", { appointments: bilal, hasPending: true }).intent).toBe("decline");
    expect(parseIntent("cancel", { appointments: bilal, hasPending: false }).intent).toBe("cancel");
  });
  it("pick alternative by time and ordinal", () => {
    const p = parseIntent("11:30 is fine", { appointments: none, hasPending: false, lastAlternatives: alts });
    expect(p.intent).toBe("pick_alternative");
    expect(p.timeStr).toBe("11:30");
    const q = parseIntent("the second one", { appointments: none, hasPending: false, lastAlternatives: alts });
    expect(q.intent).toBe("pick_alternative");
    expect(q.timeStr).toBe("11:30");
    expect(q.dateStr).toBe("2026-12-18");
  });
  it("a full new request is not a pick, even with alternatives open", () => {
    const p = parseIntent("Dentist on Tuesday at 4", { appointments: none, hasPending: false, lastAlternatives: alts });
    expect(p.intent).toBe("book");
    expect(p.doctorSlug).toBe("kashif");
    expect(p.dateStr).toBe("2026-12-22");
    expect(p.timeStr).toBe("16:00");
  });
  it("list / greeting / help / unknown", () => {
    expect(parseIntent("show my appointments", { appointments: bilal, hasPending: false }).intent).toBe("list");
    expect(parseIntent("meri appointment dikhao", { appointments: bilal, hasPending: false }).intent).toBe("list");
    expect(parseIntent("hello", { appointments: none, hasPending: false }).intent).toBe("greeting");
    expect(parseIntent("what can you do", { appointments: none, hasPending: false }).intent).toBe("help");
    const u = parseIntent("the weather is nice", { appointments: none, hasPending: false });
    expect(u.intent).toBe("unknown");
    expect(u.confidence).toBe("low");
  });
  it("forChild + paediatrician alias", () => {
    const p = parseIntent("book Dr. Amna on Thursday at 11 for my child", { appointments: none, hasPending: false });
    expect(p.doctorSlug).toBe("amna");
    expect(p.forChild).toBe(true);
    expect(p.dateStr).toBe("2026-12-17");
  });
  it("language detection", () => {
    expect(detectLanguage("meri appointment Friday ko kar do")).toBe("ur");
    expect(detectLanguage("move my appointment to Friday")).toBe("en");
  });
});
