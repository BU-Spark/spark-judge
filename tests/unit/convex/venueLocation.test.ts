import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  evaluateAppreciationRequest,
  venueLocationError,
} from "../../../convex/demoDayIntegrity";

vi.mock("@convex-dev/auth/server", () => ({ getAuthUserId: vi.fn() }));

// About 150 m around the venue, as configured for Demo Day.
const VENUE = {
  venueLocationEnabled: true,
  venueLatitude: 42.35,
  venueLongitude: -71.1031,
  venueRadiusMeters: 150,
};

function queryResult(rows: any[] = []) {
  const result = {
    withIndex: () => result,
    filter: () => result,
    order: () => result,
    first: async () => rows[0] ?? null,
    collect: async () => rows,
    take: async (n: number) => rows.slice(0, n),
  };
  return result;
}

function activeEvent(overrides: Record<string, unknown> = {}) {
  return {
    _id: "event",
    mode: "demo_day",
    hidden: false,
    captchaEnabled: true,
    startDate: Date.now() - 60_000,
    endDate: Date.now() + 60_000,
    ...VENUE,
    ...overrides,
  };
}

async function evaluate(event: any, location: any) {
  const ctx = {
    db: {
      get: async () => event,
      query: () => queryResult([]),
      patch: vi.fn(),
      insert: vi.fn(async () => "pass"),
    },
  };
  return await (evaluateAppreciationRequest as any)._handler(ctx, {
    eventId: "event",
    voterUserId: "voter",
    attendeeId: "browser",
    fingerprintKey: "fp",
    ipAddress: "192.0.2.1",
    userAgent: "test",
    captchaVerified: true,
    location,
    clientSignals: { webdriver: false, isLikelyMobile: true },
  });
}

describe("venue location check", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthUserId).mockResolvedValue("voter" as any);
  });

  it("allows a vote from inside the venue", async () => {
    const result = await evaluate(activeEvent(), {
      status: "unknown",
      latitude: 42.3501,
      longitude: -71.1032,
      accuracyMeters: 30,
    });
    expect(result.allowed).toBe(true);
  });

  it("allows a coarse indoor reading whose uncertainty reaches the venue", async () => {
    // About 250 m away, but only accurate to 200 m.
    const result = await evaluate(activeEvent(), {
      status: "unknown",
      latitude: 42.35225,
      longitude: -71.1031,
      accuracyMeters: 200,
    });
    expect(result.allowed).toBe(true);
  });

  it("refuses a vote from across town without asking for a CAPTCHA", async () => {
    const result = await evaluate(activeEvent(), {
      status: "unknown",
      latitude: 42.3601,
      longitude: -71.0589,
      accuracyMeters: 20,
    });
    expect(result).toMatchObject({ allowed: false, requiresCaptcha: false });
    expect(result.error).toMatch(/only work at Demo Day/);
  });

  it.each([
    [{ status: "denied" }, /Allow location access/],
    [{ status: "unavailable" }, /couldn't get your location/],
    [undefined, /couldn't get your location/],
    [
      { status: "unknown", latitude: 42.35, longitude: -71.1031, accuracyMeters: 5000 },
      /isn't precise enough/,
    ],
  ])("refuses a vote without a usable location (%j)", async (location, message) => {
    const result = await evaluate(activeEvent(), location);
    expect(result).toMatchObject({ allowed: false, requiresCaptcha: false });
    expect(result.error).toMatch(message);
  });

  it("does not block voting when the venue check is off or unconfigured", () => {
    expect(
      venueLocationError(activeEvent({ venueLocationEnabled: false }) as any, "denied"),
    ).toBeNull();
    expect(
      venueLocationError(activeEvent({ venueLatitude: undefined }) as any, "denied"),
    ).toBeNull();
  });
});
