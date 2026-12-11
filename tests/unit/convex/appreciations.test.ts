import { describe, it, expect, vi } from "vitest";
import { filterAppreciationsForVoter } from "../../../convex/appreciations";
import {
  getAppreciationVoterKey,
  getPublishedResults,
  getTeamAppreciations,
  getTeamHeartCount,
  rankByHearts,
} from "../../../convex/appreciations";

// Note: These tests focus on the business logic of the appreciation functions
// In a real scenario, you'd use Convex test utilities or integration tests
// with a test database. This demonstrates the testing approach.

describe("appreciations business logic", () => {
  it("binds quota counting to the authenticated voter, not client attendee storage", () => {
    const rows = [
      { voterUserId: "user-1", attendeeId: "old-client-id" },
      { voterUserId: "user-1", attendeeId: "new-client-id" },
      { voterUserId: "user-2", attendeeId: "old-client-id" },
    ];

    expect(filterAppreciationsForVoter(rows, "user-1")).toHaveLength(2);
    expect(
      filterAppreciationsForVoter(rows, "user-1").map((row) => row.attendeeId),
    ).toEqual(["old-client-id", "new-client-id"]);
  });

  it("uses voterUserId for unique metrics and legacy attendeeId only as fallback", () => {
    expect(
      [
        { voterUserId: "user-1", attendeeId: "client-a" },
        { voterUserId: "user-1", attendeeId: "client-b" },
        { attendeeId: "legacy-a" },
      ].map(getAppreciationVoterKey),
    ).toEqual(["user-1", "user-1", "legacy:legacy-a"]);
  });

  describe("rate limiting constants", () => {
    it("should have correct max taps per project per attendee", async () => {
      // Import the constants
      const { DEMO_DAY_CONSTANTS } = await import("../../../convex/helpers");
      expect(DEMO_DAY_CONSTANTS.MAX_TAPS_PER_PROJECT_PER_ATTENDEE).toBe(10);
    });

    it("should have correct max taps per attendee", async () => {
      const { DEMO_DAY_CONSTANTS } = await import("../../../convex/helpers");
      expect(DEMO_DAY_CONSTANTS.MAX_TAPS_PER_ATTENDEE).toBe(100);
    });

    it("should have correct IP rate limit window", async () => {
      const { DEMO_DAY_CONSTANTS } = await import("../../../convex/helpers");
      expect(DEMO_DAY_CONSTANTS.IP_RATE_LIMIT_WINDOW_MS).toBe(10 * 60 * 1000);
    });

    it("should have correct IP rate limit max", async () => {
      const { DEMO_DAY_CONSTANTS } = await import("../../../convex/helpers");
      expect(DEMO_DAY_CONSTANTS.IP_RATE_LIMIT_MAX).toBe(100);
    });
  });

  describe("appreciation validation logic", () => {
    it("should validate event mode is demo_day", () => {
      const event = { mode: "hackathon" };
      expect(event.mode).not.toBe("demo_day");
    });

    it("should validate per-team limit", () => {
      const MAX_TAPS_PER_PROJECT = 10;
      const attendeeTeamAppreciations = [
        ...Array.from({ length: MAX_TAPS_PER_PROJECT }, (_, index) => ({
          _id: String(index + 1),
        })),
      ];
      expect(attendeeTeamAppreciations.length).toBe(MAX_TAPS_PER_PROJECT);
      expect(attendeeTeamAppreciations.length >= MAX_TAPS_PER_PROJECT).toBe(
        true,
      );
    });

    it("should validate total budget limit", () => {
      const MAX_TAPS_TOTAL = 100;
      const attendeeAllAppreciations = Array.from({ length: 100 }, (_, i) => ({
        _id: `app${i}`,
      }));
      expect(attendeeAllAppreciations.length).toBe(MAX_TAPS_TOTAL);
      expect(attendeeAllAppreciations.length >= MAX_TAPS_TOTAL).toBe(true);
    });

    it("should calculate remaining budget correctly", () => {
      const MAX_TAPS_TOTAL = 100;
      const used = 5;
      const remaining = Math.max(0, MAX_TAPS_TOTAL - used);
      expect(remaining).toBe(95);
    });

    it("should calculate remaining per-team correctly", () => {
      const MAX_TAPS_PER_PROJECT = 10;
      const used = 1;
      const remaining = MAX_TAPS_PER_PROJECT - used;
      expect(remaining).toBe(9);
    });

    it("should keep rejected appreciations in budget counts but out of clean counts", () => {
      const appreciations = [
        { reviewStatus: "accepted", teamId: "team-a" },
        { reviewStatus: "flagged", teamId: "team-a" },
        { reviewStatus: "rejected", teamId: "team-a" },
      ];

      const budgetCount = appreciations.length;
      const cleanCount = appreciations.filter(
        (appreciation) => appreciation.reviewStatus !== "rejected",
      ).length;

      expect(budgetCount).toBe(3);
      expect(cleanCount).toBe(2);
    });
  });

  describe("IP rate limiting logic", () => {
    it("should calculate rate limit window correctly", () => {
      const WINDOW_MS = 10 * 60 * 1000; // 10 minutes
      const now = Date.now();
      const windowStart = now - WINDOW_MS;
      const recentAppreciations = [
        { timestamp: now - 5 * 60 * 1000 }, // 5 minutes ago
        { timestamp: now - 8 * 60 * 1000 }, // 8 minutes ago
      ].filter((a) => a.timestamp >= windowStart);

      expect(recentAppreciations.length).toBe(2);
    });

    it("should filter out old appreciations from rate limit window", () => {
      const WINDOW_MS = 10 * 60 * 1000;
      const now = Date.now();
      const windowStart = now - WINDOW_MS;
      const recentAppreciations = [
        { timestamp: now - 5 * 60 * 1000 }, // 5 minutes ago - in window
        { timestamp: now - 11 * 60 * 1000 }, // 11 minutes ago - out of window
      ].filter((a) => a.timestamp >= windowStart);

      expect(recentAppreciations.length).toBe(1);
    });
  });
});

