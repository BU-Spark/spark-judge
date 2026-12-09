import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { useState } from "react";

const queryResults = vi.hoisted(() => new Map<string, unknown>());
const mutations = vi.hoisted(() => new Map<string, ReturnType<typeof vi.fn>>());

vi.mock("convex/react", () => ({
  useQuery: (ref: { _name: string }, args: unknown) =>
    args === "skip" ? undefined : queryResults.get(ref._name),
  useQueries: () => ({}),
  useMutation: (ref: { _name: string }) => {
    if (!mutations.has(ref._name)) mutations.set(ref._name, vi.fn().mockResolvedValue(null));
    return mutations.get(ref._name);
  },
  useAction: () => vi.fn(),
}));

vi.mock("../../../convex/_generated/api", () => {
  const moduleProxy = (mod: string) =>
    new Proxy({}, { get: (_target, fn) => ({ _name: `${mod}.${String(fn)}` }) });
  return { api: new Proxy({}, { get: (_target, mod) => moduleProxy(String(mod)) }) };
});

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// The overview and results views are tested on their own; here they only need
// to expose the shared lock actions so the workspace wiring can be checked.
function LockProbe({ label, onLock }: { label: string; onLock: () => Promise<any> }) {
  const [outcome, setOutcome] = useState("");
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          void onLock().then((result) => setOutcome(result.ok ? "locked" : `failed: ${result.failure.message}`))
        }
      >
        {label}
      </button>
      <output>{outcome}</output>
    </div>
  );
}
vi.mock("../../../src/features/admin/tabs/HackathonOverviewTab", () => ({
  HackathonOverviewTab: (props: any) => (
    <div>
      <LockProbe label="Overview lock" onLock={props.onLockScoring} />
      <button type="button" onClick={props.onRequestUnlock}>
        Unlock scoring…
      </button>
    </div>
  ),
}));
vi.mock("../../../src/features/admin/tabs/ResultsTab", () => ({
  ResultsTab: (props: any) => <LockProbe label="Results lock" onLock={props.onLock} />,
}));
vi.mock("../../../src/features/admin/tabs/ScoresTab", () => ({
  ScoresTab: () => <p>Rankings view</p>,
}));

import { EventWorkspace } from "../../../src/features/admin/workspace/EventWorkspace";

const NOW = Date.now();
function makeEvent(overrides: Record<string, unknown> = {}) {
  return {
    _id: "event1",
    name: "Spring Hack",
    description: "",
    mode: "hackathon",
    status: "active",
    startDate: NOW - 3_600_000,
    endDate: NOW + 3_600_000,
    categories: [
      { name: "Design", weight: 1 },
      { name: "Impact", weight: 1 },
    ],
    tracks: ["AI"],
    judgeCode: "OLD",
    enableCohorts: false,
    teams: [],
    resultsReleased: false,
    ...overrides,
  };
}

function setEvent(event: Record<string, unknown>) {
  queryResults.set("events.getEvent", event);
}

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.search}</p>;
}

function renderWorkspace(search = "?tab=settings") {
  // A fresh element each time so React re-renders and re-reads the mocked queries.
  const ui = () => (
    <MemoryRouter initialEntries={[`/admin/events/event1${search}`]}>
      <Routes>
        <Route
          path="/admin/events/:eventId"
          element={
            <>
              <EventWorkspace eventId={"event1" as any} />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  );
  const view = render(ui());
  return { ...view, rerenderSame: () => view.rerender(ui()) };
}

const saveButton = () => screen.getByRole("button", { name: "Save changes" });

beforeEach(() => {
  queryResults.clear();
  mutations.clear();
  setEvent(makeEvent());
  queryResults.set("scores.getEventScores", []);
  queryResults.set("prizes.listEventPrizes", [
    { _id: "prize1", name: "Best Overall", type: "general", scoreBasis: "overall", isActive: true, sortOrder: 0 },
  ]);
});

describe("navigation", () => {
  it("shows the same four sections and opens Overview by default", () => {
    renderWorkspace("");
    const nav = screen.getByRole("navigation", { name: "Event sections" });
    expect(within(nav).getAllByRole("button").map((b) => b.textContent?.replace(/\d+$/, ""))).toEqual([
      "Overview",
      "Teams",
      "Results",
      "Settings",
    ]);
    expect(within(nav).getByRole("button", { name: /Overview/ })).toHaveAttribute("aria-current", "page");
  });

  it.each([
    ["?tab=details", "?tab=settings"],
    ["?tab=prizes", "?tab=settings&focus=settings-prizes"],
    ["?tab=teams", "?tab=projects"],
    ["?tab=scores", "?tab=results&view=rankings"],
    ["?tab=winners", "?tab=results&view=winners"],
    ["?tab=scores&scoresView=winners", "?tab=results&view=winners&resultView=choose"],
  ])("rewrites the old link %s to %s", async (from, to) => {
    renderWorkspace(from);
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(to));
  });

  it("asks before leaving Settings with unsaved changes", () => {
    renderWorkspace();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Draft name" } });
    fireEvent.click(screen.getByRole("button", { name: /Results/ }));

    const dialog = screen.getByRole("dialog", { name: "Leave without saving?" });
    expect(dialog).toHaveAttribute("open");
    expect(screen.getByTestId("location")).toHaveTextContent("?tab=settings");

    fireEvent.click(within(dialog).getByRole("button", { name: "Discard changes" }));
    expect(screen.getByTestId("location")).toHaveTextContent("?tab=results");
  });
});

