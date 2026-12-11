import { describe, expect, it } from "vitest";
import {
  POST_HOLD_MS,
  groupHomepageEvents,
  PRE_WINDOW_MS,
  formatTeletextClock,
  pageCodeFor,
  selectCompanionEvents,
  selectFocalHomepage,
} from "../../../src/lib/homepagePhase";

const base = {
  name: "Event",
  startDate: 0,
  endDate: 0,
};

describe("selectFocalHomepage", () => {
  it("keeps an organizer-closed Code & Tell visible before its scheduled end", () => {
    const now = 1_000_000;
    const event = {
      ...base,
      _id: "closed-code-and-tell",
      status: "active" as const,
      mode: "code_and_tell",
      codeAndTellPhase: "closed" as const,
      startDate: now - 60_000,
      endDate: now + 60_000,
    };
    const focal = selectFocalHomepage(groupHomepageEvents([event], now), now);
    expect(focal?.event._id).toBe(event._id);
    expect(focal?.phase).toBe("post");
  });

  it("prefers the live event", () => {
    const now = 1_000_000;
    const focal = selectFocalHomepage(
      {
        active: [
          {
            ...base,
            _id: "a1",
            status: "active",
            startDate: now - 1000,
            endDate: now + 1000,
            mode: "hackathon",
          },
        ],
        upcoming: [
          {
            ...base,
            _id: "u1",
            status: "upcoming",
            startDate: now + 10_000,
            endDate: now + 20_000,
          },
        ],
        past: [],
      },
      now,
    );
    expect(focal?.event._id).toBe("a1");
    expect(focal?.phase).toBe("live");
    expect(focal?.pageCode).toBe("P102");
  });

  it("keeps a just-ended event in post hold", () => {
    const now = 1_000_000;
    const focal = selectFocalHomepage(
      {
        active: [],
        upcoming: [],
        past: [
          {
            ...base,
            _id: "p1",
            status: "past",
            startDate: now - POST_HOLD_MS - 1000,
            endDate: now - 60_000,
            mode: "demo_day",
          },
        ],
      },
      now,
    );
    expect(focal?.event._id).toBe("p1");
    expect(focal?.phase).toBe("post");
    expect(focal?.pageCode).toBe("P203");
  });

  it("selects upcoming within pre window", () => {
    const now = 1_000_000;
    const focal = selectFocalHomepage(
      {
        active: [],
        upcoming: [
          {
            ...base,
            _id: "u1",
            status: "upcoming",
            startDate: now + PRE_WINDOW_MS - 1000,
            endDate: now + PRE_WINDOW_MS + 5000,
            mode: "code_and_tell",
          },
        ],
        past: [
          {
            ...base,
            _id: "p1",
            status: "past",
            startDate: now - POST_HOLD_MS * 3,
            endDate: now - POST_HOLD_MS - 1000,
          },
        ],
      },
      now,
    );
    expect(focal?.event._id).toBe("u1");
    expect(focal?.phase).toBe("pre");
    expect(focal?.pageCode).toBe("P301");
  });

  it("keeps the recap before the next upcoming event", () => {
    const now = 10 * POST_HOLD_MS;
    const focal = selectFocalHomepage(
      {
        active: [],
        upcoming: [
          {
            ...base,
            _id: "u1",
            status: "upcoming",
            startDate: now + 24 * 3600_000,
            endDate: now + 30 * 3600_000,
          },
        ],
        past: [
          {
            ...base,
            _id: "p1",
            status: "past",
            startDate: now - 40 * 3600_000,
            endDate: now - 3600_000,
          },
        ],
      },
      now,
    );
    expect(focal?.event._id).toBe("p1");
    expect(focal?.phase).toBe("post");
  });

  it("features the next event even when it is farther than ten days away", () => {
    const now = 10 * PRE_WINDOW_MS;
    const focal = selectFocalHomepage(
      {
        active: [],
        upcoming: [
          {
            ...base,
            _id: "u1",
            status: "upcoming",
            startDate: now + PRE_WINDOW_MS + 1000,
            endDate: now + PRE_WINDOW_MS + 5000,
          },
        ],
        past: [
          {
            ...base,
            _id: "p1",
            status: "past",
            startDate: now - POST_HOLD_MS * 3,
            endDate: now - POST_HOLD_MS - 1000,
          },
        ],
      },
      now,
    );
    expect(focal?.event._id).toBe("u1");
    expect(focal?.phase).toBe("pre");
  });
});

describe("pageCodeFor / clock", () => {
  it("formats teletext clock", () => {
    expect(formatTeletextClock(3661000)).toBe("01:01:01");
  });

  it("maps modes", () => {
    expect(pageCodeFor("hackathon", "live")).toBe("P102");
    expect(pageCodeFor("demo_day", "pre")).toBe("P201");
  });
});

