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
    venueLocationEnabled?: boolean;
    teams: DemoTeam[];
  };
  onBack: () => void;
};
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

function votingLabel(status: string) {
  if (status === "active") return "Voting open";
  if (status === "past") return "Voting closed";
  return "Voting opens at the event";
}

export function DemoDayBrowse(props: DemoDayBrowseProps) {
  const { attendeeId, isLoading } = useAttendeeIdentity();
  const appreciationData = useQuery(api.appreciations.getTeamAppreciations, {
    eventId: props.eventId,
  });
  const appreciation = useAppreciation();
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
  preview = false,
}: DemoDayBrowseProps & {
  attendeeId: string | null;
  appreciationData: AppreciationData | undefined;
  appreciation: AppreciationController;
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
          `Love Tap sent to ${team.name}. ${result.remainingTotal} left to share.`,
        );
      } else {
        const message =
          result.error || "Your Love Tap could not be sent. Please try again.";
        setNotice(message);
        toast.error(message);
      }
    } finally {
      setPendingTeam(null);
    }
  };

  const used = maxPerAttendee - remainingBudget;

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
            {votingLabel(event.status)}
          </p>
          <h1>{event.name}</h1>
          <p className="dd-masthead-description">
            {event.description ||
              "Meet the projects and show the teams what you love."}
          </p>
          <p className="dd-when">{formatEventWhen(event.startDate, event.endDate)}</p>
        </div>

        <section className="dd-allowance" aria-label="Your Love Taps">
          {signedOut ? (
            <>
              <HeartIcon />
              <h2>Send Love Taps</h2>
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
                <span>Love Taps left</span>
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

      {!live && (
        <p className="dd-closed-notice">
          {event.status === "past"
            ? "Voting has closed. You can still explore every project."
            : "Love Taps open when the event starts. Browse the projects now and come back during the showcase."}
        </p>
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
                      aria-label={`Send Love Tap to ${team.name}`}
                    >
                      <HeartIcon />
                      {pendingTeam === team._id
                        ? "Sending..."
                        : signedOut
                          ? "Sign in to vote"
                          : !live
                            ? "Voting closed"
                            : count >= maxPerTeam
                              ? "Limit reached"
                              : remainingBudget <= 0
                                ? "None left"
                                : "Love Tap +1"}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!signedOut && live && (
        <div className="dd-mobile-allowance">
          <HeartIcon />
          <strong>{remainingBudget}</strong> Love Taps left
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
