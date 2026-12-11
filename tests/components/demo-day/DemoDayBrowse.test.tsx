import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Id } from "../../../convex/_generated/dataModel";

// Hoisted mock implementation references
const mockUseAttendeeIdentity = vi.hoisted(() => vi.fn());
const mockUseAppreciation = vi.hoisted(() => vi.fn());
const mockUseQuery = vi.hoisted(() => vi.fn());
const mockUseMutation = vi.hoisted(() => vi.fn(() => vi.fn()));
const mockPublishedResults = vi.hoisted(() => vi.fn());

vi.mock("convex/react", () => ({
  // The page asks for hearts first, then for published results, which it
  // skips until the event has ended and results are out.
  useQuery: (_query: unknown, args: unknown) =>
    args === "skip"
      ? undefined
      : args && Object.keys(args as object).length === 1 && mockPublishedResults.getMockImplementation()
        ? mockPublishedResults()
        : mockUseQuery(),
  useMutation: () => mockUseMutation(),
}));

vi.mock("@/lib/demoDayIdentity", () => ({
  useAttendeeIdentity: () => mockUseAttendeeIdentity(),
}));

vi.mock("@/lib/demoDayApi", () => ({
  useAppreciation: () => mockUseAppreciation(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

// Import component after mocks are set up
import { DemoDayBrowse } from "@/components/demo-day/DemoDayBrowse";

describe("DemoDayBrowse", () => {
  const mockEventId = "event123" as Id<"events">;
  const mockEvent = {
    name: "Demo Day Fall 2024",
    description: "Annual demo day event",
    startDate: Date.now(),
    endDate: Date.now() + 86400000,
    status: "active",
    teams: [
      {
        _id: "team1" as Id<"teams">,
        name: "Team Alpha",
        description: "An awesome project about AI",
        courseCode: "DS519",
        hidden: false,
      },
      {
        _id: "team2" as Id<"teams">,
        name: "Team Beta",
        description: "Web development project",
        courseCode: "DS549",
        hidden: false,
      },
      {
        _id: "team3" as Id<"teams">,
        name: "Hidden Team",
        description: "This should not appear",
        courseCode: "DS519",
        hidden: true,
      },
    ],
  };

  const mockOnBack = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();

    // Default mocks
    mockUseAttendeeIdentity.mockReturnValue({
      attendeeId: "attendee123",
      fingerprintKey: "fp123",
      isLoading: false,
      error: null,
    });

    mockUseAppreciation.mockReturnValue({
      appreciate: vi.fn().mockResolvedValue({
        success: true,
        remainingForTeam: 7,
        remainingTotal: 12,
      }),
      isLoading: false,
      error: null,
      clearError: vi.fn(),
    });

    mockUseQuery.mockReturnValue({
      teams: [
        { teamId: "team1" as Id<"teams">, totalCount: 5, attendeeCount: 1 },
        { teamId: "team2" as Id<"teams">, totalCount: 3, attendeeCount: 0 },
      ],
      attendeeTotalCount: 1,
      attendeeRemainingBudget: 14,
      maxPerAttendee: 15,
      maxPerTeam: 10,
    });
  });

  it("should render event name and description", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    expect(screen.getAllByText("Demo Day Fall 2024")).toHaveLength(1);
    expect(screen.getByText("Annual demo day event")).toBeInTheDocument();
  });

  it("should render mobile back button", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("button", { name: /all events/i }),
    ).toBeInTheDocument();
  });

  it("should render back button and call onBack when clicked", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    const backButton = screen.getByRole("button", { name: /all events/i });
    fireEvent.click(backButton);

    expect(mockOnBack).toHaveBeenCalled();
  });

  it("should render visible teams but not hidden teams", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Team Alpha")).toBeInTheDocument();
    expect(screen.getByText("Team Beta")).toBeInTheDocument();
    expect(screen.queryByText("Hidden Team")).not.toBeInTheDocument();
  });

  it("should render team descriptions", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("An awesome project about AI")).toBeInTheDocument();
    expect(screen.getByText("Web development project")).toBeInTheDocument();
  });

  it("should render course code badges", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    // Course codes appear in both filter chips and team cards
    const ds519Elements = screen.getAllByText("DS519");
    const ds549Elements = screen.getAllByText("DS549");
    expect(ds519Elements.length).toBeGreaterThan(0);
    expect(ds549Elements.length).toBeGreaterThan(0);
  });

  it("should render budget indicator", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    // Should show remaining budget
    expect(screen.getAllByText("14")[0]).toBeInTheDocument();
    expect(
      screen.getByText(/15 to share across the event/),
    ).toBeInTheDocument();
  });

  it("should render search input", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    const searchInput = screen.getByPlaceholderText(
      "Search projects by name or description...",
    );
    expect(searchInput).toBeInTheDocument();
  });

  it("should filter teams by search query", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    const searchInput = screen.getByPlaceholderText(
      "Search projects by name or description...",
    );
    fireEvent.change(searchInput, { target: { value: "Alpha" } });

    expect(screen.getByText("Team Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Team Beta")).not.toBeInTheDocument();
  });

  it("should filter teams by description search", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    const searchInput = screen.getByPlaceholderText(
      "Search projects by name or description...",
    );
    fireEvent.change(searchInput, { target: { value: "AI" } });

    expect(screen.getByText("Team Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Team Beta")).not.toBeInTheDocument();
  });

  it("should render course filter chips", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("All Courses")).toBeInTheDocument();
    // Course codes should appear as filter chips
    const filterChips = screen.getAllByRole("button");
    const chipTexts = filterChips.map((chip) => chip.textContent);
    expect(chipTexts).toContain("All Courses");
  });

  it("should show loading state when identity is loading", () => {
    mockUseAttendeeIdentity.mockReturnValue({
      attendeeId: null,
      fingerprintKey: null,
      isLoading: true,
      error: null,
    });

    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Initializing...")).toBeInTheDocument();
  });

  it("should render appreciation buttons", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    const appreciateButtons = screen.getAllByText("Heart +1");
    expect(appreciateButtons.length).toBeGreaterThan(0);
  });

  it("should show per-team appreciation count", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    // Should show "X/10" for each team by default
    expect(screen.getByText("1 / 10 sent")).toBeInTheDocument();
    expect(screen.getByText("0 / 10 sent")).toBeInTheDocument();
  });

  it("should show empty state when no teams match filter", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    const searchInput = screen.getByPlaceholderText(
      "Search projects by name or description...",
    );
    fireEvent.change(searchInput, { target: { value: "nonexistent" } });

    expect(screen.getByText("No projects match")).toBeInTheDocument();
    expect(
      screen.getByText("Try another search or course."),
    ).toBeInTheDocument();
  });

  it("should show project count", () => {
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={mockOnBack}
        />
      </MemoryRouter>,
    );

    // Should show "Showing X projects"
    expect(screen.getByText(/^2 projects$/)).toBeInTheDocument();
  });
});

