import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { errorMessage } from "../../../lib/operationOutcome";
import { codeAndTellPhase, type CodeAndTellPhase } from "../../../../convex/codeAndTellPhase";
import { Button, Notice } from "../ui";

const STAGES: Array<{ id: CodeAndTellPhase; label: string; detail: string }> = [
  { id: "submissions", label: "Submissions", detail: "People can add and edit projects." },
  { id: "presentations", label: "Presentations", detail: "Projects are frozen while teams present." },
  { id: "voting", label: "Voting", detail: "Signed-in attendees rank their favorites." },
  { id: "closed", label: "Closed", detail: "Ballots are final. Choose and publish the winner." },
];

/**
 * What participants can do right now. The organizer moves the stage by hand;
 * the event dates only place the event on the public calendar.
 */
export function CodeAndTellStageControl({
  event,
}: {
  event: {
    _id: Id<"events">;
    codeAndTellPhase?: CodeAndTellPhase;
    status: "upcoming" | "active" | "past";
    resultsReleased?: boolean;
  };
}) {
  const setPhase = useMutation(api.codeAndTell.setPhase);
  const [pending, setPending] = useState<CodeAndTellPhase | null>(null);
  const [error, setError] = useState("");
  const current = codeAndTellPhase(event);
  const currentIndex = STAGES.findIndex((stage) => stage.id === current);
  const locked = !!event.resultsReleased;

  const move = async (phase: CodeAndTellPhase) => {
    setPending(phase);
    setError("");
    try {
      await setPhase({ eventId: event._id, phase });
      toast.success(`Stage set to ${STAGES.find((stage) => stage.id === phase)?.label.toLowerCase()}`);
    } catch (err) {
      setError(errorMessage(err, "Couldn't change the stage. Try again."));
    } finally {
      setPending(null);
    }
  };

  const next = STAGES[currentIndex + 1];

  return (
    <div className="admin-stage">
      <ol className="admin-stage-steps" aria-label="Participant stage">
        {STAGES.map((stage, index) => {
          const state = index < currentIndex ? "done" : index === currentIndex ? "current" : "todo";
          return (
            <li key={stage.id} data-state={state}>
              <button
                type="button"
                aria-current={state === "current" ? "step" : undefined}
                disabled={locked || state === "current" || pending !== null}
                onClick={() => void move(stage.id)}
              >
                <span className="admin-stage-index" aria-hidden="true">
                  {index + 1}
                </span>
                <span>
                  <span className="admin-stage-label">{stage.label}</span>
                  <span className="admin-stage-detail">{stage.detail}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="admin-row">
        {next && !locked && (
          <Button variant="primary" busy={pending === next.id} busyLabel="Moving…" onClick={() => void move(next.id)}>
            {next.id === "closed" ? "Close voting" : `Start ${next.label.toLowerCase()}`}
          </Button>
        )}
        <p className="admin-subtle">
          {locked
            ? "Results are published, so the stage can't change."
            : "You move the stage; event dates don't change it."}
        </p>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
    </div>
  );
}
