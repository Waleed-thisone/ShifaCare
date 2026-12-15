process.env.CLINIC_TODAY = "2026-12-15";
import { describe, it, expect } from "vitest";
import { parseTimePhrase, partOfDayWindow, timeToMinutes, minutesToTime } from "@/lib/clinic-time";
import { extractDates } from "@/lib/clinic-date";

const nadia = { startMinute: 600, endMinute: 780 };
const kashif = { startMinute: 900, endMinute: 1080 };

describe("parseTimePhrase (§12.1)", () => {
  it("at 4 with dentist -> 16:00", () => {
    expect(parseTimePhrase("dentist on Wednesday at 4", { doctor: kashif }).timeStr).toBe("16:00");
  });
  it("at 11 with Nadia -> 11:00", () => {
    expect(parseTimePhrase("Dr. Nadia Friday at 11", { doctor: nadia }).timeStr).toBe("11:00");
  });
  it("at 1 with Nadia -> 13:00 (outside hours, validation answers)", () => {
    expect(parseTimePhrase("Dr. Nadia tomorrow at 1", { doctor: nadia }).timeStr).toBe("13:00");
  });
  it("4 baje with dentist -> 16:00", () => {
    expect(parseTimePhrase("Wednesday 4 baje", { doctor: kashif }).timeStr).toBe("16:00");
  });
  it("same time / usi time", () => {
    expect(parseTimePhrase("move it to Friday, same time").sameTime).toBe(true);
    expect(parseTimePhrase("usi time par kar do").sameTime).toBe(true);
  });
  it("noon -> 12:00", () => {
    expect(parseTimePhrase("tomorrow at noon").timeStr).toBe("12:00");
  });
  it("Friday 11 lone number -> 11:00", () => {
    const text = "Dr. Nadia Friday 11";
    const spans = extractDates(text).map((d) => ({ start: d.start, end: d.end }));
    expect(parseTimePhrase(text, { doctor: nadia, dateSpans: spans }).timeStr).toBe("11:00");
  });
  it("18 December is not a time", () => {
    const text = "book Dr. Nadia on 18 December";
    const spans = extractDates(text).map((d) => ({ start: d.start, end: d.end }));
    expect(parseTimePhrase(text, { doctor: nadia, dateSpans: spans }).timeStr).toBeUndefined();
  });
  it("explicit am/pm and colon times, off-grid minutes kept", () => {
    expect(parseTimePhrase("at 4 pm").timeStr).toBe("16:00");
    expect(parseTimePhrase("11:30 is fine").timeStr).toBe("11:30");
    expect(parseTimePhrase("tomorrow at 10:15", { doctor: nadia }).timeStr).toBe("10:15");
  });
  it("bare hour without doctor: PM if <= 7 else AM", () => {
    expect(parseTimePhrase("at 4").timeStr).toBe("16:00");
    expect(parseTimePhrase("at 11").timeStr).toBe("11:00");
  });
  it("part of day EN + Roman Urdu", () => {
    expect(parseTimePhrase("Friday morning").partOfDay).toBe("morning");
    expect(parseTimePhrase("Friday subah").partOfDay).toBe("morning");
    expect(parseTimePhrase("dopahar ko").partOfDay).toBe("afternoon");
    expect(parseTimePhrase("shaam ko").partOfDay).toBe("evening");
  });
});

describe("helpers", () => {
  it("partOfDayWindow", () => {
    expect(partOfDayWindow("morning")).toEqual({ fromMinute: 0, toMinute: 720 });
    expect(partOfDayWindow("afternoon")).toEqual({ fromMinute: 720, toMinute: 1020 });
    expect(partOfDayWindow("evening")).toEqual({ fromMinute: 1020, toMinute: 1440 });
  });
  it("timeToMinutes / minutesToTime", () => {
    expect(timeToMinutes("16:30")).toBe(990);
    expect(minutesToTime(990)).toBe("16:30");
    expect(minutesToTime(600)).toBe("10:00");
  });
});
