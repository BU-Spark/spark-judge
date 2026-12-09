import { useState } from "react";
import type { Id } from "../../../../convex/_generated/dataModel";
import { toast } from "sonner";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { Button, EmptyState, Notice } from "../ui";
import "./WinnerEditor.css";
import { CodeAndTellScoringExplainer } from "../codeAndTell/CodeAndTellScoringExplainer";
import { CODE_AND_TELL_RANK_HEADERS } from "../../../lib/codeAndTellConstants";

type StandingRow = {
  teamId: Id<"teams">;
  name: string;
  description: string;
  projectUrl?: string;
  points: number;
  ballotsCount: number;
  rankCounts: number[];
};

export function CodeAndTellWinnerPanel({
  eventId,
  standings,
  defaultWinnerId,
  selectedWinnerId,
  totalBallots,
  onClose,
  onSubmit,
}: {
  eventId: Id<"events">;
  standings: StandingRow[];
  defaultWinnerId?: Id<"teams"> | null;
  selectedWinnerId?: Id<"teams"> | null;
  totalBallots: number;
  onClose: () => void;
  onSubmit: (args: {
    eventId: Id<"events">;
    winnerTeamId: Id<"teams">;
  }) => Promise<unknown>;
}) {
  const initialWinner = selectedWinnerId || defaultWinnerId || "";
  const [winnerTeamId, setWinnerTeamId] = useState<Id<"teams"> | "">(
    initialWinner,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const close = () => {
    if (submitting) return;
    if (winnerTeamId !== initialWinner) setConfirmDiscard(true);
    else onClose();
  };
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!winnerTeamId) {
      setError("Select a final winner before saving.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await onSubmit({ eventId, winnerTeamId });
      toast.success("Winner saved. Review it before publishing.");
      onClose();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not save the winner. Try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <>
      <form
        className="admin-winner-editor"
        onSubmit={handleSubmit}
        aria-busy={submitting}
      >
        <header className="admin-results-heading">
          <div>
            <h2>Choose the final winner</h2>
            <p>
              {totalBallots} valid {totalBallots === 1 ? "ballot" : "ballots"}.
              Projects are ordered by ranked-choice points.{" "}
              {selectedWinnerId
                ? "Your saved winner is selected."
                : "The leader is preselected as a suggestion; save to confirm."}
            </p>
          </div>
          <Button
            variant="ghost"
            icon="arrowLeft"
            onClick={close}
            disabled={submitting}
          >
            Back to results
          </Button>
        </header>
        <CodeAndTellScoringExplainer />
        {error && (
          <div className="mt-4">
            <Notice tone="danger">{error}</Notice>
          </div>
        )}
        <fieldset className="admin-code-winners" disabled={submitting}>
          <legend className="sr-only">Final winner</legend>
          {standings.length === 0 && (
            <EmptyState title="No visible projects">
              Add projects before selecting a winner.
            </EmptyState>
          )}
          {standings.map((row, index) => (
            <label className="admin-candidate" key={row.teamId}>
              <input
                type="radio"
                name="final-winner"
                aria-label={`Choose ${row.name}`}
                checked={winnerTeamId === row.teamId}
                onChange={() => setWinnerTeamId(row.teamId)}
              />
              <span>
                <strong>
                  #{index + 1} {row.name}
                </strong>
                {row.description && <small>{row.description}</small>}
              </span>
              <span className="admin-candidate-score">
                {row.points} {row.points === 1 ? "point" : "points"}
                <small>
                  {row.ballotsCount}{" "}
                  {row.ballotsCount === 1 ? "ballot" : "ballots"}
                </small>
              </span>
            </label>
          ))}
        </fieldset>
        {standings.length > 0 && (
          <details className="admin-candidate-filters">
            <summary>View votes by rank</summary>
            <div
              className="admin-candidate-table"
              role="region"
              aria-label="Votes by rank"
              tabIndex={0}
            >
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Project</th>
                    {CODE_AND_TELL_RANK_HEADERS.map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {standings.map((row) => (
                    <tr key={row.teamId}>
                      <td>{row.name}</td>
                      {CODE_AND_TELL_RANK_HEADERS.map((_, index) => (
                        <td key={index}>{row.rankCounts[index] ?? 0}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
        <footer className="admin-winner-footer">
          <Button variant="ghost" disabled={submitting} onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={!winnerTeamId || !standings.length}
            busy={submitting}
            busyLabel="Saving…"
          >
            Save and review
          </Button>
        </footer>
      </form>
      <ConfirmDialog
        open={confirmDiscard}
        title="Discard unsaved winner selection?"
        confirmLabel="Discard change"
        cancelLabel="Keep editing"
        tone="danger"
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false);
          onClose();
        }}
      >
        <p>Your winner choice will not be saved.</p>
      </ConfirmDialog>
    </>
  );
}
