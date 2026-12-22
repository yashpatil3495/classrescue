import type { TimeWindow } from "@/types/domain";

/**
 * Formats minutes since midnight into concise 12-hour clock label (e.g., 600 -> "10:00 AM").
 */
export function formatTime(minutes: number): string {
  const normalized = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hours24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const minsStr = mins === 0 ? "00" : String(mins).padStart(2, "0");
  return `${hours12}:${minsStr} ${period}`;
}

/**
 * Formats minutes since midnight into compact hour label (e.g., 600 -> "10", 630 -> "10:30").
 */
export function formatCompactHour(minutes: number): string {
  const normalized = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hours24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  if (mins === 0) return String(hours12);
  return `${hours12}:${String(mins).padStart(2, "0")}`;
}

/**
 * Formats a time range in compact table style matching the problem statement (e.g., "10–11", "12–1").
 */
export function formatCompactRange(startTime: number, endTime: number): string {
  return `${formatCompactHour(startTime)}–${formatCompactHour(endTime)}`;
}

/**
 * Formats a time range clearly with AM/PM (e.g., "10:00 AM–11:00 AM").
 */
export function formatTimeRange(startTime: number, endTime: number): string {
  return `${formatTime(startTime)}–${formatTime(endTime)}`;
}

/**
 * Returns true if two half-open intervals [aStart, aEnd) and [bStart, bEnd) overlap strictly.
 * Back-to-back intervals (e.g. 10–11 and 11–12) do NOT overlap.
 */
export function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Returns true if inner window [start, end) is completely contained within outer window.
 */
export function windowContains(
  outer: TimeWindow,
  start: number,
  end: number
): boolean {
  return start >= outer.startTime && end <= outer.endTime;
}

/**
 * Returns true if any window in the list completely contains [start, end).
 */
export function anyWindowContains(
  windows: readonly TimeWindow[],
  start: number,
  end: number
): boolean {
  return windows.some((w) => windowContains(w, start, end));
}

/**
 * Returns true if a given interval matches the configured timetable slot boundaries.
 */
export function isValidWindow(startTime: number, endTime: number): boolean {
  return (
    Number.isFinite(startTime) &&
    Number.isFinite(endTime) &&
    startTime >= 0 &&
    endTime <= 1440 &&
    startTime < endTime
  );
}
