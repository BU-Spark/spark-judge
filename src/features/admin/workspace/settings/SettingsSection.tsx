import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { ConfirmDialog } from "../../../../components/ui/ConfirmDialog";
import { DateTimePicker } from "../../../../components/ui/DateTimePicker";
import { InlineFailure } from "../../../../components/ui/TaskStatus";
import { getAutoAdjustedEndDateTime } from "../../../../lib/dateTimeInput";
import { getEventDisplayLabel, type EventMode } from "../../../../lib/eventModes";
import { outcomeForFailure } from "../../../../lib/operationOutcome";
import { formatDateTime } from "../../../../lib/utils";
import { Button, Checkbox, Field, FieldGrid, Notice, NumberInput, Section, inputClass } from "../../ui";
import type { WorkspaceEvent } from "../types";
import { PrizeCatalogEditor } from "./PrizeCatalogEditor";
import { RubricEditor } from "./RubricEditor";
import { SETTINGS_SECTION_LABELS, effectiveTracks, type SettingsSection as SectionId } from "./settingsModel";
import { useEventSettings } from "./useEventSettings";
import "./settings.css";

const FORMAT_HINT: Record<EventMode, string> = {
  hackathon: "Judges score teams against a rubric. Prizes and tracks decide the winners.",
  demo_day: "Attendees give hearts to projects as they walk the room.",
  code_and_tell: "Signed-in attendees rank their top projects on one ballot.",
};

/**
 * Every event setting in one form with one save bar. Sections only appear for
 * the formats they apply to; the bottom holds clone and remove.
 */
