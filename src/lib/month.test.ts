import { describe, expect, it } from "vitest";
import { MONTH_KEY, dateKey, daysInMonth, formatMonthKey, isIsoDate, monthFromKey, monthKey, monthProgress } from "@/lib/month";

describe("month keys", () => {
  it("builds the local month's key, zero-padded", () => {
    expect(monthKey(new Date(2026, 0, 31, 23, 59))).toBe("2026-01");
    expect(monthKey(new Date(2026, 11, 1))).toBe("2026-12");
  });

  it("round-trips with monthFromKey", () => {
    const first = monthFromKey("2026-03");
    expect(first).toEqual(new Date(2026, 2, 1));
    expect(monthKey(first)).toBe("2026-03");
  });

  it("accepts only real YYYY-MM months", () => {
    expect(MONTH_KEY.test("2026-09")).toBe(true);
    for (const bad of ["2026-9", "2026-13", "2026-00", "custom", "2026-09-01", ""]) {
      expect(MONTH_KEY.test(bad)).toBe(false);
    }
  });
});

describe("monthProgress", () => {
  it("counts the current month to today's UTC day, other months whole", () => {
    const now = new Date(Date.UTC(2026, 1, 10, 12));
    expect(monthProgress("2026-02", now)).toEqual({ day: 10, days: 28 });
    expect(monthProgress("2026-01", now)).toEqual({ day: 31, days: 31 });
  });
});

describe("dateKey", () => {
  it("is the local calendar day, padded", () => {
    expect(dateKey(new Date(2026, 0, 5, 0, 30))).toBe("2026-01-05");
    expect(dateKey(new Date(2026, 11, 31, 23, 59))).toBe("2026-12-31");
  });
});

describe("isIsoDate", () => {
  it("accepts only real calendar dates", () => {
    expect(isIsoDate("2026-10-31")).toBe(true);
    expect(isIsoDate("2024-02-29")).toBe(true);
    expect(isIsoDate("2026-02-31")).toBe(false);
    expect(isIsoDate("2026-13-45")).toBe(false);
    expect(isIsoDate("31/10/2026")).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });
});

describe("formatMonthKey and daysInMonth", () => {
  it("names the month and counts its days", () => {
    expect(formatMonthKey("2026-11")).toBe("November 2026");
    expect(daysInMonth("2028-02")).toBe(29);
    expect(daysInMonth("2026-04")).toBe(30);
  });
});
