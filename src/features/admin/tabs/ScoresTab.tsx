import { ScoringDashboard, type ScorePrizeFilter } from "../components/ScoringDashboard";
import { getEventMode } from "../../../lib/eventModes";
import { CODE_AND_TELL_RANK_HEADERS } from "../../../lib/codeAndTellConstants";
import { CODE_AND_TELL_MAX_RANKS } from "../../../lib/codeAndTellConstants";
import { Badge, Button, EmptyState, Section, Stats, type BadgeTone } from "../ui";
import "./ScoresTab.css";

type CodeAndTellSummary = {
  totalBallots: number;
  rankedVoteRowCount?: number;
  maxBallots?: number | null;
  ballotsRemaining?: number | null;
  defaultWinnerId: string | null;
  selectedWinnerId: string | null;
  standings: Array<{
    teamId: string;
    name: string;
    description: string;
    projectUrl?: string;
    points: number;
    ballotsCount: number;
    rankCounts: number[];
  }>;
} | null;

type IntegritySummary =
  | {
      openFindings: number;
      flaggedAppreciations: number;
      rejectedAppreciations: number;
      findings: Array<{
        _id: any;
        type: string;
        severity: string;
        status: string;
        riskScore: number;
        reasons: string[];
        affectedCount: number;
        affectedTeamIds: string[];
        affectedAttendeeIds: string[];
        affectedTeams?: Array<{
          teamId: string;
          teamName: string;
          appreciationIds: any[];
          affectedVotes: number;
          projectedCleanScoreImpact: number;
        }>;
        summary: string;
        firstSeenAt: number;
        lastSeenAt: number;
        reviewNote?: string;
      }>;
    }
  | null
  | undefined;