describe("settings save", () => {
  it("saves only the changed section, and judging as one combined mutation", async () => {
    renderWorkspace();
    fireEvent.change(screen.getByLabelText("Judge code"), { target: { value: "NEW-CODE" } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(mutations.get("events.updateJudgingSettings")).toHaveBeenCalledTimes(1));
    expect(mutations.get("events.updateJudgingSettings")).toHaveBeenCalledWith({
      eventId: "event1",
      categories: [expect.objectContaining({ name: "Design" }), expect.objectContaining({ name: "Impact" })],
      enableCohorts: false,
      judgeCode: "NEW-CODE",
    });
    expect(mutations.get("events.updateEventDetails")).not.toHaveBeenCalled();
    expect(mutations.get("prizes.saveEventPrizes")).not.toHaveBeenCalled();
  });

  it("saves every changed section from one button", async () => {
    renderWorkspace();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Spring Hack 2027" } });
    fireEvent.change(screen.getByLabelText("Judge code"), { target: { value: "NEW-CODE" } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(mutations.get("events.updateJudgingSettings")).toHaveBeenCalledTimes(1));
    expect(mutations.get("events.updateEventDetails")).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event1", name: "Spring Hack 2027", tracks: ["AI"] }),
    );
  });

  it("blocks the save and points at the field when the rubric doesn't add to 100%", async () => {
    renderWorkspace();
    fireEvent.change(screen.getByLabelText("Design weight, percent"), { target: { value: "10" } });
    fireEvent.click(saveButton());

    expect(await screen.findByText(/Percentages must add up to 100%/)).toBeInTheDocument();
    expect(mutations.get("events.updateJudgingSettings")).not.toHaveBeenCalled();
  });

  it("locks judging fields once scores exist but keeps tracks editable", () => {
    queryResults.set("scores.getEventScores", [{ judgeCount: 2, scores: [{}] }]);
    renderWorkspace();
    expect(screen.getByLabelText("Judge code")).toBeDisabled();
    expect(screen.getByLabelText(/Tracks/)).not.toBeDisabled();
    expect(screen.getByText(/judges have started scoring/)).toBeInTheDocument();
  });

  it("shows a persistent failure, keeps the edit, and retries", async () => {
    renderWorkspace();
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error("Judging settings are locked once scoring has started"))
      .mockResolvedValueOnce(null);
    mutations.set("events.updateJudgingSettings", save);
    fireEvent.change(screen.getByLabelText("Judge code"), { target: { value: "NEW-CODE" } });
    fireEvent.click(saveButton());

    expect(await screen.findByText("The judging settings didn't save")).toBeInTheDocument();
    expect(screen.getByLabelText("Judge code")).toHaveValue("NEW-CODE");

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText("The judging settings didn't save")).not.toBeInTheDocument());
  });
});

describe("hydration", () => {
  it("applies server changes silently when the section has no edits", () => {
    const { rerenderSame } = renderWorkspace();
    setEvent(makeEvent({ name: "Renamed elsewhere" }));
    rerenderSame();
    expect(screen.getByLabelText("Name")).toHaveValue("Renamed elsewhere");
    expect(screen.queryByText("Someone else changed these settings")).not.toBeInTheDocument();
  });

  it("keeps unsaved edits when the server changes and offers Load latest", () => {
    const { rerenderSame } = renderWorkspace();
    fireEvent.change(screen.getByLabelText("Judge code"), { target: { value: "MINE-123" } });

    setEvent(makeEvent({ judgeCode: "THEIRS-123" }));
    rerenderSame();
    expect(screen.getByLabelText("Judge code")).toHaveValue("MINE-123");
    expect(screen.getByText("Someone else changed these settings")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Load latest" }));
    expect(screen.getByLabelText("Judge code")).toHaveValue("THEIRS-123");
    expect(screen.queryByText("Someone else changed these settings")).not.toBeInTheDocument();
  });

  it("does not wipe edits when unrelated event data (teams) changes", () => {
    const { rerenderSame } = renderWorkspace();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Draft name" } });
    setEvent(makeEvent({ teams: [{ _id: "t1", name: "Alpha", members: [] }] }));
    rerenderSame();
    expect(screen.getByLabelText("Name")).toHaveValue("Draft name");
    expect(screen.queryByText("Someone else changed these settings")).not.toBeInTheDocument();
  });

  it("discards edits back to the saved values", () => {
    renderWorkspace();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Draft name" } });
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Spring Hack");
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });
});

describe("scoring lock", () => {
  it("unlock confirmation stays open with the failure and closes after a successful retry", async () => {
    setEvent(makeEvent({ scoringLockedAt: NOW - 1000 }));
    const setLock = vi.fn().mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValueOnce(null);
    mutations.set("events.setScoringLock", setLock);
    renderWorkspace("?tab=overview");

    fireEvent.click(screen.getByRole("button", { name: "Unlock scoring…" }));
    const dialog = screen.getByRole("dialog", { name: "Unlock scoring?" });
    expect(dialog).toHaveAttribute("open");

    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Unlock scoring" }));
    });
    expect(setLock).toHaveBeenCalledTimes(1);
    expect(dialog).toHaveAttribute("open");
    expect(screen.getByText("Scoring is still locked")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    });
    expect(setLock).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
  });

  it.each([
    ["?tab=overview", "Overview lock"],
    ["?tab=results&view=winners", "Results lock"],
  ])("%s locks through the shared handler and reports failure", async (search, label) => {
    const setLock = vi.fn().mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValueOnce(null);
    mutations.set("events.setScoringLock", setLock);
    renderWorkspace(search);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: label }));
    });
    expect(setLock).toHaveBeenCalledWith({ eventId: "event1", locked: true, reason: "Deliberation in progress" });
    expect(screen.getAllByRole("status")[0]).toHaveTextContent(/^failed: /);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: label }));
    });
    expect(setLock).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("locked");
  });
});
