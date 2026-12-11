import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { ErrorState } from "../../../components/ui/ErrorState";
import { LoadingState } from "../../../components/ui/LoadingState";
import { getEventMode } from "../../../lib/eventModes";
import { Badge, ButtonLink, Icon } from "../ui";
import { FORMAT_LABEL, entityNoun, eventStatusLabel, formatEventRange } from "./labels";
import { OverviewSection } from "./overview/OverviewSection";
import { ProjectsSection } from "./projects/ProjectsSection";
import { ResultsSection } from "./results/ResultsSection";
import { SettingsSection } from "./settings/SettingsSection";
import type { ResultsView, WorkspaceEvent, WorkspaceSection } from "./types";
import { useEventActions } from "./useEventActions";
import { useWorkspaceLocation } from "./useWorkspaceLocation";
import "./workspace.css";

type Destination = { section: WorkspaceSection; view?: ResultsView; choosing?: boolean; focus?: string };

/**
 * One event, four sections: Overview, Teams (or Projects), Results, Settings.
 * The same four for every format; only their contents change.
 */
export function EventWorkspace({ eventId }: { eventId: Id<"events"> }) {
  const rawEvent = useQuery(api.events.getEvent, { eventId });
  const eventScores = useQuery(api.scores.getEventScores, { eventId });
  const eventPrizes = useQuery(api.prizes.listEventPrizes, { eventId });
  const location = useWorkspaceLocation();
  const actions = useEventActions(eventId);

  const settingsDirtyRef = useRef(false);
  const [pending, setPending] = useState<Destination | null>(null);
  const onDirtyChange = useCallback((dirty: boolean) => {
    settingsDirtyRef.current = dirty;
  }, []);

  const { go: rawGo } = location;
  const go = useCallback(
    (section: WorkspaceSection, options: Omit<Destination, "section"> = {}) => {
      if (location.section === "settings" && section !== "settings" && settingsDirtyRef.current) {
        setPending({ section, ...options });
        return;
      }
      rawGo(section, options);
    },
    [location.section, rawGo],
  );

  // Bring a requested block into view (e.g. "Edit prizes" → Settings › Prizes).
  const { anchor, section } = location;
  const loaded = rawEvent !== undefined;
  useEffect(() => {
    if (!anchor || anchor === "setup") return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(anchor)?.scrollIntoView?.({ block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [anchor, section, loaded]);

  if (rawEvent === undefined) return <LoadingState label="Loading event…" />;
  if (rawEvent === null) {
    return (
      <ErrorState
        title="Event not found"
        description="It may have been removed, or you may not have access."
        actionLabel="Back to events"
        onAction={() => window.location.assign("/admin")}
      />
    );
  }

  const event = { ...rawEvent, mode: getEventMode(rawEvent.mode) } as WorkspaceEvent;
  const noun = entityNoun(event.mode);
  const status = eventStatusLabel(event);
  const hasScores =
    eventScores?.some(
      (teamScore) =>
        ((teamScore as { judgeCount?: number }).judgeCount ?? 0) > 0 ||
        ((teamScore as { scores?: unknown[] }).scores?.length ?? 0) > 0,
    ) ?? false;

  const tabs: Array<{ id: WorkspaceSection; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "projects", label: noun.title },
    { id: "results", label: "Results" },
    { id: "settings", label: "Settings" },
  ];

  return (
    <div className="admin-workspace">
      <header className="admin-event-header">
        <Link to="/admin" className="admin-back-link">
          <Icon name="arrowLeft" size={16} />
          All events
        </Link>
        <div className="admin-event-title">
          <div>
            <h1>{event.name}</h1>
            <p className="admin-event-meta">
              <span>{FORMAT_LABEL[event.mode]}</span>
              <span aria-hidden="true">·</span>
              <span>{formatEventRange(event.startDate, event.endDate)}</span>
            </p>
          </div>
          <div className="admin-row">
            <Badge tone={status.tone}>{status.label}</Badge>
            {event.hidden && <Badge tone="warning">Admins only</Badge>}
            <ButtonLink to={`/event/${event._id}`} size="sm" variant="ghost" icon="external">
              Public page
            </ButtonLink>
          </div>
        </div>
        <nav className="admin-event-tabs" aria-label="Event sections">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-current={location.section === tab.id ? "page" : undefined}
              onClick={() => go(tab.id)}
            >
              {tab.label}
              {tab.id === "projects" && <span className="admin-count">{event.teams.length}</span>}
            </button>
          ))}
        </nav>
      </header>

      <div className="admin-event-body">
        {location.section === "overview" && <OverviewSection event={event} actions={actions} go={go} />}
        {location.section === "projects" && (
          <ProjectsSection
            key={location.anchor === "setup" ? "setup" : "list"}
            event={event}
            actions={actions}
            initialView={location.anchor === "setup" ? "setup" : "list"}
          />
        )}
        {location.section === "results" && (
          <ResultsSection
            event={event}
            actions={actions}
            view={location.view}
            choosing={location.choosing}
            go={go}
          />
        )}
        {location.section === "settings" && (
          <SettingsSection
            event={event}
            eventPrizes={eventPrizes}
            hasScores={hasScores}
            onDirtyChange={onDirtyChange}
          />
        )}
      </div>

      {actions.unlockDialog}
      {actions.finishDialog}
      <ConfirmDialog
        open={pending !== null}
        title="Leave without saving?"
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        tone="danger"
        onCancel={() => setPending(null)}
        onConfirm={() => {
          const destination = pending;
          setPending(null);
          settingsDirtyRef.current = false;
          if (destination) rawGo(destination.section, destination);
        }}
      >
        <p>Your settings changes haven't been saved.</p>
      </ConfirmDialog>
    </div>
  );
}