describe("DemoDayBrowse - Team Card interactions", () => {
  const mockEventId = "event123" as Id<"events">;
  const mockEvent = {
    name: "Test Event",
    description: "Test",
    startDate: Date.now(),
    endDate: Date.now() + 86400000,
    status: "active",
    teams: [
      {
        _id: "team1" as Id<"teams">,
        name: "Test Team",
        description: "Test description",
        courseCode: "TEST",
        hidden: false,
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();

    mockUseAttendeeIdentity.mockReturnValue({
      attendeeId: "attendee123",
      fingerprintKey: "fp123",
      isLoading: false,
      error: null,
    });

    mockUseQuery.mockReturnValue({
      teams: [
        { teamId: "team1" as Id<"teams">, totalCount: 5, attendeeCount: 2 },
      ],
      attendeeTotalCount: 2,
      attendeeRemainingBudget: 13,
    });
  });

  it("should call appreciate when button is clicked", async () => {
    const mockAppreciateFunc = vi.fn().mockResolvedValue({
      success: true,
      remainingForTeam: 7,
      remainingTotal: 12,
    });
    mockUseAppreciation.mockReturnValue({
      appreciate: mockAppreciateFunc,
      isLoading: false,
      error: null,
      clearError: vi.fn(),
    });

    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={vi.fn()}
        />
      </MemoryRouter>,
    );

    const appreciateButton = screen.getByText("Heart +1");
    fireEvent.click(appreciateButton);

    await waitFor(() => {
      expect(mockAppreciateFunc).toHaveBeenCalled();
    });
  });

  it("should disable button when max appreciations reached for team", () => {
    mockUseQuery.mockReturnValue({
      teams: [
        { teamId: "team1" as Id<"teams">, totalCount: 10, attendeeCount: 10 },
      ],
      attendeeTotalCount: 10,
      attendeeRemainingBudget: 12,
      maxPerTeam: 10,
    });

    mockUseAppreciation.mockReturnValue({
      appreciate: vi.fn(),
      isLoading: false,
      error: null,
      clearError: vi.fn(),
    });

    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={vi.fn()}
        />
      </MemoryRouter>,
    );

    const maxGivenButton = screen.getByText("Limit reached");
    expect(maxGivenButton).toBeInTheDocument();
    expect(maxGivenButton.closest("button")).toBeDisabled();
  });

  it("should disable button when no budget remaining", () => {
    mockUseQuery.mockReturnValue({
      teams: [
        { teamId: "team1" as Id<"teams">, totalCount: 10, attendeeCount: 1 },
      ],
      attendeeTotalCount: 15,
      attendeeRemainingBudget: 0,
    });

    mockUseAppreciation.mockReturnValue({
      appreciate: vi.fn(),
      isLoading: false,
      error: null,
      clearError: vi.fn(),
    });

    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={vi.fn()}
        />
      </MemoryRouter>,
    );

    const noBudgetButton = screen.getByText("None left");
    expect(noBudgetButton).toBeInTheDocument();
    expect(noBudgetButton.closest("button")).toBeDisabled();
  });

  it("should show loading state on button during appreciation", () => {
    mockUseAppreciation.mockReturnValue({
      appreciate: vi.fn(),
      isLoading: true,
      error: null,
      clearError: vi.fn(),
    });

    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={vi.fn()}
        />
      </MemoryRouter>,
    );

    // Should show spinner
    const button = screen.getByRole("button", { name: /Send a heart/ });
    expect(button).toBeDisabled();
  });
  it("updates both budget and project count from the accepted response", async () => {
    const appreciate = vi
      .fn()
      .mockResolvedValue({
        success: true,
        remainingTotal: 12,
        remainingForTeam: 7,
      });
    mockUseAppreciation.mockReturnValue({
      appreciate,
      isAuthenticated: true,
      isLoading: false,
      error: null,
      clearError: vi.fn(),
    });
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={vi.fn()}
        />
      </MemoryRouter>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Send a heart to Test Team" }),
    );
    await waitFor(() =>
      expect(screen.getByText("3 / 10 sent")).toBeInTheDocument(),
    );
    expect(screen.getByRole("status")).toHaveTextContent("12 left to share");
  });

  it("does not consume budget when the appreciation request is rejected", async () => {
    const appreciate = vi
      .fn()
      .mockResolvedValue({
        success: false,
        error: "Try again",
        remainingTotal: 13,
        remainingForTeam: 8,
      });
    mockUseAppreciation.mockReturnValue({
      appreciate,
      isAuthenticated: true,
      isLoading: false,
      error: null,
      clearError: vi.fn(),
    });
    render(
      <MemoryRouter>
        <DemoDayBrowse
          eventId={mockEventId}
          event={mockEvent}
          onBack={vi.fn()}
        />
      </MemoryRouter>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Send a heart to Test Team" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Try again"),
    );
    expect(screen.getByText("2 / 10 sent")).toBeInTheDocument();
    expect(screen.getAllByText("13").length).toBeGreaterThan(0);
  });
  describe("after the event", () => {
    const ended = {
      ...mockEvent,
      status: "past",
      teams: [
        { _id: "team1" as Id<"teams">, name: "Team Alpha", description: "AI", courseCode: "DS519", hidden: false },
        { _id: "team2" as Id<"teams">, name: "Team Beta", description: "Web", courseCode: "DS549", hidden: false },
      ],
    };

    it("says voting has closed and offers no vote buttons before results are published", () => {
      render(
        <MemoryRouter>
          <DemoDayBrowse eventId={mockEventId} event={ended} onBack={vi.fn()} />
        </MemoryRouter>,
      );

      expect(screen.getByRole("heading", { name: "Voting has closed" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Send a heart/ })).toBeNull();
      expect(screen.queryByText(/Sign in with Google to vote/)).toBeNull();
      expect(screen.queryByRole("heading", { name: "Results" })).toBeNull();
    });

    it("shows the winner and every project's hearts once results are published", () => {
      mockPublishedResults.mockReturnValue({
        totalHearts: 8,
        winners: [{ award: "Audience choice", teamId: "team2", teamName: "Team Beta" }],
        teams: [
          { teamId: "team2", hearts: 5, rank: 1, tied: false },
          { teamId: "team1", hearts: 3, rank: 2, tied: false },
        ],
      });
      render(
        <MemoryRouter>
          <DemoDayBrowse
            eventId={mockEventId}
            event={{ ...ended, resultsReleased: true }}
            onBack={vi.fn()}
          />
        </MemoryRouter>,
      );

      expect(screen.getByRole("heading", { name: "Results are in" })).toBeInTheDocument();
      const results = screen.getByRole("region", { name: "Results" });
      expect(results).toHaveTextContent("8 hearts across 2 projects");
      expect(results).toHaveTextContent("Audience choice");
      const rows = results.querySelectorAll(".dd-ranking li");
      expect(rows).toHaveLength(2);
      expect(rows[0]).toHaveTextContent("1Team Beta");
      expect(rows[0]).toHaveTextContent("5 hearts");
      expect(rows[1]).toHaveTextContent("2Team Alpha");
      mockPublishedResults.mockReset();
    });

    it("marks projects that share a rank", () => {
      mockPublishedResults.mockReturnValue({
        totalHearts: 6,
        winners: [],
        teams: [
          { teamId: "team1", hearts: 3, rank: 1, tied: true },
          { teamId: "team2", hearts: 3, rank: 1, tied: true },
        ],
      });
      render(
        <MemoryRouter>
          <DemoDayBrowse
            eventId={mockEventId}
            event={{ ...ended, resultsReleased: true }}
            onBack={vi.fn()}
          />
        </MemoryRouter>,
      );

      expect(screen.getAllByText("Tied")).toHaveLength(2);
      mockPublishedResults.mockReset();
    });
  });
});
