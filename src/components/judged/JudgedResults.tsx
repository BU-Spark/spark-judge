import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { winnerAwardLabel } from "../../lib/publishedWinners";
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
import "./judged-results.css";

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

/** Winners of a published judged event: award and placement, never scores. */
export function JudgedWinners({ eventId }: { eventId: Id<"events"> }) {
  const results = useQuery(api.events.getJudgedResults, { eventId });
  if (!results || results.winners.length === 0) return null;
  return (
    <ul className="dd-winners">
      {results.winners.map((winner) => (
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
        </li>
      ))}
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
            <p>See who the judges picked below.</p>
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
