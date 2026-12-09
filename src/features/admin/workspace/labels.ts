import type { EventMode } from "../../../lib/eventModes";

/** What the event's entries are called: hackathons have teams; Demo Day and Code & Tell show projects. */
export function entityNoun(mode: EventMode) {
  return mode !== "hackathon"
    ? { singular: "project", plural: "projects", title: "Projects" }
    : { singular: "team", plural: "teams", title: "Teams" };
}

export const FORMAT_LABEL: Record<EventMode, string> = {
  hackathon: "Hackathon",
  demo_day: "Demo Day",
  code_and_tell: "Code & Tell",
};

export type EventStatus = "upcoming" | "active" | "past";

/** One status line that means something to an organizer. */
export function eventStatusLabel(event: { status: EventStatus; resultsReleased?: boolean }) {
  if (event.resultsReleased) return { label: "Results published", tone: "success" as const };
  if (event.status === "active") return { label: "Live now", tone: "info" as const };
  if (event.status === "upcoming") return { label: "Upcoming", tone: "neutral" as const };
  return { label: "Results not published", tone: "warning" as const };
}

const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const dayYearFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

/** "Sat, Oct 24 · 9:00 AM – Sun, Oct 25 · 3:00 PM", or a same-day range. */
export function formatEventRange(start: number, end: number) {
  const s = new Date(start);
  const e = new Date(end);
  const sameDay = s.toDateString() === e.toDateString();
  // Events outside this year show the year instead of the weekday.
  const day = s.getFullYear() === new Date().getFullYear() ? dayFormat : dayYearFormat;
  if (sameDay) return `${day.format(s)} · ${timeFormat.format(s)}–${timeFormat.format(e)}`;
  return `${day.format(s)}, ${timeFormat.format(s)} – ${day.format(e)}, ${timeFormat.format(e)}`;
}

export function formatEventDate(start: number) {
  return dateFormat.format(new Date(start));
}
