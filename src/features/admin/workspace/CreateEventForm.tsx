import { useState } from "react";
import { useMutation } from "convex/react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { DateTimePicker } from "../ui/DateTimePicker";
import { InlineFailure } from "../../../components/ui/TaskStatus";
import { DEFAULT_DEMO_DAY_COURSES } from "../../../lib/constants";
import { getAutoAdjustedEndDateTime } from "../../../lib/dateTimeInput";
import type { EventMode } from "../../../lib/eventModes";
import { formatCodeAndTellDefaultTitle } from "../../../lib/eventTitles";
import { toRecoverableFailure, type RecoverableFailure } from "../../../lib/operationOutcome";
import { rubricPercentToWeight } from "../../../lib/scoringWeights";
import { Button, Field, Section, inputClass } from "../ui";
import { FORMAT_LABEL } from "./labels";
import { createPrizeDraft, normalizePrizeDraftsForSave } from "./settings/settingsModel";
import "./settings/settings.css";

const FORMAT_HINT: Record<EventMode, string> = {
  hackathon: "Judges score teams against a rubric. Starts with five equal categories and a Best Overall prize.",
  demo_day: "Attendees give hearts to projects. Import projects from Airtable or a CSV next.",
  code_and_tell: "Signed-in attendees rank their top projects on one ballot.",
};

const DEFAULT_CATEGORIES = ["Innovation", "Technical complexity", "Design", "Presentation", "Impact"];

/**
 * Only what an event needs to exist. Everything else (rubric, prizes,
 * hearts, ballots) is edited in the event's Settings afterwards.
 */
export function CreateEventForm() {
  const navigate = useNavigate();
  const createEvent = useMutation(api.events.createEventWithPrizes);
  const [mode, setMode] = useState<EventMode>("hackathon");
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<RecoverableFailure | null>(null);

  const autoTitle = (value: string) => {
    const ts = Date.parse(value);
    return Number.isFinite(ts) ? formatCodeAndTellDefaultTitle(ts) : "Code & Tell";
  };

  const chooseMode = (next: EventMode) => {
    setMode(next);
    if (next === "code_and_tell" && !nameTouched) setName(autoTitle(start));
  };

  const changeStart = (value: string) => {
    setStart(value);
    setEnd((current) => getAutoAdjustedEndDateTime(value, current));
    if (mode === "code_and_tell" && !nameTouched) setName(autoTitle(value));
  };

  const submit = async () => {
    const startMs = Date.parse(start);
    const endMs = Date.parse(end);
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Enter a name.";
    if (!start || Number.isNaN(startMs)) next.start = "Choose when it starts.";
    if (!end || Number.isNaN(endMs)) next.end = "Choose when it ends.";
    else if (!Number.isNaN(startMs) && endMs <= startMs) next.end = "End must be after the start.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const now = Date.now();
    const status = now < startMs ? "upcoming" : now > endMs ? "past" : "active";
    // Only hackathons score against a rubric. On a Demo Day, categories are
    // extra awards, so judging criteria there would show up as five awards.
    const categories =
      mode !== "hackathon"
        ? []
        : DEFAULT_CATEGORIES.map((categoryName) => ({
            name: categoryName,
            weight: rubricPercentToWeight(20, DEFAULT_CATEGORIES.length),
            optOutAllowed: false,
          }));

    setSubmitting(true);
    try {
      // The event and its first prize commit in one transaction, so a retry can't duplicate it.
      const eventId = await createEvent({
        name: name.trim(),
        status,
        startDate: startMs,
        endDate: endMs,
        categories,
        tracks: mode === "hackathon" ? undefined : [],
        mode,
        courseCodes: mode === "demo_day" ? [...DEFAULT_DEMO_DAY_COURSES] : undefined,
        prizes:
          mode === "hackathon"
            ? normalizePrizeDraftsForSave([
                createPrizeDraft(0, { name: "Best Overall", type: "general", scoreBasis: "overall" }),
              ])
            : [],
      });
      setFailure(null);
      toast.success("Event created. Finish setting it up here.");
      void navigate(`/admin/events/${eventId}?tab=settings`);
    } catch (error) {
      setFailure(toRecoverableFailure(error, "create event"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      className="admin-create"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Section title="Format">
        <div className="admin-format-options" role="radiogroup" aria-label="Event format">
          {(["hackathon", "demo_day", "code_and_tell"] as EventMode[]).map((option) => (
            <label key={option} className="admin-format-option">
              <input
                type="radio"
                name="new-event-format"
                value={option}
                checked={mode === option}
                onChange={() => chooseMode(option)}
              />
              <span>
                <span className="admin-format-name">{FORMAT_LABEL[option]}</span>
                <span className="admin-format-hint">{FORMAT_HINT[option]}</span>
              </span>
            </label>
          ))}
        </div>
      </Section>

      <Section title="Name and dates">
        <div className="admin-stack">
          <Field label="Name" error={errors.name}>
            <input
              className={inputClass}
              value={name}
              autoComplete="off"
              onChange={(e) => {
                setName(e.target.value);
                setNameTouched(true);
              }}
            />
          </Field>
          <div className="admin-field-grid" data-columns="2">
            <div className="admin-field">
              <span className="admin-field-label">Starts</span>
              <DateTimePicker label="Start" value={start} onChange={changeStart} placeholder="Choose a date" />
              {errors.start && <p className="admin-field-error">{errors.start}</p>}
            </div>
            <div className="admin-field">
              <span className="admin-field-label">Ends</span>
              <DateTimePicker label="End" value={end} onChange={setEnd} placeholder="Choose a date" />
              {errors.end && <p className="admin-field-error">{errors.end}</p>}
            </div>
          </div>
        </div>
      </Section>

      {failure && (
        <InlineFailure failure={failure} title="The event wasn't created" onRetry={() => void submit()} busy={submitting} />
      )}

      <div className="admin-row">
        <Button type="submit" variant="primary" busy={submitting} busyLabel="Creating…">
          Create event
        </Button>
        <Button variant="ghost" onClick={() => void navigate("/admin")}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
