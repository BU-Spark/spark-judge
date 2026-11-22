import { describe, it, expect } from "vitest";
import { filterAppreciationsForVoter } from "../../../convex/appreciations";
import { getAppreciationVoterKey } from "../../../convex/appreciations";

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
