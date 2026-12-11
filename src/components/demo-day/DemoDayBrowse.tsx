import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { useState, useMemo, useEffect } from "react";
import { Link } from "react-router-dom";
import { useAttendeeIdentity } from "../../lib/demoDayIdentity";
import { useAppreciation } from "../../lib/demoDayApi";
import { projectPitch } from "../../lib/projectPitch";
import { toast } from "sonner";
import { LoadingState } from "../ui/LoadingState";
import { ProjectArt } from "../home/EventStage";
import { TeamTitle } from "../ui/TeamTitle";
import {
  ParticipationFrame,
  HeartIcon,
  DirectionIcon,
} from "../participation/ParticipationChrome";
import { requestSignIn } from "../../lib/signIn";
import "./demo-day.css";

type DemoTeam = {
  _id: Id<"teams">;
  name: string;
  description: string;
  members?: string[];
  courseCode?: string;
  hidden?: boolean;
};
type DemoDayBrowseProps = {
  eventId: Id<"events">;
  event: {
    name: string;
    description: string;
    startDate: number;
    endDate: number;
    status: string;
    resultsReleased?: boolean;
    venueLocationEnabled?: boolean;
    teams: DemoTeam[];
  };
  onBack: () => void;
};
export type PublishedResults = FunctionReturnType<
  typeof api.appreciations.getPublishedResults
>;
export type AppreciationData = FunctionReturnType<
  typeof api.appreciations.getTeamAppreciations
>;
export type AppreciationController = ReturnType<typeof useAppreciation>;

const EASTERN = "America/New_York";

function formatEventWhen(startDate: number, endDate: number) {
  const day = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: EASTERN,
  }).format(startDate);
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: EASTERN,
  });
  return `${day} · ${time.format(startDate)} – ${time.format(endDate)} ET`;
}

function votingLabel(status: string, published: boolean) {
  if (status === "active") return "Voting open";
  if (status === "past") return published ? "Results" : "Voting closed";
  return "Voting opens at the event";
}

const hearts = (count: number) => `${count.toLocaleString("en-US")} heart${count === 1 ? "" : "s"}`;

/** Ranked rows shown before "Show all"; enough for the podium and runners-up. */
const RANKING_PREVIEW = 10;

export function DemoDayBrowse(props: DemoDayBrowseProps) {
  const { attendeeId, isLoading } = useAttendeeIdentity();
  const appreciationData = useQuery(api.appreciations.getTeamAppreciations, {
    eventId: props.eventId,
  });
  const appreciation = useAppreciation();
  // Totals are only public once the event is over and results are published.
  const results = useQuery(
    api.appreciations.getPublishedResults,
    props.event.status === "past" && props.event.resultsReleased
      ? { eventId: props.eventId }
      : "skip",
  );
  return (
    <ParticipationFrame mode="demo_day">
      {isLoading ? (
        <LoadingState label="Initializing..." />
      ) : (
        <DemoDayBrowseView
          key={props.eventId}
          {...props}
          attendeeId={attendeeId}
          appreciationData={appreciationData}
          appreciation={appreciation}
          results={results}
        />
      )}
    </ParticipationFrame>
  );
}

