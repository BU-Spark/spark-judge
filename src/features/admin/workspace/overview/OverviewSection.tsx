import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { ReadinessCheck, ReadinessFixTarget } from "../../../../../shared/hackathonReadiness";
import { CodeAndTellStageControl } from "../../codeAndTell/CodeAndTellStageControl";
import { EventLifecycle } from "../../judging/EventLifecycle";
import { ReadinessChecklist } from "../../judging/ReadinessChecklist";
import { HackathonOverviewTab } from "../../tabs/HackathonOverviewTab";
import { Button, ButtonLink, Notice, Section, Stats } from "../../ui";
import type { ResultsView, WorkspaceEvent, WorkspaceSection } from "../types";
import type { EventActions } from "../useEventActions";
import "./overview.css";

type Go = (section: WorkspaceSection, options?: { view?: ResultsView; choosing?: boolean; focus?: string }) => void;

function goToFix(go: Go, target: ReadinessFixTarget | "scores" | "results" | "setup") {
  switch (target) {
    case "details":
      return go("settings");
    case "prizes":
      return go("settings", { focus: "settings-prizes" });
    case "teams":
      return go("projects");
    case "setup":
      return go("projects", { focus: "setup" });
    case "scores":
      return go("results", { view: "rankings" });
    case "results":
      return go("results", { view: "winners" });
    case "overview":
      return go("overview");
  }
}

/** What needs doing now: readiness before the event, live numbers during, results after. */
export function OverviewSection({ event, actions, go }: { event: WorkspaceEvent; actions: EventActions; go: Go }) {
  if (event.mode === "hackathon") return <HackathonOverview event={event} actions={actions} go={go} />;
  if (event.mode === "demo_day") return <DemoDayOverview event={event} actions={actions} go={go} />;
  return <CodeAndTellOverview event={event} go={go} />;
}

function HackathonOverview({ event, actions, go }: { event: WorkspaceEvent; actions: EventActions; go: Go }) {
  const eventId = event._id;
  const prizes = useQuery(api.prizes.listEventPrizes, { eventId });
  const detailedScores = useQuery(api.scores.getDetailedEventScores, { eventId });
  return (
    <HackathonOverviewTab
      event={event}
      status={event.status}
      prizes={prizes}
      detailedScores={detailedScores}
      locking={actions.locking}
      onNavigate={(target) => goToFix(go, target)}
      onLockScoring={actions.lockScoring}
      onRequestUnlock={actions.requestUnlock}
    />
  );
}

const DEMO_DAY_STEPS = [
  { id: "setup", label: "Set up" },
  { id: "live", label: "Live" },
  { id: "winners", label: "Choose winners" },
  { id: "published", label: "Published" },
];

