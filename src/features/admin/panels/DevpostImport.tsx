import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { ConfirmDialog } from "../../../components/ui/ConfirmDialog";
import { errorMessage } from "../../../lib/operationOutcome";
import { Button, Checkbox, Notice, Stats } from "../ui";
import {
  planDevpostImport,
  type DevpostExistingTeam,
  type DevpostImportPlan,
  type DevpostPrize,
  type DevpostTeam,
} from "./devpostCsv";
import "./AddTeamPanel.css";

type ImportResult = {
  fileName: string;
  added: number;
  updated: number;
  unchanged: number;
  failures: string[];
};

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

function List({
  title,
  hint,
  items,
  tone = "neutral",
}: {
  title: string;
  hint?: string;
  items: string[];
  tone?: "neutral" | "warning";
}) {
  if (items.length === 0) return null;
  const list = (
    <ul>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
  if (tone === "warning") {
    return (
      <Notice tone="warning" title={title}>
        <div className="admin-import-group">
          {hint && <p>{hint}</p>}
          {list}
        </div>
      </Notice>
    );
  }
  return (
    <div className="admin-import-group admin-subtle">
      <p className="admin-import-group-title">{title}</p>
      {hint && <p>{hint}</p>}
      {list}
    </div>
  );
}

export function DevpostImport({
  eventId,
  tracks,
  prizes,
  existingTeams,
}: {
  eventId: Id<"events">;
  tracks: string[];
  prizes: DevpostPrize[];
  existingTeams: DevpostExistingTeam[];
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const createTeam = useMutation(api.teams.createTeam);
  const updateTeam = useMutation(api.teams.updateTeamAdmin);
  const setPrizes = useMutation(api.prizes.setTeamPrizeSubmissionsAdmin);
  const [loaded, setLoaded] = useState<{
    fileName: string;
    text: string;
    plan: DevpostImportPlan;
  } | null>(null);
  const [includeDrafts, setIncludeDrafts] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [updateExisting, setUpdateExisting] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Clear the input so choosing the same file again still triggers a read.
    event.target.value = "";
    if (!file) return;
    setResult(null);
    try {
      const text = await file.text();
      const plan = planDevpostImport(text, {
        tracks,
        prizes,
        existingTeams,
        includeDrafts,
      });
      setLoaded({ fileName: file.name, text, plan });
      setReadError(null);
      setUpdateExisting(true);
    } catch (error) {
      setLoaded(null);
      setReadError(errorMessage(error, "Couldn't read that file."));
    }
  };

  const toggleDrafts = (checked: boolean) => {
    setIncludeDrafts(checked);
    if (!loaded) return;
    setLoaded({
      ...loaded,
      plan: planDevpostImport(loaded.text, {
        tracks,
        prizes,
        existingTeams,
        includeDrafts: checked,
      }),
    });
  };

  const newTeams = loaded?.plan.teams.filter((team) => !team.existingTeamId) ?? [];
  const matchedTeams = loaded?.plan.teams.filter((team) => team.existingTeamId) ?? [];
  const toUpdate = updateExisting ? matchedTeams : [];
  const workCount = newTeams.length + toUpdate.length;

  const saveTeam = async (team: DevpostTeam) => {
    const fields = {
      name: team.name,
      description: team.description,
      members: team.members,
      entrantEmails: team.entrantEmails,
      projectUrl: team.projectUrl || undefined,
      githubUrl: team.githubUrl || undefined,
      devpostUrl: team.devpostUrl || undefined,
      track: team.track,
    };
    let teamId = team.existingTeamId as Id<"teams"> | undefined;
    if (teamId) {
      await updateTeam({ teamId, ...fields });
    } else {
      teamId = await createTeam({ eventId, ...fields });
    }
    // Replaces earlier entries, so entries always match the Devpost opt-ins.
    if (team.prizeIds.length > 0 || team.existingTeamId) {
      await setPrizes({
        eventId,
        teamId,
        prizeIds: team.prizeIds as Id<"prizes">[],
      });
    }
  };

  const runImport = async () => {
    if (!loaded) return;
    setConfirmOpen(false);
    setRunning(true);
    const outcome: ImportResult = {
      fileName: loaded.fileName,
      added: 0,
      updated: 0,
      unchanged: updateExisting ? 0 : matchedTeams.length,
      failures: [],
    };
    try {
      for (const team of [...newTeams, ...toUpdate]) {
        try {
          await saveTeam(team);
          if (team.existingTeamId) outcome.updated += 1;
          else outcome.added += 1;
        } catch (error) {
          outcome.failures.push(
            `${team.name}: ${errorMessage(error, "Couldn't save this team.")}`,
          );
        }
      }
    } finally {
      setRunning(false);
      setResult(outcome);
      // A retry must re-read the file so teams saved this time are matched
      // and updated rather than created twice.
      setLoaded(null);
      const saved = outcome.added + outcome.updated;
      if (outcome.failures.length === 0) {
        toast.success(`Saved ${plural(saved, "team")} from Devpost.`);
      } else {
        toast.error(
          `Saved ${plural(saved, "team")}. ${plural(outcome.failures.length, "team")} couldn't be saved.`,
        );
      }
    }
  };

  const startImport = () => {
    if (toUpdate.length > 0) setConfirmOpen(true);
    else void runImport();
  };

  const plan = loaded?.plan;
  const includedDrafts = plan?.teams.filter((team) => team.submissionStatus === "draft").length ?? 0;
  const skippedDrafts = plan
    ? Object.entries(plan.notSubmitted)
        .map(([status, count]) => `${count} ${status.toLowerCase()}`)
        .join(", ")
    : "";
  const prizeNotes = plan
    ? plan.teams.flatMap((team) =>
        team.skippedPrizes.map((note) => `${team.name}: ${note}`),
      )
    : [];

  const notSubmittedCount = plan
    ? Object.values(plan.notSubmitted).reduce((sum, count) => sum + count, 0)
    : 0;

  return (
    <div className="grid gap-5">
      <p className="admin-subtle">
        Upload the project export from Devpost (Manage hackathon → Projects →
        Export). Teams are entered only for the prizes they opted into on
        Devpost.
      </p>
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        aria-label="Devpost export file"
        onChange={(event) => void handleFile(event)}
        className="hidden"
      />
      <Checkbox
        checked={includeDrafts}
        disabled={running}
        onChange={toggleDrafts}
        label="Include draft projects"
        hint="Drafts become teams now. Import again after submission to update their details and prize entries."
      />
      <div className="admin-row">
        <Button
          icon="upload"
          disabled={running}
          onClick={() => fileInputRef.current?.click()}
        >
          {loaded ? "Choose a different export" : "Choose Devpost export"}
        </Button>
        {loaded && (
          <Button
            variant="primary"
            disabled={workCount === 0}
            busy={running}
            busyLabel="Importing…"
            onClick={startImport}
          >
            {workCount === 0
              ? "Nothing to import"
              : `Import ${plural(workCount, "team")}`}
          </Button>
        )}
      </div>

      {readError && <Notice tone="danger">{readError}</Notice>}

      {plan && loaded && (
        <div className="grid gap-4" aria-live="polite">
          <p className="admin-subtle">
            From <b>{loaded.fileName}</b>
            {skippedDrafts && ` (${skippedDrafts} not submitted, skipped)`}
          </p>
          <Stats
            items={[
              { label: "Projects in export", value: plan.totalProjects },
              { label: "New teams", value: newTeams.length },
              ...(matchedTeams.length > 0
                ? [{ label: "Already in HackJudge", value: matchedTeams.length }]
                : []),
            ]}
          />
          {!includeDrafts &&
            plan.totalProjects > 0 &&
            notSubmittedCount === plan.totalProjects && (
              <Notice tone="info">
                No submitted projects in this export. Select "Include draft
                projects" to import drafts now, or download a new export after
                the teams submit.
              </Notice>
            )}
          {includedDrafts > 0 && (
            <p className="admin-subtle">
              {plural(includedDrafts, "draft project")} included. Drafts
              haven&apos;t been submitted on Devpost yet.
            </p>
          )}
          {matchedTeams.length > 0 && (
            <Checkbox
              checked={updateExisting}
              onChange={setUpdateExisting}
              label="Update existing teams from Devpost"
              hint="Matched by Devpost link or name. Their details and prize entries are replaced."
            />
          )}
          <List
            tone="warning"
            title={`Not imported: ${plural(plan.problems.length, "team")} ${plan.problems.length === 1 ? "needs" : "need"} a fix`}
            hint="Everything else imports normally. Fix these, then import the same file again."
            items={plan.problems.map(
              (problem) => `${problem.name}: ${problem.reason} ${problem.fix}`,
            )}
          />
          <List
            title={`Teammates' extra drafts skipped (${plan.leftovers.length})`}
            hint="Teammates started their own drafts; their team is imported instead."
            items={plan.leftovers.map((leftover) => `${leftover.name}: ${leftover.reason}`)}
          />
          <List
            title={`Prize opt-ins not entered (${prizeNotes.length})`}
            hint="The team is imported; only these prize entries are left out."
            items={prizeNotes}
          />
        </div>
      )}

      {result && (
        <div aria-live="polite">
          <Notice
            tone={result.failures.length ? "danger" : "success"}
            title={
              <>
                From {result.fileName}: added {plural(result.added, "team")}
                {result.updated > 0 && `, updated ${result.updated}`}
                {result.unchanged > 0 && `, left ${result.unchanged} unchanged`}.
              </>
            }
          >
            {result.failures.length > 0 && (
              <div className="admin-import-group">
                <p className="admin-import-group-title">
                  Couldn&apos;t save {plural(result.failures.length, "team")}
                </p>
                <p>
                  Import the same file again to retry. Teams that were saved
                  won&apos;t be duplicated.
                </p>
                <ul>
                  {result.failures.map((failure) => (
                    <li key={failure}>{failure}</li>
                  ))}
                </ul>
              </div>
            )}
          </Notice>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={`Update ${plural(toUpdate.length, "team")} already in HackJudge?`}
        confirmLabel={
          newTeams.length > 0
            ? `Add ${newTeams.length} and update ${toUpdate.length}`
            : `Update ${toUpdate.length}`
        }
        cancelLabel="Go back"
        onConfirm={() => void runImport()}
        onCancel={() => setConfirmOpen(false)}
      >
        <p>
          These teams match by Devpost link or name. Their details, members,
          and prize entries will be replaced with what's on Devpost now, so
          edits made in HackJudge for them will be overwritten. Scores aren't
          affected.
        </p>
        <p className="admin-subtle mt-2">
          {toUpdate
            .slice(0, 8)
            .map((team) => team.name)
            .join(", ")}
          {toUpdate.length > 8 && `, and ${toUpdate.length - 8} more`}
        </p>
        <p className="admin-subtle mt-2">
          To add only new teams, go back and clear “Update existing teams from
          Devpost”.
        </p>
      </ConfirmDialog>
    </div>
  );
}
