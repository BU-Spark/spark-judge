import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { ordinal, winnerAwardLabel } from "../../lib/publishedWinners";
import { projectPitch } from "../../lib/projectPitch";
import { TeamTitle } from "../ui/TeamTitle";
import { ProjectArt } from "../home/EventStage";
import {
  DirectionIcon,
  ParticipationFrame,
} from "../participation/ParticipationChrome";
import { DemoDayMastheadArt } from "../demo-day/DemoDayBrowse";
import { formatEventWhen } from "../../lib/eventWhen";
import "../demo-day/demo-day.css";

type JudgedTeam = {
  _id: Id<"teams">;
  name: string;
  description: string;
  members?: string[];
  track?: string;
  hidden?: boolean;
};

type JudgedResultsProps = {
  eventId: Id<"events">;
  event: {
    name: string;
    description: string;
    startDate: number;
    endDate: number;
    teams: JudgedTeam[];
  };
  onBack: () => void;
};

/** Ranked rows shown before "Show all", as on Demo Day. */
const RANKING_PREVIEW = 10;

const teamPath = (eventId: string, teamId: string) =>
  `/event/${eventId}/team/${teamId}`;

const place = (rank: number) => `${ordinal(rank)} place`;

/** Winners of a published judged event: award and placement, never scores. */
function JudgedWinners({ eventId }: { eventId: Id<"events"> }) {
  const results = useQuery(api.events.getJudgedResults, { eventId });
  if (!results || results.winners.length === 0) return null;
  const rankByTeam = new Map(
    results.teams.map((row) => [String(row.teamId), row.rank]),
  );
  return (
    <ul className="dd-winners">
      {results.winners.map((winner) => {
        const rank = rankByTeam.get(String(winner.teamId));
        return (
          <li key={`${winner.award}-${winner.placement ?? 0}-${winner.teamId}`}>
            <span className="dd-winner-award">{winnerAwardLabel(winner)}</span>
            <span className="dd-winner-name">
              <TeamTitle
                name={winner.teamName}
                wrap={(project) => (
                  <Link to={teamPath(eventId, winner.teamId)}>{project}</Link>
                )}
              />
            </span>
            {rank !== undefined && (
              <span className="dd-winner-hearts">
                <AwardIcon />
                {place(rank)}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Public results page for a judged event. Same page as Demo Day's published
 * results, with placements in place of heart counts.
 */
export function JudgedResults({ eventId, event, onBack }: JudgedResultsProps) {
  const results = useQuery(api.events.getJudgedResults, { eventId });
  const [searchQuery, setSearchQuery] = useState("");
  const [track, setTrack] = useState<string | null>(null);
  const [showAllRanks, setShowAllRanks] = useState(false);
  const visibleTeams = useMemo(
    () => event.teams.filter((team) => !team.hidden),
    [event.teams],
  );
  const tracks = useMemo(
    () =>
      [
        ...new Set(
          visibleTeams
            .map((team) => team.track?.trim())
            .filter((value): value is string => Boolean(value)),
        ),
      ].sort(),
    [visibleTeams],
  );
  const filteredTeams = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return visibleTeams.filter(
      (team) =>
        (!track || team.track?.trim() === track) &&
        (!query ||
          [team.name, team.description, ...(team.members ?? [])].some((text) =>
            text.toLowerCase().includes(query),
          )),
    );
  }, [visibleTeams, track, searchQuery]);

  const teamsById = new Map(
    visibleTeams.map((team) => [String(team._id), team]),
  );
  const ranking = (results?.teams ?? []).filter((row) =>
    teamsById.has(String(row.teamId)),
  );
  const rankByTeam = new Map(ranking.map((row) => [String(row.teamId), row.rank]));
  const shownRanking = showAllRanks
    ? ranking
    : ranking.slice(0, RANKING_PREVIEW);

  return (
    <ParticipationFrame mode="hackathon">
      <div className="dd-workspace">
        <div className="dd-topline">
          <button className="dd-back" onClick={onBack}>
            <DirectionIcon direction="left" /> All events
          </button>
        </div>

        <header className="dd-masthead">
          <DemoDayMastheadArt />
          <div className="dd-masthead-copy">
            <p className="dd-eyebrow">
              <span className="dd-status-dot" aria-hidden="true" />
              Results
            </p>
            <h1>{event.name}</h1>
            <p className="dd-masthead-description">
              {event.description ||
                "Meet the projects and see who the judges picked."}
            </p>
            <p className="dd-when">
              {formatEventWhen(event.startDate, event.endDate)}
            </p>
          </div>

          <section className="dd-allowance" aria-label="Results">
            <AwardIcon />
            <h2>Results are in</h2>
            <p>See how every project did below.</p>
          </section>
        </header>

        {results && (
          <section className="dd-published" aria-labelledby="jr-published-title">
            <div className="dd-results-heading">
              <h2 id="jr-published-title">Results</h2>
              <span>
                {visibleTeams.length} project
                {visibleTeams.length === 1 ? "" : "s"}
              </span>
            </div>
            <JudgedWinners eventId={eventId} />
            {ranking.length > 0 && (
              <>
                <h3 className="dd-ranking-title">All projects by placement</h3>
                <ol className="dd-ranking">
                  {shownRanking.map((row) => {
                    const team = teamsById.get(String(row.teamId))!;
                    return (
                      <li key={row.teamId}>
                        <span className="dd-ranking-rank">
                          {row.rank}
                          {row.tied && (
                            <span className="dd-ranking-tied">Tied</span>
                          )}
                        </span>
                        <span className="dd-ranking-name">
                          <TeamTitle
                            name={team.name}
                            wrap={(project) => (
                              <Link to={teamPath(eventId, team._id)}>
                                {project}
                              </Link>
                            )}
                          />
                          {team.track?.trim() && (
                            <span className="dd-ranking-course">{team.track}</span>
                          )}
                        </span>
                        <span className="dd-ranking-hearts">{place(row.rank)}</span>
                      </li>
                    );
                  })}
                </ol>
                {ranking.length > RANKING_PREVIEW && (
                  <button
                    className="dd-ranking-toggle"
                    aria-expanded={showAllRanks}
                    onClick={() => setShowAllRanks(!showAllRanks)}
                  >
                    {showAllRanks
                      ? "Show top 10"
                      : `Show all ${ranking.length} projects`}
                  </button>
                )}
              </>
            )}
          </section>
        )}

        <div className="dd-toolbar">
          <label className="dd-search">
            <span>Find a project</span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search projects by name or description..."
            />
          </label>
          {tracks.length > 0 && (
            <div className="dd-filters">
              <div className="dd-chips" role="group" aria-label="Filter by track">
                <button aria-pressed={!track} onClick={() => setTrack(null)}>
                  All Tracks
                </button>
                {tracks.map((name) => (
                  <button
                    key={name}
                    aria-pressed={track === name}
                    onClick={() => setTrack(track === name ? null : name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="dd-results-heading">
          <h2>Projects</h2>
          <span>
            {filteredTeams.length} project
            {filteredTeams.length === 1 ? "" : "s"}
            {track ? ` in ${track}` : ""}
          </span>
        </div>
        {/* Demo Day's live-notice line, kept so the grid sits the same distance below. */}
        <p className="dd-live-notice" aria-hidden="true" />

        {filteredTeams.length === 0 ? (
          <div className="dd-empty">
            <h3>No projects match</h3>
            <p>Try another search or track.</p>
          </div>
        ) : (
          <ul className="dd-grid">
            {filteredTeams.map((team) => {
              const pitch = projectPitch(team.description);
              const projectPath = teamPath(eventId, team._id);
              return (
                <li className="dd-card" key={team._id}>
                  <div className="dd-card-art">
                    <ProjectArt index={visibleTeams.indexOf(team)} />
                    {team.track?.trim() && <span>{team.track}</span>}
                  </div>
                  <div className="dd-card-body">
                    <h3>
                      <TeamTitle
                        name={team.name}
                        wrap={(project) => (
                          <Link to={projectPath}>{project}</Link>
                        )}
                      />
                    </h3>
                    {pitch && <p className="dd-card-pitch">{pitch}</p>}
                    {team.members?.length ? (
                      <p className="dd-card-team">{team.members.join(" · ")}</p>
                    ) : null}
                    <Link
                      className="dd-card-more"
                      to={projectPath}
                      aria-label={`Open ${team.name}`}
                    >
                      Full project <DirectionIcon />
                    </Link>
                    <div className="dd-card-spacer" />
                    <p className="dd-card-closed">
                      <span>
                        <AwardIcon />
                        {rankByTeam.has(String(team._id))
                          ? place(rankByTeam.get(String(team._id))!)
                          : "Not ranked"}
                      </span>
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </ParticipationFrame>
  );
}

/** Stands where Demo Day shows its heart: a ribbon, since judges picked these. */
function AwardIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="m8.6 13.4-1.6 7.1 5-2.6 5 2.6-1.6-7.1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}
