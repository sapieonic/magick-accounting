import { format } from "date-fns";

/**
 * "YYYY-MM" month keys (the Overview's monthly buckets, the Expenses page's
 * `month` filter, a payslip's pay period) and "YYYY-MM-DD" day keys. Client-safe.
 */

/** A valid "YYYY-MM" month key. */
export const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The "YYYY-MM" key of `date`'s month, in local time. */
export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** The "YYYY-MM-DD" key of `date`'s day, in local time (not UTC, unlike toISOString). */
export function dateKey(date: Date): string {
  return `${monthKey(date)}-${String(date.getDate()).padStart(2, "0")}`;
}

/** A real calendar date as YYYY-MM-DD (rejects e.g. 2026-02-31 or 2026-13-45). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** First day of a "YYYY-MM" month key, in local time. */
export function monthFromKey(key: string): Date {
  const [year, month] = key.split("-").map(Number);
  return new Date(year, month - 1, 1);
}

/** "2026-11" → "November 2026". */
export function formatMonthKey(key: string): string {
  return format(monthFromKey(key), "MMMM yyyy");
}

/** Number of days in a "YYYY-MM" month. */
export function daysInMonth(key: string): number {
  const [year, month] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * How far into a "YYYY-MM" month the server's buckets (UTC) are: today's
 * UTC day while it is the current month, else the whole month.
 */
export function monthProgress(key: string, now: Date = new Date()): { day: number; days: number } {
  const [year, month] = key.split("-").map(Number);
  const days = daysInMonth(key);
  const current = now.getUTCFullYear() === year && now.getUTCMonth() + 1 === month;
  return { day: current ? now.getUTCDate() : days, days };
}