export function ScoresTab({
  eventMode,
  eventStatus,
  resultsReleased,
  scoringLocked,
  appreciationSummary,
  integritySummary,
  isScanningIntegrity,
  onRunIntegrityScan,
  onMarkIntegrityFindingReviewed,
  onRejectIntegrityFinding,
  onRestoreIntegrityFinding,
  onReviewIntegrityAppreciations,
  onExportAppreciationsCsv,
  detailedScores,
  prizeFilters,
  codeAndTellSummary,
}: {
  eventMode?: "hackathon" | "demo_day" | "code_and_tell";
  eventStatus: "upcoming" | "active" | "past";
  resultsReleased: boolean;
  scoringLocked: boolean;
  appreciationSummary: any;
  integritySummary: IntegritySummary;
  isScanningIntegrity: boolean;
  onRunIntegrityScan: () => void;
  onMarkIntegrityFindingReviewed: (findingId: any) => void;
  onRejectIntegrityFinding: (findingId: any) => void;
  onRestoreIntegrityFinding: (findingId: any) => void;
  onReviewIntegrityAppreciations: (
    appreciationIds: any[],
    reviewStatus: "accepted" | "flagged" | "rejected",
  ) => void;
  onExportAppreciationsCsv: () => void;
  detailedScores: any;
  prizeFilters?: ScorePrizeFilter[];
  codeAndTellSummary: CodeAndTellSummary;
}) {
  const mode = getEventMode(eventMode);
  const isHackathon = mode === "hackathon";
  const isDemoDay = mode === "demo_day";
  const isCodeAndTell = mode === "code_and_tell";

  const status: { label: string; tone: BadgeTone; detail: string } = resultsReleased
    ? { label: "Results published", tone: "success", detail: "Winners are public." }
    : eventStatus === "upcoming"
      ? { label: "Event upcoming", tone: "neutral", detail: "Rankings fill in once the event starts." }
      : isHackathon && scoringLocked
        ? { label: "Scoring locked", tone: "info", detail: "Judges can't submit or change scores." }
        : eventStatus === "past"
          ? { label: "Event finished", tone: "neutral", detail: "Choose winners and publish them in Winners." }
          : isCodeAndTell
            ? { label: "Balloting open", tone: "accent", detail: "Standings change as ballots come in." }
            : isDemoDay
              ? { label: "Hearts open", tone: "accent", detail: "Rankings change as attendees send hearts." }
              : { label: "Judging open", tone: "accent", detail: "Judges can still submit and change scores." };

  return (
    <div className="admin-stack">
      <p className="admin-row">
        <Badge tone={status.tone}>{status.label}</Badge>
        <span className="admin-subtle">{status.detail}</span>
      </p>

      {isDemoDay ? (
        appreciationSummary ? (
          <>
            <Section
              title="Project rankings"
              description={`Ranked by clean hearts. Each attendee has ${
                appreciationSummary.appreciationBudgetPerAttendee ?? 100
              } hearts and can give a project up to ${
                appreciationSummary.appreciationMaxPerTeam ?? 10
              }.`}
              actions={
                <Button icon="download" onClick={onExportAppreciationsCsv}>
                  Export CSV
                </Button>
              }
            >
              <div className="admin-stack">
                <Stats
                  items={[
                    { label: "Hearts sent", value: appreciationSummary.totalAppreciations },
                    {
                      label: "Clean hearts",
                      value:
                        appreciationSummary.cleanAppreciations ??
                        appreciationSummary.totalAppreciations,
                    },
                    { label: "Attendees", value: appreciationSummary.uniqueAttendees },
                    { label: "Projects", value: appreciationSummary.teams.length },
                  ]}
                />
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th scope="col">Rank</th>
                        <th scope="col">Project</th>
                        <th scope="col">Course</th>
                        <th scope="col" className="admin-num">Clean hearts</th>
                        <th scope="col" className="admin-num">All hearts</th>
                        <th scope="col">Review</th>
                      </tr>
                    </thead>
                    <tbody>
                      {appreciationSummary.teams.map((team: any, _index: number, all: any[]) => {
                        // Equal clean counts share a rank, so a tie for a
                        // winning place is visible before winners are chosen.
                        const rank = all.findIndex((other) => other.cleanScore === team.cleanScore) + 1;
                        const tied = all.some(
                          (other) => other.teamId !== team.teamId && other.cleanScore === team.cleanScore,
                        );
                        return (
                        <tr key={team.teamId}>
                          <td className="admin-scores-rank">
                            #{rank}
                            {tied && <span className="admin-subtle"> tied</span>}
                          </td>
                          <td className="admin-scores-name">{team.teamName}</td>
                          <td className="admin-subtle">{team.courseCode || "—"}</td>
                          <td className="admin-num">{team.cleanScore}</td>
                          <td className="admin-num admin-subtle">{team.rawScore}</td>
                          <td>
                            {team.flagged ? (
                              <Badge tone="warning">Flagged</Badge>
                            ) : (
                              <span className="admin-subtle">—</span>
                            )}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </Section>

            <DemoDayIntegrityPanel
              integritySummary={integritySummary}
              isScanning={isScanningIntegrity}
              onRunScan={onRunIntegrityScan}
              onMarkReviewed={onMarkIntegrityFindingReviewed}
              onReject={onRejectIntegrityFinding}
              onRestore={onRestoreIntegrityFinding}
              onReviewAppreciations={onReviewIntegrityAppreciations}
            />
          </>
        ) : (
          <Section title="Project rankings">
            <EmptyState title="No hearts yet">
              Attendees haven't sent any hearts. Share the event link to get started.
            </EmptyState>
          </Section>
        )
      ) : isCodeAndTell ? (
        <Section
          title="Standings"
          description={`Voters rank up to ${CODE_AND_TELL_MAX_RANKS} projects. A 1st-place vote is worth ${CODE_AND_TELL_MAX_RANKS} points, down to 1 point for ${CODE_AND_TELL_RANK_HEADERS[CODE_AND_TELL_MAX_RANKS - 1]}. Ties go to the most 1st-place votes, then 2nd-place, and so on.`}
        >
          {codeAndTellSummary && codeAndTellSummary.standings.length > 0 ? (
            <CodeAndTellStandings summary={codeAndTellSummary} />
          ) : (
            <EmptyState title="No ballots yet">
              No one has submitted a ranked ballot for this event.
            </EmptyState>
          )}
        </Section>
      ) : detailedScores ? (
        <ScoringDashboard
          scores={detailedScores}
          prizeFilters={prizeFilters}
        />
      ) : (
        <Section title="Team rankings">
          <EmptyState title="No scores yet">
            Judges haven't submitted any scores for this event.
          </EmptyState>
        </Section>
      )}
    </div>
  );
}

function CodeAndTellStandings({
  summary,
}: {
  summary: NonNullable<CodeAndTellSummary>;
}) {
  const nameOf = (teamId: string | null) =>
    summary.standings.find((row) => row.teamId === teamId)?.name || "Unknown";
  const winner = summary.selectedWinnerId
    ? { tone: "success" as const, label: "Winner selected", name: nameOf(summary.selectedWinnerId) }
    : summary.totalBallots > 0 && summary.defaultWinnerId
      ? { tone: "info" as const, label: "Leading", name: nameOf(summary.defaultWinnerId) }
      : null;

  return (
    <div className="admin-stack">
      <Stats
        items={[
          { label: "Valid ballots", value: summary.totalBallots },
          { label: "Projects", value: summary.standings.length },
        ]}
      />
      <p className="admin-row">
        {winner ? (
          <>
            <Badge tone={winner.tone}>{winner.label}</Badge>
            <span className="admin-scores-name">{winner.name}</span>
          </>
        ) : (
          <Badge>Winner pending</Badge>
        )}
      </p>
      {typeof summary.rankedVoteRowCount === "number" && (
        <p className="admin-subtle">
          {summary.rankedVoteRowCount} ballot
          {summary.rankedVoteRowCount === 1 ? "" : "s"} stored
          {summary.maxBallots != null
            ? ` of ${summary.maxBallots} allowed${
                summary.ballotsRemaining != null
                  ? ` (${summary.ballotsRemaining} left for new voters)`
                  : ""
              }`
            : ""}
          . A stored ballot with no counted ranks isn't a valid ballot.
        </p>
      )}
      <div className="admin-table-wrap">
        <table className="admin-table admin-scores-wide">
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Project</th>
              <th scope="col" className="admin-num">Points</th>
              <th scope="col" className="admin-num">Ballots</th>
              {CODE_AND_TELL_RANK_HEADERS.map((label) => (
                <th key={label} scope="col" className="admin-num">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {summary.standings.map((row, index) => (
              <tr key={row.teamId}>
                <td className="admin-scores-rank">#{index + 1}</td>
                <td className="admin-scores-name">{row.name}</td>
                <td className="admin-num">{row.points}</td>
                <td className="admin-num admin-subtle">{row.ballotsCount}</td>
                {CODE_AND_TELL_RANK_HEADERS.map((_, rankIndex) => (
                  <td key={rankIndex} className="admin-num admin-subtle">
                    {row.rankCounts[rankIndex] ?? 0}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function DemoDayIntegrityPanel({
  integritySummary,
  isScanning,
  onRunScan,
  onMarkReviewed,
  onReject,
  onRestore,
  onReviewAppreciations,
}: {
  integritySummary: IntegritySummary;
  isScanning: boolean;
  onRunScan: () => void;
  onMarkReviewed: (findingId: any) => void;
  onReject: (findingId: any) => void;
  onRestore: (findingId: any) => void;
  onReviewAppreciations: (
    appreciationIds: any[],
    reviewStatus: "accepted" | "flagged" | "rejected",
  ) => void;
}) {
  const findings = integritySummary?.findings ?? [];
  const openFindings = integritySummary?.openFindings ?? 0;
  const flagged = integritySummary?.flaggedAppreciations ?? 0;
  const rejected = integritySummary?.rejectedAppreciations ?? 0;

  return (
    <Section
      title="Integrity review"
      description="Scanner findings are suggestions. Flagged hearts keep counting until you reject them."
      actions={
        <Button icon="refresh" onClick={onRunScan} busy={isScanning} busyLabel="Scanning…">
          Run scan
        </Button>
      }
    >
      <div className="admin-stack">
        <Stats
          items={[
            { label: "Open findings", value: openFindings },
            { label: "Flagged hearts", value: flagged },
            { label: "Rejected hearts", value: rejected },
          ]}
        />

        {integritySummary === undefined ? (
          <p className="admin-subtle">Loading findings…</p>
        ) : findings.length === 0 ? (
          <p className="admin-subtle">No findings yet.</p>
        ) : (
          <ul className="admin-integrity-list">
            {findings.slice(0, 8).map((finding) => {
              const affectedTeams = finding.affectedTeams ?? [];
              return (
                <li key={String(finding._id)}>
                  <div className="admin-integrity-head">
                    <div className="min-w-0">
                      <p className="admin-row">
                        <Badge
                          tone={
                            finding.status === "open"
                              ? "warning"
                              : finding.status === "rejected"
                                ? "danger"
                                : "neutral"
                          }
                        >
                          {finding.status.charAt(0).toUpperCase() + finding.status.slice(1)}
                        </Badge>
                        <span className="admin-subtle">
                          {finding.type.replace(/_/g, " ")} · risk {finding.riskScore}
                        </span>
                      </p>
                      <p className="admin-integrity-summary">{finding.summary}</p>
                      <p className="admin-subtle">
                        {plural(finding.affectedCount, "heart")} ·{" "}
                        {plural(finding.affectedTeamIds.length, "project")} ·{" "}
                        {plural(finding.affectedAttendeeIds.length, "attendee ID")}
                      </p>
                    </div>
                    <div className="admin-row">
                      {finding.status === "open" && (
                        <Button size="sm" onClick={() => onMarkReviewed(finding._id)}>
                          Mark reviewed
                        </Button>
                      )}
                      {finding.status !== "rejected" ? (
                        <Button size="sm" variant="danger" onClick={() => onReject(finding._id)}>
                          Reject hearts
                        </Button>
                      ) : (
                        <Button size="sm" onClick={() => onRestore(finding._id)}>
                          Restore hearts
                        </Button>
                      )}
                    </div>
                  </div>
                  {finding.reasons.length > 0 && (
                    <p className="admin-row">
                      {finding.reasons.slice(0, 5).map((reason) => (
                        <Badge key={reason}>{reason}</Badge>
                      ))}
                    </p>
                  )}
                  {affectedTeams.length > 0 && (
                    <ul className="admin-integrity-teams" aria-label="Affected projects">
                      {affectedTeams.slice(0, 5).map((team) => (
                        <li key={team.teamId}>
                          <div className="min-w-0">
                            <p className="admin-scores-name">{team.teamName}</p>
                            <p className="admin-subtle">
                              {plural(team.affectedVotes, "affected heart")} ·{" "}
                              {team.projectedCleanScoreImpact > 0
                                ? `rejecting removes ${team.projectedCleanScoreImpact} from the clean count`
                                : "not in the clean count"}
                            </p>
                          </div>
                          {team.projectedCleanScoreImpact > 0 && (
                            <Button
                              size="sm"
                              variant="danger"
                              aria-label={`Reject affected hearts for ${team.teamName}`}
                              onClick={() => onReviewAppreciations(team.appreciationIds, "rejected")}
                            >
                              Reject
                            </Button>
                          )}
                          {team.projectedCleanScoreImpact === 0 && (
                            <Button
                              size="sm"
                              aria-label={`Restore affected hearts for ${team.teamName}`}
                              onClick={() => onReviewAppreciations(team.appreciationIds, "flagged")}
                            >
                              Restore
                            </Button>
                          )}
                        </li>
                      ))}
                      {affectedTeams.length > 5 && (
                        <li className="admin-subtle">and {affectedTeams.length - 5} more</li>
                      )}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Section>
  );
}
