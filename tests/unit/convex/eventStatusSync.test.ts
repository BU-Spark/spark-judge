import { describe, expect, it, vi } from "vitest";

import { syncScheduledEventStatuses } from "../../../convex/events";
import crons from "../../../convex/crons";

const NOW = Date.UTC(2026, 11, 11, 21, 0, 30); // Dec 11 2026, 4:00:30 PM ET
const HOUR = 60 * 60 * 1000;

type FakeEvent = {
  _id: string;
  mode?: string;
  status: "upcoming" | "active" | "past";
  startDate: number;
  endDate: number;
  codeAndTellPhase?: string;
};

function makeCtx(events: FakeEvent[]) {
  const patch = vi.fn(async (_id: string, _value: Record<string, unknown>) => {});
  const ctx = {
    db: {
      query: vi.fn((table: string) => {
        expect(table).toBe("events");
        return { collect: async () => events };
      }),
      patch,
    },
  };
  return { ctx, patch };
}

const run = (ctx: unknown) =>
  (syncScheduledEventStatuses as any)._handler(ctx, {}) as Promise<{ updated: number }>;

describe("syncScheduledEventStatuses", () => {
  it("opens a Demo Day event once its start time passes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { ctx, patch } = makeCtx([
      { _id: "demo", mode: "demo_day", status: "upcoming", startDate: NOW - 30_000, endDate: NOW + 3 * HOUR },
    ]);
    await expect(run(ctx)).resolves.toEqual({ updated: 1 });
    expect(patch).toHaveBeenCalledWith("demo", { status: "active" });
    vi.useRealTimers();
  });

  it("closes an event after its end time and leaves in-sync events alone", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { ctx, patch } = makeCtx([
      { _id: "ended", mode: "demo_day", status: "active", startDate: NOW - 4 * HOUR, endDate: NOW - 1000 },
      { _id: "later", mode: "hackathon", status: "upcoming", startDate: NOW + HOUR, endDate: NOW + 2 * HOUR },
    ]);
    await expect(run(ctx)).resolves.toEqual({ updated: 1 });
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith("ended", { status: "past" });
    vi.useRealTimers();
  });

  it("never touches Code & Tell events, whose status doubles as a phase", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { ctx, patch } = makeCtx([
      { _id: "cat", mode: "code_and_tell", status: "upcoming", startDate: NOW - HOUR, endDate: NOW + HOUR },
    ]);
    await expect(run(ctx)).resolves.toEqual({ updated: 0 });
    expect(patch).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("runs every minute from the cron table", () => {
    const job = (crons as any).crons["sync scheduled event statuses"];
    expect(job.schedule).toEqual({ type: "interval", minutes: 1 });
    expect(job.name).toBe("events:syncScheduledEventStatuses");
  });
});
