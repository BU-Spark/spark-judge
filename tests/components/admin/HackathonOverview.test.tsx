import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

let progressResult: unknown = undefined;
vi.mock("convex/react", () => ({
  useQueries: () => ({ progress: progressResult }),
}));
vi.mock("../../../convex/_generated/api", () => ({
  api: { judgeAssignments: { getJudgingProgress: "getJudgingProgress" } },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { HackathonOverviewTab } from "../../../src/features/admin/tabs/HackathonOverviewTab";
import { toRecoverableFailure } from "../../../src/lib/operationOutcome";

const NOW = Date.now();
const teams = [
  { _id: "t1", name: "Alpha", track: "Health", githubUrl: "https://github.com/a/a", submittedBy: "u1" },
  { _id: "t2", name: "Beta", track: "Health", githubUrl: "https://github.com/b/b", submittedBy: "u2" },
  { _id: "t3", name: "Gamma", track: "Health", githubUrl: "https://github.com/c/c", submittedBy: "u3" },
  { _id: "t4", name: "Delta", track: "Health", githubUrl: "https://github.com/d/d", submittedBy: "u4" },
];
const score = (judgeId: string, teamId: string, totalScore: number) => ({
  judgeId,
  teamId,
  totalScore,
  submittedAt: NOW - 60_000,
});
const detailedScores = {
  teamRankings: [
    { team: teams[0], scores: [score("j1", "t1", 30), score("j2", "t1", 32), score("j3", "t1", 28)] },
    { team: teams[1], scores: [score("j1", "t2", 25)] },
    { team: teams[2], scores: [] },
    { team: teams[3], scores: [] },
  ],
  judgeBreakdown: [],
};

function renderOverview(overrides: Record<string, unknown> = {}) {
  const props = {
    event: {
      _id: "event1",
      name: "DS+X",
      judgeCode: "CODE",
      categories: [{ name: "Impact" }],
      enableCohorts: true,
      startDate: NOW - 3_600_000,
      endDate: NOW + 3_600_000,
      teams,
    },
    status: "active" as const,
    prizes: [{ _id: "p1", isActive: true }],
    detailedScores,
    locking: false,
    onNavigate: vi.fn(),
    onLockScoring: vi.fn().mockResolvedValue({ ok: true }),
    ...overrides,
  };
  render(<HackathonOverviewTab {...(props as any)} />);
  return props;
}

beforeEach(() => {
  progressResult = {
    requiresCode: true,
    cohortsEnabled: true,
    judges: [
      {
        judgeId: "j1",
        name: "Priya Nair",
        email: "priya@bu.edu",
        isAdmin: false,
        verified: true,
        claimedTeamIds: ["t1", "t2", "t3"],
        scoredTeamIds: ["t1", "t2"],
        lastScoredAt: NOW - 60_000,
        possibleConflictTeamIds: ["t3"],
      },
      {
        judgeId: "j2",
        name: "Ben Ortiz",
        isAdmin: false,
        verified: true,
        claimedTeamIds: ["t1", "t2"],
        scoredTeamIds: ["t1"],
        lastScoredAt: NOW - 30 * 60_000,
        possibleConflictTeamIds: [],
      },
      {
        judgeId: "j4",
        name: "New Judge",
        isAdmin: false,
        verified: false,
        claimedTeamIds: [],
        scoredTeamIds: [],
        possibleConflictTeamIds: [],
      },
    ],
  };
});

describe("HackathonOverviewTab", () => {
  it("reports teams without scores instead of requiring judge assignments", () => {
    renderOverview();
    const section = screen.getByRole("heading", { name: "Missing scores" }).closest("section")!;
    expect(section).toHaveTextContent("2 teams have no scores.");
    const rows = within(section).getAllByRole("listitem").map((row) => row.textContent);
    expect(rows).toEqual([
      "GammaNo scores yet",
      "DeltaNo scores yet",
    ]);
  });

  it("shows judge status, conflicts, and missing code entry", () => {
    renderOverview();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Active")).toBeInTheDocument();
    expect(within(table).getByText("Hasn't entered code")).toBeInTheDocument();
    expect(within(table).getByText("Listed on Gamma")).toBeInTheDocument();
  });

  it("summarizes open work before locking and locks on confirm", async () => {
    const props = renderOverview();
    fireEvent.click(screen.getByRole("button", { name: "Lock scoring" }));
    const dialog = screen.getByRole("dialog", { hidden: true });
    expect(dialog).toHaveTextContent("2 teams have no scores yet.");
    expect(dialog).not.toHaveTextContent("assigned");
    expect(dialog).toHaveTextContent("1 judge is listed on a team.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Lock scoring", hidden: true }));
    await waitFor(() => expect(props.onLockScoring).toHaveBeenCalledTimes(1));
  });

  it("closes the lock dialog after a successful lock", async () => {
    renderOverview();
    fireEvent.click(screen.getByRole("button", { name: "Lock scoring" }));
    const dialog = screen.getByRole("dialog", { hidden: true });
    expect(dialog).toHaveAttribute("open");
    fireEvent.click(within(dialog).getByRole("button", { name: "Lock scoring", hidden: true }));
    await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
  });

  it("keeps the lock dialog open with the failure, retries, and clears it on cancel", async () => {
    const failure = toRecoverableFailure(new Error("Failed to fetch"), "lock scoring");
    const onLockScoring = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, failure })
      .mockResolvedValueOnce({ ok: false, failure })
      .mockResolvedValueOnce({ ok: true });
    renderOverview({ onLockScoring });
    fireEvent.click(screen.getByRole("button", { name: "Lock scoring" }));
    const dialog = screen.getByRole("dialog", { hidden: true });
    fireEvent.click(within(dialog).getByRole("button", { name: "Lock scoring", hidden: true }));

    expect(await within(dialog).findByText("Scoring is still unlocked")).toBeInTheDocument();
    expect(dialog).toHaveAttribute("open");

    fireEvent.click(within(dialog).getByRole("button", { name: "Try again", hidden: true }));
    await waitFor(() => expect(onLockScoring).toHaveBeenCalledTimes(2));
    expect(await within(dialog).findByText("Scoring is still unlocked")).toBeInTheDocument();
    expect(dialog).toHaveAttribute("open");

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel", hidden: true }));
    expect(dialog).not.toHaveAttribute("open");
    fireEvent.click(screen.getByRole("button", { name: "Lock scoring" }));
    expect(within(dialog).queryByText("Scoring is still unlocked")).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Lock scoring", hidden: true }));
    await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
    expect(onLockScoring).toHaveBeenCalledTimes(3);
  });

  it("offers unlock while scoring is locked and results are unpublished", () => {
    const onRequestUnlock = vi.fn();
    const props = renderOverview({
      event: {
        _id: "event1",
        name: "DS+X",
        judgeCode: "CODE",
        categories: [{ name: "Impact" }],
        startDate: NOW - 3_600_000,
        endDate: NOW + 3_600_000,
        scoringLockedAt: NOW - 60_000,
        teams,
      },
      onRequestUnlock,
    });
    fireEvent.click(screen.getByRole("button", { name: "Unlock scoring…" }));
    expect(onRequestUnlock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Choose winners" }));
    expect(props.onNavigate).toHaveBeenCalledWith("results");
  });

  it("shows readiness blockers before the event and routes to the fix", () => {
    const props = renderOverview({
      status: "upcoming",
      prizes: [],
      detailedScores: { teamRankings: [], judgeBreakdown: [] },
    });
    expect(screen.getByText("Add at least one prize")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add prizes" }));
    expect(props.onNavigate).toHaveBeenCalledWith("prizes");
  });

  it("keeps working when the progress query is unavailable", () => {
    progressResult = new Error("Could not find public function");
    renderOverview();
    expect(screen.getByText(/Judge details couldn't load/)).toBeInTheDocument();
    const section = screen.getByRole("heading", { name: "Missing scores" }).closest("section")!;
    expect(section).toHaveTextContent("2 teams have no scores.");
  });
});