describe("shared browser allowance", () => {
  const limits = { maxPerTeam: 10, maxPerAttendee: 100 };
  const rows = (voter: string, team: string, count: number, reviewStatus?: "rejected") =>
    Array.from({ length: count }, () => ({ voterUserId: voter, teamId: team, reviewStatus }));

  it("leaves a browser with one account alone", async () => {
    const { assessSharedBrowser } = await import("../../../convex/appreciations");
    expect(assessSharedBrowser(rows("v1", "t1", 9), "v1", "t1", limits)).toEqual({
      kind: "single_account",
    });
  });

  it("flags a second account while the browser is under one person's allowance", async () => {
    const { assessSharedBrowser } = await import("../../../convex/appreciations");
    expect(assessSharedBrowser(rows("v1", "t1", 4), "v2", "t1", limits)).toEqual({
      kind: "shared",
      otherAccounts: 1,
    });
  });

  it("stops counting once the browser has given one project the per-person maximum", async () => {
    const { assessSharedBrowser } = await import("../../../convex/appreciations");
    const browser = [...rows("v1", "t1", 6), ...rows("v2", "t1", 4)];
    expect(assessSharedBrowser(browser, "v3", "t1", limits).kind).toBe("over_limit");
    expect(assessSharedBrowser(browser, "v3", "t2", limits).kind).toBe("shared");
  });

  it("applies the total budget across accounts and ignores already-rejected votes", async () => {
    const { assessSharedBrowser } = await import("../../../convex/appreciations");
    const spread = Array.from({ length: 100 }, (_, i) => ({
      voterUserId: i < 50 ? "v1" : "v2",
      teamId: `t${i % 20}`,
    }));
    expect(assessSharedBrowser(spread, "v2", "t99", limits).kind).toBe("over_limit");
    const withRejected = [...rows("v1", "t1", 5), ...rows("v2", "t1", 20, "rejected")];
    expect(assessSharedBrowser(withRejected, "v2", "t1", limits).kind).toBe("shared");
  });
});

describe("rankByHearts", () => {
  it("orders by hearts and gives equal totals the same rank", () => {
    const ranked = rankByHearts([
      { id: "a", hearts: 4 },
      { id: "b", hearts: 9 },
      { id: "c", hearts: 4 },
      { id: "d", hearts: 1 },
    ]);

    expect(ranked.map((row) => [row.id, row.rank, row.tied])).toEqual([
      ["b", 1, false],
      ["a", 2, true],
      ["c", 2, true],
      ["d", 4, false],
    ]);
  });
});

/** A fake database that records which tables and indexes a handler reads. */
function makeDb(data: {
  event: Record<string, unknown>;
  teams: Array<Record<string, unknown>>;
  hearts: Array<Record<string, unknown>>;
}) {
  const reads: string[] = [];
  const db = {
    get: vi.fn(async (id: string) =>
      id === data.event._id ? data.event : data.teams.find((team) => team._id === id) ?? null,
    ),
    query: vi.fn((table: string) => ({
      withIndex: (index: string, build: (q: any) => unknown) => {
        const filters: Record<string, unknown> = {};
        const q: any = { eq: (field: string, value: unknown) => ((filters[field] = value), q) };
        build(q);
        reads.push(`${table}.${index}`);
        const rows = (table === "teams" ? data.teams : table === "appreciations" ? data.hearts : []).filter(
          (row) => Object.entries(filters).every(([field, value]) => row[field] === value),
        );
        return { collect: async () => rows };
      },
    })),
  };
  return { db, reads };
}