export function SettingsSection({
  event,
  eventPrizes,
  hasScores,
  onDirtyChange,
}: {
  event: WorkspaceEvent;
  eventPrizes: Parameters<typeof useEventSettings>[0]["eventPrizes"];
  hasScores: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const eventId = event._id;
  const mode = event.mode;
  const scoringLocked = !!event.scoringLockedAt;
  const ended = event.status === "past";
  const judgingEditable = !hasScores && !scoringLocked;
  const codeAndTellSummary = useQuery(api.codeAndTell.getAdminSummary, mode === "code_and_tell" ? { eventId } : "skip");
  const ballotRecordCount = codeAndTellSummary?.rankedVoteRowCount;
  const settings = useEventSettings({
    eventId,
    event,
    eventPrizes,
    mode,
    judgingEditable,
    ended,
  });
  const { form, errors } = settings;
  const dirty = settings.dirtySections.length > 0;

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!settings.ready) {
    return <p className="admin-subtle">Loading settings…</p>;
  }

  const draftMode = form.format.mode;
  const formatLocked = event.teams.length > 0 || hasScores;
  const details = form.details;
  const setDetails = (patch: Partial<typeof details>) => settings.setSection("details", { ...details, ...patch });
  const voting = form.voting;
  const setVoting = (patch: Partial<typeof voting>) => settings.setSection("voting", { ...voting, ...patch });
  const judging = form.judging;
  const categoryNames = judging.categories.map((c) => c.name.trim()).filter(Boolean);

  const save = async () => {
    const result = await settings.save();
    if (!result.ok && result.reason === "invalid") {
      toast.error("Some settings need attention before saving.");
    }
  };

  return (
    <form
      className="admin-settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {settings.externallyChanged.length > 0 && (
        <Notice
          tone="warning"
          title="Someone else changed these settings"
          actions={
            <Button size="sm" onClick={() => settings.loadLatest(settings.externallyChanged)}>
              Load latest
            </Button>
          }
        >
          The {settings.externallyChanged.map((s) => SETTINGS_SECTION_LABELS[s]).join(", ")} changed while you were
          editing. Your edits are kept until you load the latest version.
        </Notice>
      )}

      <Section id="settings-event" title="Event">
        <div className="admin-stack">
          <FieldGrid>
            <Field label="Name" error={errors["details.name"]}>
              <input className={inputClass} value={details.name} onChange={(e) => setDetails({ name: e.target.value })} />
            </Field>
            <Field label="Description" optional>
              <input
                className={inputClass}
                value={details.description}
                onChange={(e) => setDetails({ description: e.target.value })}
              />
            </Field>
            <div className="admin-field">
              <span className="admin-field-label">Starts</span>
              <DateTimePicker
                label="Start"
                value={details.start}
                onChange={(start) => setDetails({ start, end: getAutoAdjustedEndDateTime(start, details.end) })}
              />
              {errors["details.start"] && <p className="admin-field-error">{errors["details.start"]}</p>}
            </div>
            <div className="admin-field">
              <span className="admin-field-label">Ends</span>
              <DateTimePicker label="End" value={details.end} onChange={(end) => setDetails({ end })} />
              {errors["details.end"] && <p className="admin-field-error">{errors["details.end"]}</p>}
            </div>
          </FieldGrid>
          <Checkbox
            label="Only admins can see this event"
            hint="Hidden events stay off the public list and their pages are closed to everyone else."
            checked={details.hidden}
            onChange={(hidden) => setDetails({ hidden })}
          />
        </div>
      </Section>

      <Section
        id="settings-format"
        title="Format"
        description={
          formatLocked
            ? `${getEventDisplayLabel(draftMode)}. The format is fixed once an event has ${mode === "code_and_tell" ? "projects" : "teams"} or scores; make a test copy to try another.`
            : undefined
        }
      >
        {!formatLocked && (
        <div className="admin-format-options" role="radiogroup" aria-label="Event format">
          {(["hackathon", "demo_day", "code_and_tell"] as EventMode[]).map((option) => (
            <label key={option} className="admin-format-option">
              <input
                type="radio"
                name="event-format"
                value={option}
                checked={draftMode === option}
                onChange={() => settings.setSection("format", { mode: option })}
              />
              <span>
                <span className="admin-format-name">{getEventDisplayLabel(option)}</span>
                <span className="admin-format-hint">{FORMAT_HINT[option]}</span>
              </span>
            </label>
          ))}
        </div>
        )}
      </Section>

      {draftMode === "hackathon" && (
        <Section
          id="settings-judging"
          title="Judging"
          description={
            judgingEditable
              ? undefined
              : scoringLocked
                ? `Locked because scoring was locked${event.scoringLockedAt ? ` on ${formatDateTime(event.scoringLockedAt)}` : ""}. Tracks can still change.`
                : "Locked because judges have started scoring. Tracks can still change."
          }
        >
          <div className="admin-stack">
            <FieldGrid>
              <Field
                label="Judge code"
                hint="Judges enter this to start scoring. 6–32 letters, numbers, or hyphens. Leave empty to close judging."
              >
                <input
                  className={inputClass}
                  value={judging.judgeCode}
                  disabled={!judgingEditable}
                  autoComplete="off"
                  onChange={(e) => settings.setSection("judging", { ...judging, judgeCode: e.target.value })}
                />
              </Field>
              <Field
                label="Tracks"
                optional
                hint="Comma-separated. Teams pick one when they register. Empty uses the rubric categories."
              >
                <input
                  className={inputClass}
                  value={details.tracks}
                  placeholder="AI/ML, Web, Hardware"
                  onChange={(e) => setDetails({ tracks: e.target.value })}
                />
              </Field>
            </FieldGrid>
            <RubricEditor
              categories={judging.categories}
              disabled={!judgingEditable}
              error={errors["judging.categories"]}
              onChange={(categories) => settings.setSection("judging", { ...judging, categories })}
            />
          </div>
        </Section>
      )}

      {draftMode === "hackathon" && (
        <Section
          id="settings-prizes"
          title="Prizes"
          description={
            scoringLocked
              ? "Scoring is locked. Prize changes now affect deliberation, so review winners after saving."
              : "Teams enter these prizes, and every active prize needs a winner before you publish."
          }
        >
          <PrizeCatalogEditor
            prizes={form.prizes}
            onChange={(prizes) => settings.setSection("prizes", prizes)}
            categories={categoryNames}
            tracks={effectiveTracks(form)}
          />
          {errors.prizes && <p className="admin-field-error">{errors.prizes}</p>}
        </Section>
      )}

      {draftMode === "demo_day" && (
        <Section id="settings-voting" title="Hearts">
          <div className="admin-stack">
            <FieldGrid>
              <Field label="Hearts per attendee" hint="Across all projects. Default 100.">
                <NumberInput min={0} step={1} value={voting.budget} onChange={(budget) => setVoting({ budget })} />
              </Field>
              <Field label="Most hearts for one project" hint="Per attendee. Default 10.">
                <NumberInput
                  min={0}
                  step={1}
                  value={voting.maxPerTeam}
                  onChange={(maxPerTeam) => setVoting({ maxPerTeam })}
                />
              </Field>
            </FieldGrid>
            <Checkbox
              label="Ask attendees to verify they're human"
              hint="Turnstile runs on the first heart and again when activity looks automated."
              checked={voting.captchaEnabled}
              onChange={(captchaEnabled) => setVoting({ captchaEnabled })}
            />
            <Checkbox
              label="Check that attendees are at the venue"
              hint="Hearts from outside the radius, or without location, need verification and are flagged for review."
              checked={voting.venueLocationEnabled}
              onChange={(venueLocationEnabled) => setVoting({ venueLocationEnabled })}
            />
            {voting.venueLocationEnabled && (
              <FieldGrid columns={3}>
                <Field label="Latitude" error={errors["voting.venueLatitude"]}>
                  <input
                    className={inputClass}
                    inputMode="decimal"
                    value={voting.venueLatitude}
                    placeholder="42.3505"
                    onChange={(e) => setVoting({ venueLatitude: e.target.value })}
                  />
                </Field>
                <Field label="Longitude" error={errors["voting.venueLongitude"]}>
                  <input
                    className={inputClass}
                    inputMode="decimal"
                    value={voting.venueLongitude}
                    placeholder="-71.1054"
                    onChange={(e) => setVoting({ venueLongitude: e.target.value })}
                  />
                </Field>
                <Field label="Radius in meters">
                  <NumberInput
                    min={1}
                    step={25}
                    value={voting.venueRadiusMeters}
                    onChange={(value) => setVoting({ venueRadiusMeters: Math.max(1, Math.round(value)) })}
                  />
                </Field>
              </FieldGrid>
            )}
          </div>
        </Section>
      )}

      {draftMode === "code_and_tell" && (
        <Section id="settings-voting" title="Ballots">
          <Field
            label="Most voters"
            optional
            error={errors["voting.codeAndTellMaxBallots"]}
            hint={
              ended
                ? "Can't change after the event ends."
                : `Caps how many people can submit a ballot. People who already voted can still edit theirs.${
                    typeof ballotRecordCount === "number" ? ` ${ballotRecordCount} so far.` : ""
                  }`
            }
          >
            <input
              className={`${inputClass} admin-input-short`}
              inputMode="numeric"
              placeholder="No limit"
              disabled={ended}
              value={voting.codeAndTellMaxBallots}
              onChange={(e) => setVoting({ codeAndTellMaxBallots: e.target.value.replace(/\D/g, "") })}
            />
          </Field>
        </Section>
      )}

      <DangerZone eventId={eventId} eventName={event.name} teamCount={event.teams.length} mode={mode} />

      <SaveBar
        dirty={dirty}
        saving={settings.saving}
        failures={settings.failures}
        onDismissFailure={settings.dismissFailure}
        onDiscard={settings.discard}
        onRetry={() => void save()}
      />
    </form>
  );
}

