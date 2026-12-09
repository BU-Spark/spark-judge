import { useState } from "react";
import { toast } from "sonner";
import type { Id } from "../../../../convex/_generated/dataModel";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { Badge, Button, EmptyState, Field, Notice, inputClass } from "../ui";
import "./WinnerEditor.css";

type CategoryWinner = { category: string; teamId: Id<"teams"> };
type Ranking = {
  teamId: string;
  teamName?: string;
  cleanScore: number;
  rawScore?: number;
  flagged?: boolean;
};

export function DemoDayWinnersPanel({
  eventId,
  teams,
  categories,
  existingOverallWinner,
  existingCategoryWinners = [],
  rankings = [],
  onClose,
  onSubmit,
}: {
  eventId: Id<"events">;
  teams: Array<{
    _id: Id<"teams">;
    name: string;
    hidden?: boolean;
    courseCode?: string;
  }>;
  categories: string[];
  existingOverallWinner?: Id<"teams">;
  existingCategoryWinners?: CategoryWinner[];
  rankings?: Ranking[];
  onClose: () => void;
  onSubmit: (args: {
    eventId: Id<"events">;
    overallWinner: Id<"teams">;
    categoryWinners: CategoryWinner[];
  }) => Promise<unknown>;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [overallWinner, setOverallWinner] = useState<Id<"teams"> | "">(
    existingOverallWinner ?? "",
  );
  const [categoryWinners, setCategoryWinners] = useState<
    Record<string, Id<"teams"> | "">
  >(() =>
    Object.fromEntries(
      existingCategoryWinners.map((winner) => [winner.category, winner.teamId]),
    ),
  );
  const [award, setAward] = useState("overall");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const metrics = new Map(rankings.map((row) => [String(row.teamId), row]));
  const visibleTeams = teams
    .filter((team) => !team.hidden)
    .sort(
      (a, b) =>
        (metrics.get(String(b._id))?.cleanScore ?? 0) -
          (metrics.get(String(a._id))?.cleanScore ?? 0) ||
        a.name.localeCompare(b.name),
    );
  const selected =
    award === "overall" ? overallWinner : categoryWinners[award] || "";
  const choose = (id: Id<"teams"> | "") =>
    award === "overall"
      ? setOverallWinner(id)
      : setCategoryWinners((current) => ({ ...current, [award]: id }));
  const initialCategories = Object.fromEntries(
    existingCategoryWinners.map((winner) => [winner.category, winner.teamId]),
  );
  const dirty =
    overallWinner !== (existingOverallWinner ?? "") ||
    categories.some(
      (category) =>
        (categoryWinners[category] || "") !==
        (initialCategories[category] || ""),
    );
  const close = () => {
    if (submitting) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  };
  const matchingTeams = visibleTeams.filter((team) =>
    `${team.name} ${team.courseCode ?? ""}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const selectedName = selected
    ? (teams.find((team) => team._id === selected)?.name ??
      "Unavailable project")
    : null;
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!overallWinner) {
      setError("Choose an overall winner before saving.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await onSubmit({
        eventId,
        overallWinner,
        categoryWinners: categories.flatMap((category) =>
          categoryWinners[category]
            ? [{ category, teamId: categoryWinners[category] }]
            : [],
        ),
      });
      toast.success("Winners saved. Review them before publishing.");
      onClose();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not save winners. Try again.",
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
            <h2>Choose winners</h2>
            <p>
              Pick an award, then choose its winner. Projects are sorted by
              hearts. Category awards are optional.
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
        {error && <Notice tone="danger">{error}</Notice>}
        <fieldset disabled={submitting} className="admin-winner-layout">
          <Field label="Award" className="admin-winner-award-select">
            <select
              className={inputClass}
              value={award}
              onChange={(event) => setAward(event.target.value)}
            >
              <option value="overall">Overall winner</option>
              {categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </Field>
          <div className="admin-award-choices">
            <h3>Awards</h3>
            {[
              { key: "overall", label: "Overall winner" },
              ...categories.map((category) => ({
                key: category,
                label: category,
              })),
            ].map(({ key, label }) => {
              const id =
                key === "overall" ? overallWinner : categoryWinners[key];
              return (
                <button
                  type="button"
                  key={key}
                  aria-pressed={award === key}
                  onClick={() => setAward(key)}
                >
                  <span>{label}</span>{" "}
                  <small>
                    {teams.find((team) => team._id === id)?.name ??
                      (key === "overall"
                        ? "Winner needed"
                        : "Optional · not selected")}
                  </small>
                </button>
              );
            })}
          </div>
          <div className="admin-winner-candidates">
            <h3>{award === "overall" ? "Overall winner" : award}</h3>
            <p className="admin-winner-selection">
              {selectedName ? (
                <>
                  Selected: <strong>{selectedName}</strong>
                </>
              ) : (
                "No project selected"
              )}
            </p>
            <div className="admin-candidate-tools">
              <Field label="Find a project" className="min-w-[140px] flex-1">
                <input
                  type="search"
                  className={inputClass}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search name or course"
                />
              </Field>
              {award !== "overall" && (
                <Button icon="close" onClick={() => choose("")}>
                  Leave this category unawarded
                </Button>
              )}
            </div>
            <div
              className="admin-candidate-list"
              role="group"
              aria-label={`Candidates for ${award === "overall" ? "overall winner" : award}`}
            >
              {matchingTeams.map((team) => {
                const row = metrics.get(String(team._id));
                const hearts = row?.cleanScore ?? 0;
                return (
                  <label className="admin-candidate" key={team._id}>
                    <input
                      type="radio"
                      aria-label={`Choose ${team.name}`}
                      name="demo-winner"
                      checked={selected === team._id}
                      onChange={() => choose(team._id)}
                    />
                    <span>
                      <strong>{team.name}</strong>{" "}
                      {row?.flagged && (
                        <Badge tone="warning">Flagged for review</Badge>
                      )}
                      {team.courseCode && <small>{team.courseCode}</small>}
                    </span>
                    <span className="admin-candidate-score">
                      {hearts}
                      <small>counted {hearts === 1 ? "heart" : "hearts"}</small>
                    </span>
                  </label>
                );
              })}
              {matchingTeams.length === 0 && (
                <EmptyState title="No projects match this search" />
              )}
            </div>
          </div>
        </fieldset>
        <footer className="admin-winner-footer">
          <Button variant="ghost" disabled={submitting} onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={!overallWinner}
            busy={submitting}
            busyLabel="Saving…"
          >
            Save and review
          </Button>
        </footer>
      </form>
      <ConfirmDialog
        open={confirmDiscard}
        title="Discard unsaved winner selections?"
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        tone="danger"
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false);
          onClose();
        }}
      >
        <p>Your winner choices will not be saved.</p>
      </ConfirmDialog>
    </>
  );
}
