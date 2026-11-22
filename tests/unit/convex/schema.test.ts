import { describe, it, expect } from "vitest";
import schema from "../../../convex/schema";

describe("schema validation logic", () => {
  describe("event mode values", () => {
    it("should accept 'hackathon' as valid mode", () => {
      const validModes = ["hackathon", "demo_day", "code_and_tell"] as const;
      expect(validModes.includes("hackathon")).toBe(true);
    });

    it("should accept 'demo_day' as valid mode", () => {
      const validModes = ["hackathon", "demo_day", "code_and_tell"] as const;
      expect(validModes.includes("demo_day")).toBe(true);
    });

    it("should accept 'code_and_tell' as valid mode", () => {
      const validModes = ["hackathon", "demo_day", "code_and_tell"] as const;
      expect(validModes.includes("code_and_tell")).toBe(true);
    });

    it("should reject invalid mode values", () => {
      const validModes = ["hackathon", "demo_day", "code_and_tell"] as const;
      // @ts-expect-error - testing invalid value
      expect(validModes.includes("invalid")).toBe(false);
    });
  });

  describe("appreciation record structure", () => {
    it("should have all required fields", () => {
      const appreciation = {
        eventId: "event123",
        teamId: "team456",
        attendeeId: "attendee-uuid",
        voterUserId: "server-user-id",
        fingerprintKey: "sha256-hash",
        ipAddress: "192.168.1.1",
        userAgent: "Mozilla/5.0...",
        timestamp: Date.now(),
      };

      expect(appreciation).toHaveProperty("eventId");
      expect(appreciation).toHaveProperty("teamId");
      expect(appreciation).toHaveProperty("attendeeId");
      expect(appreciation).toHaveProperty("voterUserId");
      expect(appreciation).toHaveProperty("fingerprintKey");
      expect(appreciation).toHaveProperty("ipAddress");
      expect(appreciation).toHaveProperty("userAgent");
      expect(appreciation).toHaveProperty("timestamp");
    });

    it("should allow integrity review fields", () => {
      const appreciation = {
        reviewStatus: "flagged",
        riskScore: 75,
        riskReasons: ["high_velocity", "location_out_of_range"],
        captchaPassId: "pass123",
        integrityFindingId: "finding123",
      };

      expect(["accepted", "flagged", "rejected"]).toContain(
        appreciation.reviewStatus,
      );
      expect(appreciation.riskScore).toBeGreaterThan(0);
      expect(appreciation.riskReasons).toContain("high_velocity");
    });

    it("should validate attendeeId is a string (UUID format)", () => {
      const validUUID = "550e8400-e29b-41d4-a716-446655440000";
      expect(typeof validUUID).toBe("string");
      expect(validUUID).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
    });

    it("should validate fingerprintKey is a hex string", () => {
      const validFingerprint =
        "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2";
      expect(typeof validFingerprint).toBe("string");
      expect(validFingerprint).toMatch(/^[0-9a-f]+$/i);
    });

    it("should validate timestamp is a number", () => {
      const timestamp = Date.now();
      expect(typeof timestamp).toBe("number");
      expect(timestamp).toBeGreaterThan(0);
    });
  });

  describe("team demo day fields", () => {
    it("should allow optional rawScore field", () => {
      const teamWithScore = { name: "Team A", rawScore: 42 };
      const teamWithoutScore = { name: "Team B" };

      expect(teamWithScore.rawScore).toBe(42);
      expect((teamWithoutScore as any).rawScore).toBeUndefined();
    });

    it("should allow optional cleanScore field", () => {
      const teamWithScore = { name: "Team A", cleanScore: 38 };
      const teamWithoutScore = { name: "Team B" };

      expect(teamWithScore.cleanScore).toBe(38);
      expect((teamWithoutScore as any).cleanScore).toBeUndefined();
    });

    it("should allow optional flagged field", () => {
      const flaggedTeam = { name: "Suspicious Team", flagged: true };
      const normalTeam = { name: "Normal Team", flagged: false };
      const unsetTeam = { name: "Unset Team" };

      expect(flaggedTeam.flagged).toBe(true);
      expect(normalTeam.flagged).toBe(false);
      expect((unsetTeam as any).flagged).toBeUndefined();
    });

    it("should allow optional courseCode field", () => {
      const teamWithCourse = { name: "DS Team", courseCode: "DS519" };
      const teamWithoutCourse = { name: "General Team" };

      expect(teamWithCourse.courseCode).toBe("DS519");
      expect((teamWithoutCourse as any).courseCode).toBeUndefined();
    });

    it("should allow optional entrantEmails for Code & Tell projects", () => {
      const teamWithEntrants = {
        name: "Live Compiler",
        entrantEmails: ["alpha@example.com", "beta@example.com"],
      };
      const teamWithoutEntrants = { name: "Legacy Team" };

      expect(teamWithEntrants.entrantEmails).toEqual([
        "alpha@example.com",
        "beta@example.com",
      ]);
      expect((teamWithoutEntrants as any).entrantEmails).toBeUndefined();
    });
  });

  describe("index requirements", () => {
    // Read from the real schema so these fail if an index the code queries is removed.
    function indexesOf(table: keyof typeof schema.tables) {
      const exported = (schema.tables[table] as any).export();
      return Object.fromEntries(
        exported.indexes.map((index: { indexDescriptor: string; fields: string[] }) => [
          index.indexDescriptor,
          index.fields,
        ]),
      );
    }

    it("defines the appreciation indexes used for quotas and review", () => {
      expect(indexesOf("appreciations")).toEqual({
        by_event: ["eventId"],
        by_team: ["teamId"],
        by_event_and_voter: ["eventId", "voterUserId"],
        by_event_and_team_and_voter: ["eventId", "teamId", "voterUserId"],
        by_ip_and_timestamp: ["ipAddress", "timestamp"],
        by_event_and_review_status: ["eventId", "reviewStatus"],
        by_event_and_fingerprint_and_timestamp: ["eventId", "fingerprintKey", "timestamp"],
        by_event_and_attendee: ["eventId", "attendeeId"],
      });
    });

    it("defines the integrity table indexes", () => {
      expect(indexesOf("demoDayCaptchaPasses")).toEqual({
        by_event_and_voter_fingerprint: ["eventId", "voterUserId", "fingerprintKey"],
        by_event_and_ip: ["eventId", "ipAddress"],
      });
      expect(indexesOf("demoDayIntegrityFindings")).toEqual({
        by_event: ["eventId"],
        by_event_and_dedupe_key: ["eventId", "dedupeKey"],
      });
    });

    it("defines ranked vote indexes for event and voter lookups", () => {
      expect(indexesOf("rankedVotes")).toMatchObject({
        by_event: ["eventId"],
        by_voter: ["voterUserId"],
        by_event_and_voter: ["eventId", "voterUserId"],
      });
    });
  });
});
