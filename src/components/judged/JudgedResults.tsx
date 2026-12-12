import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { overallWinner, winnerAwardLabel } from "../../lib/publishedWinners";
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

const teamPath = (eventId: string, teamId: string) =>
  `/event/${eventId}/team/${teamId}`;

/**
 * Public results page for a judged event: Demo Day's published-results page,
 * with the overall award as the one card and every other award as a row.
 * No overall placement, since a track winner can sit far down that order.
 */
export function JudgedResults({ eventId, event, onBack }: JudgedResultsProps) {
  const results = useQuery(api.events.getJudgedResults, { eventId });
  const [searchQuery, setSearchQuery] = useState("");
  const [track, setTrack] = useState<string | null>(null);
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
  const winners = (results?.winners ?? []).filter((winner) =>
    teamsById.has(String(winner.teamId)),
  );
  // Only the overall award gets the card, whatever order prizes were set in.
  const headline = overallWinner(winners);
  const otherAwards = winners.filter((winner) => winner !== headline);
  const awardsByTeam = new Map<string, string[]>();
  for (const winner of winners) {
    const key = String(winner.teamId);
    awardsByTeam.set(key, [
      ...(awardsByTeam.get(key) ?? []),
      winnerAwardLabel(winner),
    ]);
  }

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
            <p>See the winners below.</p>
          </section>
        </header>

        {winners.length > 0 && (
          <section
            className="dd-published"
            aria-labelledby="jr-published-title"
          >
            <div className="dd-results-heading">
              <h2 id="jr-published-title">Winners</h2>
              <span>
                {winners.length} award{winners.length === 1 ? "" : "s"}
              </span>
            </div>
            {headline && (
              <ul className="dd-winners">
                <li>
                  <span className="dd-winner-award">
                    {winnerAwardLabel(headline)}
                  </span>
                  <span className="dd-winner-name">
                    <TeamTitle
                      name={headline.teamName}
                      wrap={(project) => (
                        <Link to={teamPath(eventId, headline.teamId)}>
                          {project}
                        </Link>
                      )}
                    />
                  </span>
                </li>
              </ul>
            )}
            {otherAwards.length > 0 && (
              <>
                {headline && <h3 className="dd-ranking-title">More awards</h3>}
                <ol className="dd-ranking dd-awards">
                  {otherAwards.map((winner) => {
                    const team = teamsById.get(String(winner.teamId))!;
                    return (
                      <li
                        key={`${winner.award}-${winner.placement ?? 0}-${winner.teamId}`}
                      >
                        <span className="dd-award-label">
                          {winnerAwardLabel(winner)}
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
                            <span className="dd-ranking-course">
                              {team.track}
                            </span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ol>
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
              <div
                className="dd-chips"
                role="group"
                aria-label="Filter by track"
              >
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
                    {awardsByTeam.has(String(team._id)) && (
                      <p className="dd-card-closed">
                        <span>
                          <AwardIcon />
                          {awardsByTeam.get(String(team._id))!.join(" · ")}
                        </span>
                      </p>
                    )}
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
      <circle
        cx="12"
        cy="9"
        r="5.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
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
