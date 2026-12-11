import { computeEventDisplayStatus } from "./eventStatus";
import { getEventMode, type EventMode } from "./eventModes";

/** Hours after an event ends that it remains the focal "replay" window. */
export const POST_HOLD_MS = 48 * 60 * 60 * 1000;
/** Legacy preview threshold, retained for compatibility. Event stage has no pre-window cutoff. */
export const PRE_WINDOW_MS = 10 * 24 * 60 * 60 * 1000;

export type HomepagePhase = "pre" | "live" | "post" | "idle";

export type HomepageEvent = {
  _id: string;
  name: string;
  status: "upcoming" | "active" | "past";
  startDate: number;
  endDate: number;
  mode?: string | null;
  codeAndTellPhase?: "submissions" | "presentations" | "voting" | "closed";
};

export type FocalHomepage = {
  event: HomepageEvent;
  phase: Exclude<HomepagePhase, "idle">;
  pageCode: string;
  phaseLabel: string;
};

function modeBase(mode: EventMode): number {
  switch (mode) {
    case "demo_day":
      return 200;
    case "code_and_tell":
      return 300;
    default:
      return 100;
  }
}

function phaseOffset(phase: Exclude<HomepagePhase, "idle">): number {
  switch (phase) {
    case "pre":
      return 1;
    case "live":
      return 2;
    case "post":
      return 3;
  }
}

export function pageCodeFor(
  mode: EventMode,
  phase: Exclude<HomepagePhase, "idle">,
): string {
  return `P${modeBase(mode) + phaseOffset(phase)}`;
}

export function phaseLabel(phase: Exclude<HomepagePhase, "idle">): string {
  switch (phase) {
    case "pre":
      return "PRE";
    case "live":
      return "LIVE";
    case "post":
      return "FINAL";
  }
}

/** Reclassify as the clock advances, even when no Convex document changes. */
export function groupHomepageEvents<T extends HomepageEvent>(
  events: T[],
  now: number,
) {
  const groups: { active: T[]; upcoming: T[]; past: T[] } = {
    active: [],
    upcoming: [],
    past: [],
  };
  for (const event of events) {
    const status = computeEventDisplayStatus({ ...event, now });
    groups[
      status === "active" ? "active" : status === "past" ? "past" : "upcoming"
    ].push({ ...event, status });
  }
  groups.active.sort(
    (a, b) => a.startDate - b.startDate || a._id.localeCompare(b._id),
  );
  groups.upcoming.sort(
    (a, b) => a.startDate - b.startDate || a._id.localeCompare(b._id),
  );
  groups.past.sort(
    (a, b) => b.endDate - a.endDate || a._id.localeCompare(b._id),
  );
  return groups;
}

/** How soon a Demo Day must start to lead the page while another event is already live. */
export const LEAD_SOON_MS = 2 * 60 * 60 * 1000;

const overlaps = (a: HomepageEvent, b: HomepageEvent) =>
  a.startDate < b.endDate && b.startDate < a.endDate;

const inPostHold = (event: HomepageEvent, now: number) =>
  now - event.endDate < POST_HOLD_MS;

/** Most visitors to overlapping events are the Demo Day audience, so Demo Day
 * leads and the events running beside it follow as companions.
 */
function leadOfOverlap<T extends HomepageEvent>(
  base: T,
  events: { active: T[]; upcoming: T[]; past: T[] },
  now: number,
): T {
  if (getEventMode(base.mode) === "demo_day") return base;
  const pool =
    base.status === "active"
      ? [
          ...events.active,
          ...events.upcoming.filter((e) => e.startDate - now <= LEAD_SOON_MS),
        ]
      : base.status === "upcoming"
        ? events.upcoming
        : events.past.filter((e) => inPostHold(e, now));
  return (
    pool
      .filter((e) => getEventMode(e.mode) === "demo_day" && overlaps(e, base))
      .sort(
        (a, b) => a.startDate - b.startDate || a._id.localeCompare(b._id),
      )[0] ?? base
  );
}

const phaseOf = (event: HomepageEvent): Exclude<HomepagePhase, "idle"> =>
  event.status === "active"
    ? "live"
    : event.status === "past"
      ? "post"
      : "pre";

/** Live first, then a 48-hour recap, then the next event regardless of distance.
 * When that event overlaps a Demo Day, the Demo Day takes its place.
 * A manual choice only applies to currently live events and expires with them.
 */
export function selectFocalHomepage<T extends HomepageEvent>(
  events: { active: T[]; upcoming: T[]; past: T[] },
  now = Date.now(),
  selectedLiveId?: string | null,
): (Omit<FocalHomepage, "event"> & { event: T }) | null {
  const live = [...events.active].sort(
    (a, b) => a.startDate - b.startDate || a._id.localeCompare(b._id),
  );
  const selected = live.find((e) => e._id === selectedLiveId);
  const base =
    selected ??
    live[0] ??
    [...events.past]
      .filter(
        (e) =>
          (now >= e.endDate ||
            (e.mode === "code_and_tell" &&
              e.codeAndTellPhase === "closed" &&
              now >= e.startDate)) &&
          inPostHold(e, now),
      )
      .sort((a, b) => b.endDate - a.endDate)[0] ??
    [...events.upcoming]
      .filter((e) => e.startDate > now)
      .sort((a, b) => a.startDate - b.startDate)[0];
  const event = base && !selected ? leadOfOverlap(base, events, now) : base;
  if (!event) return null;
  const phase = phaseOf(event);
  return {
    event,
    phase,
    pageCode: pageCodeFor(getEventMode(event.mode), phase),
    phaseLabel: phaseLabel(phase),
  };
}

/** Events to show beside the focal one: anything else that is live, plus
 * events whose time overlaps the focal event's. Live ones come first.
 */
export function selectCompanionEvents<T extends HomepageEvent>(
  events: { active: T[]; upcoming: T[]; past: T[] },
  focal: HomepageEvent | null | undefined,
  now = Date.now(),
): { event: T; phase: Exclude<HomepagePhase, "idle"> }[] {
  if (!focal) return [];
  const rank = { live: 0, pre: 1, post: 2 };
  return [
    ...events.active,
    ...events.upcoming.filter((e) => overlaps(e, focal)),
    ...events.past.filter((e) => overlaps(e, focal) && inPostHold(e, now)),
  ]
    .filter((e) => e._id !== focal._id)
    .map((event) => ({ event, phase: phaseOf(event) }))
    .sort(
      (a, b) =>
        rank[a.phase] - rank[b.phase] ||
        a.event.startDate - b.event.startDate ||
        a.event._id.localeCompare(b.event._id),
    );
}

export function formatTeletextClock(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "00:00:00";
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  if (h > 99) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}
