import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";

import { AdminShell } from "@/features/admin/shell/AdminShell";
import { AdminHomeRoute } from "@/features/admin/routes/AdminHomeRoute";
import { AdminCreateEventRoute } from "@/features/admin/routes/AdminCreateEventRoute";
import { AdminEventRoute } from "@/features/admin/routes/AdminEventRoute";

const queryResults = vi.hoisted(() => new Map<string, unknown>());

vi.mock("convex/react", () => ({
  useQuery: (queryRef: { _name?: string }) => {
    const name = queryRef?._name;
    return name && queryResults.has(name) ? queryResults.get(name) : undefined;
  },
  useMutation: () => vi.fn(),
  useAction: () => vi.fn(),
}));

vi.mock("../../convex/_generated/api", () => {
  const moduleProxy = (mod: string) =>
    new Proxy({}, { get: (_target, fn) => ({ _name: `${mod}.${String(fn)}` }) });
  return { api: new Proxy({}, { get: (_target, mod) => moduleProxy(String(mod)) }) };
});

vi.mock("@/features/admin/workspace/EventWorkspace", () => ({
  EventWorkspace: ({ eventId }: { eventId: string }) => <div>{`Workspace for ${eventId}`}</div>,
}));

const EVENT_ID = "k57bdc7q3hb3xnv5hxsf5fxwq57s3ch8";
const NOW = Date.now();

function renderAdmin(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<p>Public home</p>} />
        <Route path="/admin" element={<AdminShell />}>
          <Route index element={<AdminHomeRoute />} />
          <Route path="insights" element={<Navigate to="/admin" replace />} />
          <Route path="events/new" element={<AdminCreateEventRoute />} />
          <Route path="events/:eventId" element={<AdminEventRoute />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function signInAsAdmin() {
  queryResults.set("auth.loggedInUser", { _id: "user123" });
  queryResults.set("events.isUserAdmin", true);
}

const event = (overrides: Record<string, unknown>) => ({
  _id: "e",
  name: "Event",
  mode: "hackathon",
  status: "past",
  teamCount: 3,
  startDate: NOW - 86_400_000,
  endDate: NOW - 80_000_000,
  ...overrides,
});

describe("admin routes", () => {
  beforeEach(() => {
    queryResults.clear();
  });

  it("blocks non-admin users", () => {
    queryResults.set("auth.loggedInUser", { _id: "user123" });
    queryResults.set("events.isUserAdmin", false);
    renderAdmin("/admin");
    expect(screen.getByText("Access denied")).toBeInTheDocument();
  });

  it("renders the short create form", () => {
    signInAsAdmin();
    renderAdmin("/admin/events/new");
    expect(screen.getByRole("heading", { name: "New event" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Event format" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create event" })).toBeInTheDocument();
  });

  it("opens the event workspace for a valid id", () => {
    signInAsAdmin();
    renderAdmin(`/admin/events/${EVENT_ID}?tab=results`);
    expect(screen.getByText(`Workspace for ${EVENT_ID}`)).toBeInTheDocument();
  });

  it("explains a malformed event link", () => {
    signInAsAdmin();
    renderAdmin("/admin/events/not-an-id");
    expect(screen.getByText("Event link isn't valid")).toBeInTheDocument();
  });

  it("sends the retired insights page to the events list", () => {
    signInAsAdmin();
    queryResults.set("events.listEvents", { active: [], upcoming: [], past: [] });
    renderAdmin("/admin/insights");
    expect(screen.getByRole("heading", { name: "Events" })).toBeInTheDocument();
  });

  it("groups events by what they need and links each to its workspace", () => {
    signInAsAdmin();
    queryResults.set("events.listEvents", {
      active: [event({ _id: "live1", name: "CivicHacks", status: "active", endDate: NOW + 3_600_000 })],
      upcoming: [event({ _id: "up1", name: "DS+X", status: "upcoming", startDate: NOW + 86_400_000, endDate: NOW + 90_000_000 })],
      past: [
        event({ _id: "past1", name: "Demo Day Spring", mode: "demo_day", resultsReleased: false }),
        event({ _id: "past2", name: "Code & Tell Fall", mode: "code_and_tell", resultsReleased: true }),
      ],
    });
    renderAdmin("/admin");

    for (const [group, name] of [
      ["Live now", "CivicHacks"],
      ["Upcoming", "DS+X"],
      ["Needs results", "Demo Day Spring"],
      ["Published", "Code & Tell Fall"],
    ]) {
      const section = screen.getByRole("region", { name: new RegExp(group) });
      expect(section).toHaveTextContent(name);
    }
    expect(screen.getByRole("link", { name: /Demo Day Spring/ })).toHaveAttribute("href", "/admin/events/past1");
    expect(screen.getByRole("link", { name: "New event" })).toHaveAttribute("href", "/admin/events/new");
  });
});