function DemoDayOverview({ event, actions, go }: { event: WorkspaceEvent; actions: EventActions; go: Go }) {
  const eventId = event._id;
  const summary = useQuery(api.appreciations.getEventAppreciationSummary, { eventId });
  const integrity = useQuery(api.demoDayIntegrity.getEventIntegritySummary, { eventId });
  const teams = event.teams.filter((team) => !team.hidden);
  const missingBoard = teams.filter((team) => !team.demoDayBoardNumber);
  const missingCourse = teams.filter((team) => !team.courseCode);
  const phase = event.resultsReleased
    ? "published"
    : event.status === "upcoming"
      ? "setup"
      : event.status === "active"
        ? "live"
        : "winners";

  const checks: ReadinessCheck[] = [
    teams.length === 0
      ? {
          id: "projects",
          status: "fail",
          title: "No projects yet",
          detail: "Import projects from Airtable or a CSV.",
          fix: { label: "Import projects", target: "teams" },
        }
      : { id: "projects", status: "pass", title: `${teams.length} projects imported` },
    missingBoard.length > 0
      ? {
          id: "boards",
          status: "warn",
          title: `${missingBoard.length} project${missingBoard.length === 1 ? " has" : "s have"} no board`,
          items: missingBoard.map((team) => team.name),
          fix: { label: "Assign boards", target: "teams" },
        }
      : { id: "boards", status: "pass", title: "Every project has a board" },
    missingCourse.length > 0
      ? {
          id: "courses",
          status: "warn",
          title: `${missingCourse.length} project${missingCourse.length === 1 ? " has" : "s have"} no course`,
          detail: "Attendees filter by course, so these are harder to find.",
          items: missingCourse.map((team) => team.name),
          fix: { label: "Match courses", target: "teams" },
        }
      : { id: "courses", status: "pass", title: "Every project has a course" },
    {
      id: "hearts",
      status: "pass",
      title: `${event.appreciationBudgetPerAttendee ?? 100} hearts per attendee, up to ${event.appreciationMaxPerTeam ?? 10} per project`,
      fix: { label: "Change", target: "details" },
    },
    event.captchaEnabled || event.venueLocationEnabled
      ? {
          id: "integrity",
          status: "pass",
          title: [event.captchaEnabled && "Human check on", event.venueLocationEnabled && "venue check on"]
            .filter(Boolean)
            .join(" · "),
        }
      : {
          id: "integrity",
          status: "warn",
          title: "No human or venue check",
          detail: "Anyone with the link can give hearts from anywhere.",
          fix: { label: "Turn on checks", target: "details" },
        },
  ];

  const nextAction =
    phase === "setup" ? (
      teams.length === 0 ? (
        <Button variant="primary" onClick={() => go("projects", { focus: "setup" })}>
          Import projects
        </Button>
      ) : (
        <Button
          variant="primary"
          icon="qr"
          busy={actions.generatingQr}
          busyLabel="Preparing…"
          onClick={() => void actions.downloadQrCodes()}
        >
          Download QR codes
        </Button>
      )
    ) : phase === "live" ? (
      <Button busy={actions.finishing} busyLabel="Finishing…" onClick={() => void actions.finishEvent().catch(() => {})}>
        Finish event
      </Button>
    ) : phase === "winners" ? (
      <Button variant="primary" onClick={() => go("results", { view: "winners" })}>
        Choose winners
      </Button>
    ) : (
      <ButtonLink to={`/event/${eventId}`} icon="external">
        View public results
      </ButtonLink>
    );

  return (
    <div className="admin-overview-page">
      <EventLifecycle steps={DEMO_DAY_STEPS} currentId={phase} nextAction={nextAction} />

      {phase !== "setup" && (
        <Stats
          items={[
            { label: "Hearts", value: summary ? summary.totalAppreciations.toLocaleString() : "…" },
            {
              label: "Clean hearts",
              value: summary ? (summary.cleanAppreciations ?? summary.totalAppreciations).toLocaleString() : "…",
            },
            { label: "Attendees", value: summary ? summary.uniqueAttendees.toLocaleString() : "…" },
            { label: "Projects", value: teams.length },
          ]}
        />
      )}

      {integrity && integrity.openFindings > 0 && !event.resultsReleased && (
        <Notice
          tone="warning"
          title={`${integrity.openFindings} heart pattern${integrity.openFindings === 1 ? "" : "s"} to review`}
          actions={
            <Button size="sm" onClick={() => go("results", { view: "rankings" })}>
              Review patterns
            </Button>
          }
        >
          Review these before choosing winners so clean counts reflect real attendees.
        </Notice>
      )}

      <Section title="Readiness" description={phase === "setup" ? "Check these before doors open." : undefined}>
        <ReadinessChecklist
          checks={checks}
          // Demo Day imports, boards, and courses all live in the setup view.
          onFix={(target) => goToFix(go, target === "teams" ? "setup" : target)}
        />
      </Section>
    </div>
  );
}

function CodeAndTellOverview({ event, go }: { event: WorkspaceEvent; go: Go }) {
  const summary = useQuery(api.codeAndTell.getAdminSummary, { eventId: event._id });
  const projects = event.teams.filter((team) => !team.hidden);
  const closed = event.codeAndTellPhase === "closed" || event.resultsReleased;

  return (
    <div className="admin-overview-page">
      <Section title="Stage" description="Controls what participants can do right now.">
        <CodeAndTellStageControl event={event} />
      </Section>

      <Stats
        items={[
          { label: "Projects", value: projects.length },
          { label: "Ballots", value: summary ? summary.totalBallots : "…" },
          {
            label: "Voter limit",
            value: summary ? (summary.maxBallots ?? "None") : "…",
            hint:
              summary && summary.ballotsRemaining !== null ? `${summary.ballotsRemaining} left` : undefined,
          },
        ]}
      />

      {projects.length === 0 && (
        <Notice
          tone="warning"
          title="No projects yet"
          actions={
            <Button size="sm" onClick={() => go("projects")}>
              Add projects
            </Button>
          }
        >
          Add the lineup before voting opens.
        </Notice>
      )}

      {closed && !event.resultsReleased && (
        <Notice
          tone="info"
          title="Voting is closed"
          actions={
            <Button size="sm" variant="primary" onClick={() => go("results", { view: "winners" })}>
              Choose the winner
            </Button>
          }
        >
          Standings are ready. Confirm the winner and publish.
        </Notice>
      )}
    </div>
  );
}
