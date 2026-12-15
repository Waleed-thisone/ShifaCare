process.env.CLINIC_TODAY = "2026-12-15";
import { describe, it, expect } from "vitest";
import {
  extractDates, resolveDatePhrase, pktToUtc, utcToPkt, clinicNowUtc,
  formatLong, formatShort, formatClinicDateShort,
} from "@/lib/clinic-date";

const cases: [string, string][] = [
  ["today", "2026-12-15"], ["aaj", "2026-12-15"],
  ["tomorrow", "2026-12-16"], ["kal", "2026-12-16"],
  ["day after tomorrow", "2026-12-17"], ["parson", "2026-12-17"],
  ["Friday", "2026-12-18"], ["jumma", "2026-12-18"],
  ["Saturday", "2026-12-19"], ["Sunday", "2026-12-20"],
  ["Monday", "2026-12-21"], ["next Monday", "2026-12-21"],
  ["Tuesday", "2026-12-22"], ["next Tuesday", "2026-12-22"],
  ["next Friday", "2026-12-25"],
  ["18 December", "2026-12-18"], ["18th Dec", "2026-12-18"],
  ["Dec 18", "2026-12-18"], ["18/12", "2026-12-18"], ["18-12", "2026-12-18"],
  ["14 December", "2026-12-14"],
];

describe("resolveDatePhrase (§1.1 table)", () => {
  it.each(cases)("%s -> %s", (phrase, expected) =>
    expect(resolveDatePhrase(phrase)?.dateStr).toBe(expected));
});

describe("extractDates", () => {
  it("day after tomorrow does not also yield tomorrow", () => {
    expect(extractDates("day after tomorrow").map((d) => d.dateStr)).toEqual(["2026-12-17"]);
  });
  it("two dates keep order (old, new)", () => {
    const d = extractDates("I'm busy the day after tomorrow, move my appointment to Friday");
    expect(d.map((x) => x.dateStr)).toEqual(["2026-12-17", "2026-12-18"]);
  });
  it("roman urdu two dates", () => {
    expect(extractDates("parson busy hoon, Friday kar do").map((d) => d.dateStr))
      .toEqual(["2026-12-17", "2026-12-18"]);
  });
  it("no date phrase", () => {
    expect(extractDates("book an appointment please")).toEqual([]);
    expect(resolveDatePhrase("hello")).toBeUndefined();
  });
});

describe("pkt conversion and formats", () => {
  it("pktToUtc / clinicNowUtc", () => {
    expect(pktToUtc("2026-12-18", "11:00").toISOString()).toBe("2026-12-18T06:00:00.000Z");
    expect(clinicNowUtc().toISOString()).toBe("2026-12-15T04:00:00.000Z");
  });
  it("utcToPkt round trip", () => {
    expect(utcToPkt(pktToUtc("2026-12-18", "11:00")))
      .toEqual({ dateStr: "2026-12-18", timeStr: "11:00", weekday: 5 });
  });
  it("labels", () => {
    expect(formatLong("2026-12-18")).toBe("Friday 18 December 2026");
    expect(formatShort("2026-12-18")).toBe("Fri 18 Dec");
    expect(formatClinicDateShort()).toBe("Tue 15 Dec 2026");
  });
});
