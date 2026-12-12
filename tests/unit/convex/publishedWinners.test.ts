import { describe, expect, it } from "vitest";
import { getPublishedWinners } from "../../../convex/resultPublication";
import { overallWinner, winnerSummary } from "../../../src/lib/publishedWinners";

function ctxWith(rows: Record<string, any[]>) {
  const query = (table: string) => {
    const result = {
      withIndex: () => result,
      collect: async () => rows[table] ?? [],
    };
    return result;
  };
  return { db: { query } } as any;
}

const teams = [
  { _id: "t1", name: "EMBR" },
  { _id: "t2", name: "Critroom" },
  { _id: "t3", name: "Hidden Team", hidden: true },
] as any[];

function event(overrides: Record<string, unknown> = {}) {
  return { _id: "event", mode: "hackathon", resultsReleased: true, ...overrides } as any;
}

describe("getPublishedWinners", () => {
  it("returns nothing until results are released", async () => {
    const ctx = ctxWith({ prizeWinners: [{ prizeId: "p1", teamId: "t1" }] });
    expect(await getPublishedWinners(ctx, event({ resultsReleased: false }), teams)).toEqual([]);
  });

  it("orders prize winners and drops hidden teams and inactive prizes", async () => {
    const ctx = ctxWith({
      prizes: [
        { _id: "p1", name: "Top Overall", sortOrder: 0 },
        { _id: "p2", name: "Best Use of Figma", sortOrder: 2 },
        { _id: "p3", name: "Retired prize", sortOrder: 1, isActive: false },
      ],
      prizeWinners: [
        { prizeId: "p2", teamId: "t2" },
        { prizeId: "p3", teamId: "t1" },
        { prizeId: "p1", teamId: "t3" },
        { prizeId: "p1", teamId: "t1" },
      ],
    });
    expect(await getPublishedWinners(ctx, event(), teams)).toEqual([
      { award: "Top Overall", teamId: "t1", teamName: "EMBR" },
      { award: "Best Use of Figma", teamId: "t2", teamName: "Critroom" },
    ]);
  });

  it("keeps placements only when a prize has several winners", async () => {
    const ctx = ctxWith({
      prizes: [{ _id: "p1", name: "Grand Prize", sortOrder: 0 }],
      prizeWinners: [
        { prizeId: "p1", teamId: "t2", placement: 2 },
        { prizeId: "p1", teamId: "t1", placement: 1 },
      ],
    });
    const winners = await getPublishedWinners(ctx, event(), teams);
    expect(winners.map((winner) => [winner.teamName, winner.placement])).toEqual([
      ["EMBR", 1],
      ["Critroom", 2],
    ]);
  });

  it("falls back to overall and category winners on older events", async () => {
    const legacy = event({
      overallWinner: "t1",
      categoryWinners: [
        { category: "Design", teamId: "t2" },
        { category: "Presentation", teamId: "t3" },
      ],
    });
    expect(await getPublishedWinners(ctxWith({}), legacy, teams)).toEqual([
      { award: "Overall winner", teamId: "t1", teamName: "EMBR" },
      { award: "Design", teamId: "t2", teamName: "Critroom" },
    ]);
  });

  it("labels a Code & Tell winner", async () => {
    const codeAndTell = event({ mode: "code_and_tell", overallWinner: "t2" });
    expect(await getPublishedWinners(ctxWith({}), codeAndTell, teams)).toEqual([
      { award: "Winner", teamId: "t2", teamName: "Critroom" },
    ]);
  });
});

describe("winnerSummary", () => {
  const winner = (award: string, teamName: string, placement?: number) => ({
    award,
    teamName,
    teamId: teamName,
    ...(placement === undefined ? {} : { placement }),
  });

  it("leads with the first award and counts the rest", () => {
    expect(winnerSummary([winner("Top Overall", "EMBR"), winner("Design", "Percent")])).toBe(
      "Top Overall: EMBR, and 1 more award",
    );
    expect(winnerSummary([winner("Winner", "StutterStep, Inc.")])).toBe("Winner: StutterStep, Inc.");
    expect(winnerSummary([winner("Grand Prize", "EMBR", 1)])).toBe("Grand Prize · 1st: EMBR");
    expect(winnerSummary([])).toBeNull();
  });
});

describe("overallWinner", () => {
  const row = (award: string, teamId: string, placement?: number) => ({
    award,
    teamId,
    teamName: teamId,
    ...(placement === undefined ? {} : { placement }),
  });
  it("picks the overall award wherever it sits in the order", () => {
    expect(
      overallWinner([row("Best Use of Figma", "a"), row("Best Overall", "b")])
        ?.teamId,
    ).toBe("b");
  });
  it("picks first place when the overall award has placements", () => {
    expect(
      overallWinner([row("Top Overall", "a", 2), row("Top Overall", "b", 1)])
        ?.teamId,
    ).toBe("b");
  });
  it("is null when no award is the overall one", () => {
    expect(overallWinner([row("Art & Design #1", "a")])).toBeNull();
  });
});