function SaveBar({
  dirty,
  saving,
  failures,
  onDismissFailure,
  onDiscard,
  onRetry,
}: {
  dirty: boolean;
  saving: boolean;
  failures: Partial<Record<SectionId, import("../../../../lib/operationOutcome").RecoverableFailure>>;
  onDismissFailure: (section: SectionId) => void;
  onDiscard: () => void;
  onRetry: () => void;
}) {
  const failed = Object.entries(failures) as Array<[SectionId, NonNullable<(typeof failures)[SectionId]>]>;
  if (!dirty && failed.length === 0) return null;
  return (
    <div className="admin-save-bar" role="region" aria-label="Unsaved settings">
      {failed.map(([section, failure]) => (
        <InlineFailure
          key={section}
          failure={failure}
          title={
            outcomeForFailure(failure) === "unknown"
              ? `We couldn't confirm the ${SETTINGS_SECTION_LABELS[section]} saved`
              : `The ${SETTINGS_SECTION_LABELS[section]} didn't save`
          }
          onRetry={onRetry}
          busy={saving}
          onDismiss={() => onDismissFailure(section)}
        />
      ))}
      {dirty && (
        <div className="admin-save-bar-row">
          <p>You have unsaved changes.</p>
          <div className="admin-row">
            <Button variant="ghost" onClick={onDiscard} disabled={saving}>
              Discard
            </Button>
            <Button type="submit" variant="primary" busy={saving} busyLabel="Saving…">
              Save changes
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function DangerZone({
  eventId,
  eventName,
  teamCount,
  mode,
}: {
  eventId: Id<"events">;
  eventName: string;
  teamCount: number;
  mode: EventMode;
}) {
  const navigate = useNavigate();
  const duplicateEvent = useMutation(api.events.duplicateEvent);
  const removeEvent = useMutation(api.events.removeEvent);
  const [cloning, setCloning] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const noun = mode === "code_and_tell" ? "project" : "team";

  const clone = async () => {
    setCloning(true);
    try {
      const newEventId = await duplicateEvent({ eventId, hidden: true });
      toast.success("Test copy created. Only admins can see it.");
      void navigate(`/admin/events/${newEventId}?tab=settings`);
    } catch (error) {
      console.error(error);
      toast.error("Couldn't create the test copy. Try again.");
    } finally {
      setCloning(false);
    }
  };

  const remove = async () => {
    setRemoving(true);
    try {
      await removeEvent({ eventId });
      toast.success("Event removed");
      setConfirmRemove(false);
      void navigate("/admin");
    } catch (error) {
      console.error(error);
      toast.error("Couldn't remove the event. Try again.");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <Section id="settings-maintenance" title="Testing and removal" tone="quiet">
      <div className="admin-maintenance">
        <div>
          <h3>Make a test copy</h3>
          <p className="admin-subtle">
            Copies the event, its {noun}s, and its settings into a hidden event you can rehearse with.
          </p>
        </div>
        <Button icon="copy" busy={cloning} busyLabel="Copying…" onClick={() => void clone()}>
          Make test copy
        </Button>
        <div>
          <h3>Remove this event</h3>
          <p className="admin-subtle">
            Permanently deletes the event with its {teamCount} {noun}
            {teamCount === 1 ? "" : "s"}, scores, ballots, and judge access.
          </p>
        </div>
        <Button variant="danger" icon="trash" onClick={() => setConfirmRemove(true)}>
          Remove event…
        </Button>
      </div>
      <ConfirmDialog
        open={confirmRemove}
        title={`Remove ${eventName}?`}
        confirmLabel="Remove event"
        tone="danger"
        confirmText={eventName}
        busy={removing}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => void remove()}
      >
        <p>
          This deletes every {noun}, score, ballot, and judge registration for the event. Make a test copy first if
          you want to keep one.
        </p>
      </ConfirmDialog>
    </Section>
  );
}
