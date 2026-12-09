import { useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { ErrorState } from "../../../components/ui/ErrorState";
import { LoadingState } from "../../../components/ui/LoadingState";
import { getEventMode } from "../../../lib/eventModes";
import { Badge, Button, ButtonLink, EmptyState, Icon, inputClass } from "../ui";
import { FORMAT_LABEL, entityNoun, eventStatusLabel, formatEventRange, type EventStatus } from "../workspace/labels";
import "./eventsList.css";

type ListedEvent = {
  _id: Id<"events">;
  name: string;
  mode?: string | null;
  status: EventStatus;
  hidden?: boolean;
  resultsReleased?: boolean;
  teamCount?: number;
  startDate: number;
  endDate: number;
};

type Group = { id: string; title: string; description?: string; events: ListedEvent[]; collapsedAfter?: number };

const byStart = (a: ListedEvent, b: ListedEvent) => a.startDate - b.startDate;
const byStartDesc = (a: ListedEvent, b: ListedEvent) => b.startDate - a.startDate;

/**
 * Events grouped by what they need from an organizer: live now, coming up,
 * waiting on results, and done. Search flattens the groups.
 */
export function EventsList() {
  const events = useQuery(api.events.listEvents);
  const [search, setSearch] = useState("");
  const [showAllPublished, setShowAllPublished] = useState(false);

  if (events === undefined) return <LoadingState label="Loading events…" />;
  if (!events) {
    return (
      <ErrorState
        title="Events didn't load"
        description="Refresh the page to try again."
        actionLabel="Refresh"
        onAction={() => window.location.reload()}
      />
    );
  }

  const all = [...events.active, ...events.upcoming, ...events.past] as ListedEvent[];
  if (all.length === 0) {
    return (
      <EmptyState
        title="No events yet"
        action={
          <ButtonLink to="/admin/events/new" variant="primary" icon="plus">
            New event
          </ButtonLink>
        }
      >
        Create a hackathon, Demo Day, or Code &amp; Tell to get started.
      </EmptyState>
    );
  }

  const query = search.trim().toLowerCase();
  const groups: Group[] = query
    ? [
        {
          id: "search",
          title: "Matching events",
          events: all
            .filter((event) =>
              `${event.name} ${FORMAT_LABEL[getEventMode(event.mode)]}`.toLowerCase().includes(query),
            )
            .sort(byStartDesc),
        },
      ]
    : [
        { id: "live", title: "Live now", events: (events.active as ListedEvent[]).slice().sort(byStart) },
        { id: "upcoming", title: "Upcoming", events: (events.upcoming as ListedEvent[]).slice().sort(byStart) },
        {
          id: "results",
          title: "Needs results",
          description: "Finished events whose winners aren't published.",
          events: (events.past as ListedEvent[]).filter((event) => !event.resultsReleased).sort(byStartDesc),
        },
        {
          id: "published",
          title: "Published",
          events: (events.past as ListedEvent[]).filter((event) => event.resultsReleased).sort(byStartDesc),
          collapsedAfter: showAllPublished ? undefined : 5,
        },
      ];

  return (
    <div className="admin-events">
      <label className="admin-events-search">
        <span className="sr-only">Search events</span>
        <Icon name="search" />
        <input
          type="search"
          className={inputClass}
          placeholder="Search events"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>

      {groups.map((group) => {
        if (group.events.length === 0) {
          return group.id === "search" ? (
            <EmptyState key={group.id} title={`No events match “${search}”`} />
          ) : null;
        }
        const shown = group.collapsedAfter ? group.events.slice(0, group.collapsedAfter) : group.events;
        const headingId = `events-${group.id}`;
        return (
          <section key={group.id} className="admin-events-group" aria-labelledby={headingId}>
            <div className="admin-events-group-head">
              <h2 id={headingId}>
                {group.title} <span className="admin-count">{group.events.length}</span>
              </h2>
              {group.description && <p className="admin-subtle">{group.description}</p>}
            </div>
            <ul>
              {shown.map((event) => (
                <EventRow key={event._id} event={event} showStatus={group.id === "search"} />
              ))}
            </ul>
            {group.id === "published" && group.events.length > 5 && (
              <Button variant="ghost" size="sm" onClick={() => setShowAllPublished((value) => !value)}>
                {showAllPublished ? "Show fewer" : `Show all ${group.events.length}`}
              </Button>
            )}
          </section>
        );
      })}
    </div>
  );
}

function EventRow({ event, showStatus }: { event: ListedEvent; showStatus: boolean }) {
  const mode = getEventMode(event.mode);
  const status = eventStatusLabel(event);
  const teams = event.teamCount ?? 0;
  return (
    <li>
      <Link to={`/admin/events/${event._id}`} className="admin-event-row">
        <span className="admin-event-row-main">
          <span className="admin-event-row-name">
            {event.name}
            {event.hidden && <Badge tone="warning">Admins only</Badge>}
          </span>
          <span className="admin-event-row-meta">
            {FORMAT_LABEL[mode]} · {formatEventRange(event.startDate, event.endDate)}
          </span>
        </span>
        <span className="admin-event-row-side">
          <span className="admin-event-row-count">
            {teams} {teams === 1 ? entityNoun(mode).singular : entityNoun(mode).plural}
          </span>
          {showStatus && <Badge tone={status.tone}>{status.label}</Badge>}
          <Icon name="chevronRight" className="admin-event-row-chevron" />
        </span>
      </Link>
    </li>
  );
}