describe("automatic event-stage lifecycle", () => {
  const now = 10 * POST_HOLD_MS;
  const event = {
    ...base,
    _id: "current",
    status: "upcoming" as const,
    startDate: now,
    endDate: now + 1000,
  };
  it("moves upcoming to live to recap to the next event without a backend write", () => {
    const next = {
      ...event,
      _id: "next",
      startDate: now + POST_HOLD_MS * 2,
      endDate: now + POST_HOLD_MS * 3,
    };
    const source = [event, next];
    expect(
      selectFocalHomepage(groupHomepageEvents(source, now - 1), now - 1)?.phase,
    ).toBe("pre");
    expect(
      selectFocalHomepage(groupHomepageEvents(source, now), now)?.phase,
    ).toBe("live");
    expect(
      selectFocalHomepage(groupHomepageEvents(source, now + 1001), now + 1001)
        ?.phase,
    ).toBe("post");
    const expired = now + 1000 + POST_HOLD_MS;
    expect(
      selectFocalHomepage(groupHomepageEvents(source, expired), expired)?.event
        ._id,
    ).toBe("next");
  });
  it("allows selecting an overlapping live event and drops the choice after it ends", () => {
    const other = { ...event, _id: "other", endDate: now + 500 };
    expect(
      selectFocalHomepage(
        groupHomepageEvents([event, other], now),
        now,
        "other",
      )?.event._id,
    ).toBe("other");
    expect(
      selectFocalHomepage(
        groupHomepageEvents([event, other], now + 600),
        now + 600,
        "other",
      )?.event._id,
    ).toBe("current");
  });
  it("lets a new live event take priority over a recap", () => {
    const ended = {
      ...event,
      _id: "ended",
      startDate: now - 2000,
      endDate: now - 1000,
    };
    expect(
      selectFocalHomepage(groupHomepageEvents([ended, event], now), now)?.event
        ._id,
    ).toBe("current");
  });
  it("preserves a manual close and honestly idles with no scheduled events", () => {
    expect(
      groupHomepageEvents([{ ...event, status: "past" as const }], now).active,
    ).toHaveLength(0);
    expect(
      selectFocalHomepage({ active: [], upcoming: [], past: [] }, now),
    ).toBeNull();
  });
});

describe("overlapping events", () => {
  const HOUR = 60 * 60 * 1000;
  const day = 1_800_000_000_000;
  const award = {
    _id: "award",
    name: "XC475 Student Innovation",
    status: "upcoming" as const,
    mode: "hackathon",
    startDate: day + 15.5 * HOUR,
    endDate: day + 19 * HOUR,
  };
  const demoDay = {
    _id: "demo-day",
    name: "Demo Day",
    status: "upcoming" as const,
    mode: "demo_day",
    startDate: day + 16 * HOUR,
    endDate: day + 19 * HOUR,
  };
  const later = {
    _id: "later",
    name: "CivicHacks",
    status: "upcoming" as const,
    mode: "hackathon",
    startDate: day + 30 * 24 * HOUR,
    endDate: day + 32 * 24 * HOUR,
  };
  const at = (now: number) => {
    const groups = groupHomepageEvents([award, demoDay, later], now);
    const focal = selectFocalHomepage(groups, now);
    return { focal, companions: selectCompanionEvents(groups, focal?.event, now) };
  };

  it.each([
    ["before either starts", day + 10 * HOUR, "pre", "pre"],
    ["while only the other event is live", day + 15.75 * HOUR, "pre", "live"],
    ["while both are live", day + 17 * HOUR, "live", "live"],
    ["after both end", day + 20 * HOUR, "post", "post"],
  ])("leads with Demo Day %s", (_label, now, focalPhase, companionPhase) => {
    const { focal, companions } = at(now);
    expect(focal?.event._id).toBe("demo-day");
    expect(focal?.phase).toBe(focalPhase);
    expect(companions.map((c) => [c.event._id, c.phase])).toEqual([["award", companionPhase]]);
  });

  it("keeps a live event in front of a Demo Day that starts hours later", () => {
    const now = day + 12 * HOUR;
    const groups = groupHomepageEvents(
      [{ ...award, startDate: day + 11 * HOUR }, demoDay],
      now,
    );
    const focal = selectFocalHomepage(groups, now);
    expect(focal?.event._id).toBe("award");
    expect(selectCompanionEvents(groups, focal?.event, now).map((c) => c.event._id)).toEqual(["demo-day"]);
  });

  it("keeps a live event in front of a Demo Day that already ended", () => {
    const now = day + 18 * HOUR;
    const groups = groupHomepageEvents(
      [award, { ...demoDay, endDate: day + 17.5 * HOUR }],
      now,
    );
    const focal = selectFocalHomepage(groups, now);
    expect(focal?.event._id).toBe("award");
    expect(selectCompanionEvents(groups, focal?.event, now)).toEqual([
      expect.objectContaining({ phase: "post", event: expect.objectContaining({ _id: "demo-day" }) }),
    ]);
  });

  it("respects a manual choice of live event", () => {
    const now = day + 17 * HOUR;
    const groups = groupHomepageEvents([award, demoDay], now);
    expect(selectFocalHomepage(groups, now, "award")?.event._id).toBe("award");
  });

  it("has no companions for an event that runs alone", () => {
    const now = day + 25 * 24 * HOUR;
    const groups = groupHomepageEvents([later], now);
    const focal = selectFocalHomepage(groups, now);
    expect(focal?.event._id).toBe("later");
    expect(selectCompanionEvents(groups, focal?.event, now)).toEqual([]);
  });
});