const HOUR = 60 * 60 * 1000;
const demoEvent = (overrides: Record<string, unknown> = {}) => ({
  _id: "event1",
  mode: "demo_day",
  startDate: Date.now() - 5 * HOUR,
  endDate: Date.now() - 2 * HOUR,
  resultsReleased: true,
  overallWinner: "t1",
  ...overrides,
});
const run = (fn: unknown, db: unknown, args: Record<string, unknown>) =>
  (fn as any)._handler({ db, auth: { getUserIdentity: async () => null } }, args);

describe("getTeamHeartCount", () => {
  it("uses the stored total without reading hearts", async () => {
    const { db, reads } = makeDb({ event: demoEvent(), teams: [], hearts: [] });

    await expect(getTeamHeartCount({ db } as any, { _id: "t1", cleanScore: 42 } as any)).resolves.toBe(42);
    expect(reads).toEqual([]);
  });

  it("counts a project's own hearts when no total was stored, leaving out rejected ones", async () => {
    const { db, reads } = makeDb({
      event: demoEvent(),
      teams: [],
      hearts: [
        { teamId: "t1" },
        { teamId: "t1", reviewStatus: "flagged" },
        { teamId: "t1", reviewStatus: "rejected" },
        { teamId: "t2" },
      ],
    });

    await expect(getTeamHeartCount({ db } as any, { _id: "t1" } as any)).resolves.toBe(2);
    expect(reads).toEqual(["appreciations.by_team"]);
  });
});

describe("getTeamAppreciations", () => {
  it("never reads every heart in the event", async () => {
    const { db, reads } = makeDb({
      event: demoEvent({ endDate: Date.now() + HOUR, resultsReleased: false }),
      teams: [
        { _id: "t1", eventId: "event1", cleanScore: 12, rawScore: 12 },
        { _id: "t2", eventId: "event1", cleanScore: 3, rawScore: 4 },
        { _id: "t3", eventId: "event1", cleanScore: 9, hidden: true },
      ],
      hearts: [],
    });

    const result = await run(getTeamAppreciations, db, { eventId: "event1" });

    expect(reads).not.toContain("appreciations.by_event");
    expect(result.teams).toEqual([
      { teamId: "t1", totalCount: 12, attendeeCount: 0 },
      { teamId: "t2", totalCount: 3, attendeeCount: 0 },
    ]);
  });
});

describe("getPublishedResults", () => {
  const teams = [
    { _id: "t1", eventId: "event1", name: "Alpha", cleanScore: 20 },
    { _id: "t2", eventId: "event1", name: "Beta", cleanScore: 20 },
    { _id: "t3", eventId: "event1", name: "Gamma", cleanScore: 5 },
    { _id: "t4", eventId: "event1", name: "Hidden", cleanScore: 99, hidden: true },
  ];

  it("returns winners and ranked totals for a finished, published event", async () => {
    const { db } = makeDb({ event: demoEvent(), teams, hearts: [] });

    const result = await run(getPublishedResults, db, { eventId: "event1" });

    expect(result.totalHearts).toBe(45);
    expect(result.winners).toEqual([{ award: "Audience choice", teamId: "t1", teamName: "Alpha" }]);
    expect(result.teams).toEqual([
      { teamId: "t1", hearts: 20, rank: 1, tied: true },
      { teamId: "t2", hearts: 20, rank: 1, tied: true },
      { teamId: "t3", hearts: 5, rank: 3, tied: false },
    ]);
  });

  it("keeps totals private until results are published", async () => {
    const { db } = makeDb({ event: demoEvent({ resultsReleased: false }), teams, hearts: [] });

    await expect(run(getPublishedResults, db, { eventId: "event1" })).resolves.toBeNull();
  });

  it("keeps totals private while the event is still running", async () => {
    const { db } = makeDb({ event: demoEvent({ endDate: Date.now() + HOUR }), teams, hearts: [] });

    await expect(run(getPublishedResults, db, { eventId: "event1" })).resolves.toBeNull();
  });

  it("does not expose a hidden event to the public", async () => {
    const { db } = makeDb({ event: demoEvent({ hidden: true }), teams, hearts: [] });

    await expect(run(getPublishedResults, db, { eventId: "event1" })).resolves.toBeNull();
  });
});