export function DemoDayBrowseView({
  eventId,
  event,
  onBack,
  attendeeId,
  appreciationData,
  appreciation,
  results = null,
  preview = false,
}: DemoDayBrowseProps & {
  attendeeId: string | null;
  appreciationData: AppreciationData | undefined;
  appreciation: AppreciationController;
  /** Published totals and winners; null or undefined until results are out. */
  results?: PublishedResults | null;
  preview?: boolean;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [course, setCourse] = useState<string | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);
  const [confirmedBudget, setConfirmedBudget] = useState<number | null>(null);
  const [confirmedCounts, setConfirmedCounts] = useState<
    Record<string, number>
  >({});
  const [pendingTeam, setPendingTeam] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [showAllRanks, setShowAllRanks] = useState(false);
  useEffect(() => {
    setConfirmedBudget(null);
    setConfirmedCounts({});
  }, [appreciationData]);
  const maxPerAttendee = appreciationData?.maxPerAttendee ?? 100;
  const maxPerTeam = appreciationData?.maxPerTeam ?? 10;
  const remainingBudget = Math.min(
    appreciationData?.attendeeRemainingBudget ?? maxPerAttendee,
    confirmedBudget ?? maxPerAttendee,
  );
  const signedOut = appreciation.isAuthenticated === false;
  const live = event.status === "active";
  const ended = event.status === "past";
  const visibleTeams = useMemo(
    () => event.teams.filter((team) => !team.hidden),
    [event.teams],
  );
  const courses = useMemo(
    () =>
      [
        ...new Set(
          visibleTeams
            .map((team) => team.courseCode)
            .filter((value): value is string => Boolean(value)),
        ),
      ].sort(),
    [visibleTeams],
  );
  const serverCounts = useMemo(
    () =>
      new Map(
        appreciationData?.teams.map((team) => [
          String(team.teamId),
          team.attendeeCount,
        ]) ?? [],
      ),
    [appreciationData],
  );
  const countFor = (teamId: string) =>
    Math.max(serverCounts.get(teamId) ?? 0, confirmedCounts[teamId] ?? 0);
  const tappedProjects = visibleTeams.filter((team) => countFor(team._id) > 0).length;
  const showOnlyMine = onlyMine && tappedProjects > 0;
  const filteredTeams = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return visibleTeams.filter(
      (team) =>
        (!course || team.courseCode === course) &&
        (!showOnlyMine ||
          Math.max(serverCounts.get(team._id) ?? 0, confirmedCounts[team._id] ?? 0) > 0) &&
        (!query ||
          [team.name, team.description, ...(team.members ?? [])].some((text) =>
            text.toLowerCase().includes(query),
          )),
    );
  }, [visibleTeams, course, searchQuery, showOnlyMine, serverCounts, confirmedCounts]);

  const appreciateTeam = async (team: DemoTeam) => {
    if (signedOut) {
      requestSignIn();
      return;
    }
    const count = countFor(team._id);
    if (
      !live ||
      !attendeeId ||
      pendingTeam ||
      appreciation.isLoading ||
      remainingBudget <= 0 ||
      count >= maxPerTeam
    )
      return;
    setPendingTeam(team._id);
    try {
      const result = await appreciation.appreciate(
        eventId,
        team._id,
        undefined,
        undefined,
        { requestLocation: event.venueLocationEnabled === true },
      );
      if (result.success) {
        setConfirmedBudget(result.remainingTotal);
        setConfirmedCounts((current) => ({
          ...current,
          [team._id]: maxPerTeam - result.remainingForTeam,
        }));
        setNotice(
          `Heart sent to ${team.name}. ${result.remainingTotal} left to share.`,
        );
      } else {
        const message =
          result.error || "Your heart could not be sent. Please try again.";
        setNotice(message);
        toast.error(message);
      }
    } finally {
      setPendingTeam(null);
    }
  };

  const used = maxPerAttendee - remainingBudget;
  const teamsById = new Map(visibleTeams.map((team) => [String(team._id), team]));
  const resultByTeam = new Map(
    results?.teams.map((row) => [String(row.teamId), row]) ?? [],
  );
  const ranking = (results?.teams ?? []).filter((row) => teamsById.has(String(row.teamId)));
  const shownRanking = showAllRanks ? ranking : ranking.slice(0, RANKING_PREVIEW);
  const projectLink = (teamId: string, name: string) => (
    <TeamTitle
      name={name}
      wrap={(project) =>
        preview ? project : <Link to={`/event/${eventId}/team/${teamId}`}>{project}</Link>
      }
    />
  );

  return (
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
            <span
              className={`dd-status-dot${live ? " dd-status-dot--live" : ""}`}
              aria-hidden="true"
            />
            {votingLabel(event.status, !!results)}
          </p>
          <h1>{event.name}</h1>
          <p className="dd-masthead-description">
            {event.description ||
              "Meet the projects and show the teams what you love."}
          </p>
          <p className="dd-when">{formatEventWhen(event.startDate, event.endDate)}</p>
        </div>

        <section className="dd-allowance" aria-label="Your hearts">
          {ended ? (
            <>
              <HeartIcon />
              <h2>{results ? "Results are in" : "Voting has closed"}</h2>
              <p>
                {!signedOut && used > 0
                  ? `You sent ${hearts(used)} to ${tappedProjects} project${tappedProjects === 1 ? "" : "s"}.`
                  : results
                    ? "See how every project did below."
                    : "You can still explore every project."}
              </p>
            </>
          ) : signedOut ? (
            <>
              <HeartIcon />
              <h2>Send hearts</h2>
              <p>
                Sign in with Google to vote. You get {maxPerAttendee} to share,
                up to {maxPerTeam} per project.
              </p>
              <button className="dd-allowance-signin" onClick={requestSignIn}>
                Sign in to vote <DirectionIcon />
              </button>
            </>
          ) : (
            <>
              <p className="dd-allowance-count">
                <strong>{remainingBudget}</strong>
                <span>hearts left</span>
              </p>
              <div className="dd-allowance-meter" aria-hidden="true">
                <span
                  style={{
                    width: `${maxPerAttendee > 0 ? (remainingBudget / maxPerAttendee) * 100 : 0}%`,
                  }}
                />
              </div>
              <p className="dd-allowance-rules">
                Up to {maxPerTeam} per project. {maxPerAttendee} to share across
                the event.
                {event.venueLocationEnabled === true &&
                  " Voting works at the venue, so your browser will ask for your location."}
              </p>
              {used > 0 && (
                <p className="dd-allowance-used">
                  {used} sent to {tappedProjects} project
                  {tappedProjects === 1 ? "" : "s"}
                </p>
              )}
            </>
          )}
        </section>
      </header>

      {!live && !results && (
        <p className="dd-closed-notice">
          {ended
            ? "Voting has closed. You can still explore every project."
            : "Voting opens when the event starts. Browse the projects now and come back during the showcase."}
        </p>
      )}

      {results && (
        <section className="dd-published" aria-labelledby="dd-published-title">
          <div className="dd-results-heading">
            <h2 id="dd-published-title">Results</h2>
            <span>
              {hearts(results.totalHearts)} across {ranking.length} project
              {ranking.length === 1 ? "" : "s"}
            </span>
          </div>
          {results.winners.length > 0 && (
            <ul className="dd-winners">
              {results.winners.map((winner) => (
                <li key={`${winner.award}-${winner.teamId}`}>
                  <span className="dd-winner-award">{winner.award}</span>
                  <span className="dd-winner-name">
                    {projectLink(String(winner.teamId), winner.teamName)}
                  </span>
                  <span className="dd-winner-hearts">
                    <HeartIcon />
                    {hearts(resultByTeam.get(String(winner.teamId))?.hearts ?? 0)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <h3 className="dd-ranking-title">All projects by hearts</h3>
          <ol className="dd-ranking">
            {shownRanking.map((row) => {
              const team = teamsById.get(String(row.teamId))!;
              return (
                <li key={row.teamId}>
                  <span className="dd-ranking-rank">
                    {row.rank}
                    {row.tied && <span className="dd-ranking-tied">Tied</span>}
                  </span>
                  <span className="dd-ranking-name">
                    {projectLink(String(row.teamId), team.name)}
                    {team.courseCode && <span className="dd-ranking-course">{team.courseCode}</span>}
                  </span>
                  <span className="dd-ranking-hearts">{hearts(row.hearts)}</span>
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
              {showAllRanks ? "Show top 10" : `Show all ${ranking.length} projects`}
            </button>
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
        <div className="dd-filters">
          {courses.length > 0 && (
            <div className="dd-chips" role="group" aria-label="Filter by course">
              <button aria-pressed={!course} onClick={() => setCourse(null)}>
                All Courses
              </button>
              {courses.map((code) => (
                <button
                  key={code}
                  aria-pressed={course === code}
                  onClick={() => setCourse(course === code ? null : code)}
                >
                  {code}
                </button>
              ))}
            </div>
          )}
          {tappedProjects > 0 && (
            <button
              className="dd-mine-toggle"
              aria-pressed={showOnlyMine}
              onClick={() => setOnlyMine(!showOnlyMine)}
            >
              <HeartIcon /> Your picks · {tappedProjects}
            </button>
          )}
        </div>
      </div>

      <div className="dd-results-heading">
        <h2>Projects</h2>
        <span>
          {filteredTeams.length} project{filteredTeams.length === 1 ? "" : "s"}
          {course ? ` in ${course}` : ""}
        </span>
      </div>
      <p className="dd-live-notice" role="status">
        {notice}
      </p>

      {filteredTeams.length === 0 ? (
        <div className="dd-empty">
          <h3>No projects match</h3>
          <p>Try another search or course.</p>
        </div>
      ) : (
        <ul className="dd-grid">
          {filteredTeams.map((team) => {
            const count = countFor(team._id);
            const blocked =
              !live ||
              (!attendeeId && !signedOut) ||
              count >= maxPerTeam ||
              remainingBudget <= 0 ||
              !!pendingTeam ||
              appreciation.isLoading;
            const pitch = projectPitch(team.description);
            const projectPath = `/event/${eventId}/team/${team._id}`;
            return (
              <li
                className={`dd-card${count > 0 ? " dd-card--tapped" : ""}`}
                key={team._id}
              >
                <div className="dd-card-art">
                  <ProjectArt index={visibleTeams.indexOf(team)} />
                  {team.courseCode && <span>{team.courseCode}</span>}
                </div>
                <div className="dd-card-body">
                  <h3>
                    <TeamTitle
                      name={team.name}
                      wrap={(project) =>
                        preview ? project : <Link to={projectPath}>{project}</Link>
                      }
                    />
                  </h3>
                  {pitch && <p className="dd-card-pitch">{pitch}</p>}
                  {team.members?.length ? (
                    <p className="dd-card-team">{team.members.join(" · ")}</p>
                  ) : null}
                  {!preview && (
                    <Link
                      className="dd-card-more"
                      to={projectPath}
                      aria-label={`Open ${team.name}`}
                    >
                      Full project <DirectionIcon />
                    </Link>
                  )}
                  <div className="dd-card-spacer" />
                  {ended ? (
                    <p className="dd-card-closed">
                      {resultByTeam.has(team._id) && (
                        <span>
                          <HeartIcon /> {hearts(resultByTeam.get(team._id)!.hearts)}
                        </span>
                      )}
                      {count > 0 && <span>You sent {count}</span>}
                    </p>
                  ) : (
                  <div className="dd-card-actions">
                    <div className="dd-card-sent">
                      <span>
                        {count} / {maxPerTeam} sent
                      </span>
                      <span className="dd-card-meter" aria-hidden="true">
                        <span
                          style={{
                            width: `${maxPerTeam > 0 ? (count / maxPerTeam) * 100 : 0}%`,
                          }}
                        />
                      </span>
                    </div>
                    <button
                      className="dd-love-tap"
                      onClick={() => void appreciateTeam(team)}
                      disabled={blocked}
                      aria-label={`Send a heart to ${team.name}`}
                    >
                      <HeartIcon />
                      {pendingTeam === team._id
                        ? "Sending..."
                        : signedOut
                          ? "Sign in to vote"
                          : !live
                            ? "Not open yet"
                            : count >= maxPerTeam
                              ? "Limit reached"
                              : remainingBudget <= 0
                                ? "None left"
                                : "Heart +1"}
                    </button>
                  </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!signedOut && live && (
        <div className="dd-mobile-allowance">
          <HeartIcon />
          <strong>{remainingBudget}</strong> hearts left
          <span>Up to {maxPerTeam} per project</span>
        </div>
      )}
    </div>
  );
}

/** The Demo Day series shapes from the homepage card, kept decorative. */
function DemoDayMastheadArt() {
  return (
    <svg
      className="dd-masthead-art"
      viewBox="0 0 400 300"
      preserveAspectRatio="xMaxYMax slice"
      aria-hidden="true"
    >
      <circle cx="400" cy="330" r="190" fill="var(--dd-coral)" />
      <circle cx="250" cy="70" r="44" fill="var(--dd-periwinkle)" />
      <circle cx="350" cy="96" r="16" fill="var(--dd-butter)" />
    </svg>
  );
}
