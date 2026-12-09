import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { errorMessage } from "../../../lib/operationOutcome";
import { isAutomaticPrize } from "../../../../shared/prizeEntries";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  Badge,
  Button,
  Checkbox,
  Field,
  Notice,
  Section,
  Segmented,
  inputClass,
} from "../ui";
import {
  createTeamCsvTemplate,
  parseTeamCsv,
  type ParsedTeamCsvRow,
} from "./teamCsv";
import { DevpostImport } from "./DevpostImport";
import "./AddTeamPanel.css";

type PreparedTeamCsvRow = ParsedTeamCsvRow & {
  prizeIds: Id<"prizes">[];
  /**
   * Checkpoint: set once the team exists on the server. A retry then only
   * assigns prizes and never creates the team a second time.
   */
  createdTeamId?: Id<"teams">;
};

type CsvImportNotice = {
  tone: "neutral" | "success" | "error";
  summary: string;
  /** Rows whose team was not created. */
  details: string[];
  /** Rows whose team was created but whose prize entries were not saved. */
  partialDetails?: string[];
};

type ImportSource = "devpost" | "csv";

const MAX_VISIBLE_IMPORT_DETAILS = 5;

function ImportDetailGroup({
  title,
  hint,
  details,
}: {
  title: string;
  hint?: string;
  details: string[];
}) {
  const hidden = details.length - MAX_VISIBLE_IMPORT_DETAILS;
  return (
    <div className="admin-import-group">
      <p className="admin-import-group-title">{title}</p>
      {hint && <p>{hint}</p>}
      <ul>
        {details.slice(0, MAX_VISIBLE_IMPORT_DETAILS).map((detail) => (
          <li key={detail}>{detail}</li>
        ))}
        {hidden > 0 && (
          <li>
            +{hidden} more row{hidden === 1 ? "" : "s"}
          </li>
        )}
      </ul>
    </div>
  );
}

function prizeTypeLabel(prize: any) {
  const parts = [prize.track, prize.sponsorName].filter(Boolean);
  const suffix = (values: unknown[]) =>
    values.length ? ` · ${values.join(" · ")}` : "";
  switch (prize.type) {
    case "general":
      return "General prize";
    case "track":
      return `Track prize${suffix([prize.track].filter(Boolean))}`;
    case "sponsor":
      return `Sponsor prize${suffix([prize.sponsorName].filter(Boolean))}`;
    case "track_sponsor":
      return `Track and sponsor prize${suffix(parts)}`;
    default:
      return undefined;
  }
}

function normalizeLookupKey(value: string) {
  return value.trim().toLowerCase();
}

export function AddTeamPanel({
  eventId,
  onClose,
  onSubmit,
  onSubmitEdit,
  eventMode,
  tracks,
  eventPrizes,
  prizesLoading,
  teamPrizeIdsByTeamId,
  courseCodes,
  editingTeam,
  existingTeams,
  panelMode = "manual",
}: {
  eventId: Id<"events">;
  onClose: () => void;
  onSubmit: any;
  onSubmitEdit?: any;
  eventMode?: "hackathon" | "demo_day" | "code_and_tell";
  tracks?: string[];
  eventPrizes?: any[];
  prizesLoading?: boolean;
  teamPrizeIdsByTeamId?: Map<string, string[]>;
  courseCodes?: string[];
  editingTeam?: any;
  existingTeams?: Array<{ _id: string; name: string; devpostUrl?: string }>;
  panelMode?: "manual" | "bulk";
}) {
  const isDemoDay = eventMode === "demo_day";
  const isCodeAndTell = eventMode === "code_and_tell";
  const isHackathon = !isDemoDay && !isCodeAndTell;
  const entityLabel = eventMode === "hackathon" || !eventMode ? "Team" : "Project";
  const isBulkImportMode = panelMode === "bulk" && !editingTeam;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);
  const [importSource, setImportSource] = useState<ImportSource>(
    isHackathon ? "devpost" : "csv",
  );
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    members: "",
    entrantEmails: "",
    track: "",
    projectUrl: "",
    githubUrl: "",
    courseCode: "",
  });
  const [selectedPrizeIds, setSelectedPrizeIds] = useState<string[]>([]);
  const [sponsorFilter, setSponsorFilter] = useState("");
  const [csvImportPlan, setCsvImportPlan] = useState<{
    fileName: string;
    rows: PreparedTeamCsvRow[];
  } | null>(null);
  const [csvImportNotice, setCsvImportNotice] =
    useState<CsvImportNotice | null>(null);
  // Manual add: remembers a team that was created when its prize save failed,
  // so resubmitting retries prizes only instead of creating a duplicate.
  const [createdTeamCheckpoint, setCreatedTeamCheckpoint] = useState<{
    teamId: Id<"teams">;
    prizeError: string;
  } | null>(null);
  const setTeamPrizeSubmissionsAdmin = useMutation(
    api.prizes.setTeamPrizeSubmissionsAdmin,
  );

  const eligiblePrizes = useMemo(() => {
    if (!isHackathon) return [];
    const prizes = eventPrizes || [];
    return prizes.filter((prize: any) => {
      if (prize.isActive === false) return false;
      if (prize.type === "track" || prize.type === "track_sponsor") {
        return !!formData.track && prize.track === formData.track;
      }
      return true;
    });
  }, [isHackathon, eventPrizes, formData.track]);

  const sponsorOptions = useMemo(
    () =>
      Array.from(
        new Set<string>(
          eligiblePrizes
            .map((prize: any) => (prize.sponsorName || "").trim())
            .filter(Boolean),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [eligiblePrizes],
  );

  const filteredPrizes = useMemo(() => {
    if (!sponsorFilter) return eligiblePrizes;
    return eligiblePrizes.filter(
      (prize: any) => (prize.sponsorName || "").trim() === sponsorFilter,
    );
  }, [eligiblePrizes, sponsorFilter]);

  const prizeLookup = useMemo(() => {
    const lookup = new Map<string, any[]>();
    for (const prize of eventPrizes || []) {
      const key = normalizeLookupKey(prize.name || "");
      if (!key) continue;
      const matches = lookup.get(key) || [];
      matches.push(prize);
      lookup.set(key, matches);
    }
    return lookup;
  }, [eventPrizes]);

  useEffect(() => {
    if (editingTeam) {
      setFormData({
        name: editingTeam.name || "",
        description: editingTeam.description || "",
        members: editingTeam.members?.join(", ") || "",
        entrantEmails: (editingTeam.entrantEmails || []).join(", "),
        track: editingTeam.track || "",
        projectUrl: editingTeam.projectUrl || "",
        githubUrl:
          editingTeam.githubUrl ||
          (editingTeam.projectUrl?.startsWith("https://github.com/")
            ? editingTeam.projectUrl
            : ""),
        courseCode: editingTeam.courseCode || "",
      });
      setSelectedPrizeIds(
        teamPrizeIdsByTeamId?.get(String(editingTeam._id)) || [],
      );
      setSponsorFilter("");
    } else {
      setFormData({
        name: "",
        description: "",
        members: "",
        entrantEmails: "",
        track: "",
        projectUrl: "",
        githubUrl: "",
        courseCode: "",
      });
      setSelectedPrizeIds([]);
      setSponsorFilter("");
    }
  }, [editingTeam, teamPrizeIdsByTeamId]);

  useEffect(() => {
    setCsvImportPlan(null);
    setCsvImportNotice(null);
    setCreatedTeamCheckpoint(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, [editingTeam, eventId, panelMode]);

  useEffect(() => {
    if (!editingTeam) return;
    setSelectedPrizeIds(
      teamPrizeIdsByTeamId?.get(String(editingTeam._id)) || [],
    );
  }, [editingTeam, teamPrizeIdsByTeamId]);

  useEffect(() => {
    if (!isHackathon) return;
    const allowedIds = new Set(
      eligiblePrizes.map((prize: any) => String(prize._id)),
    );
    setSelectedPrizeIds((prev) => prev.filter((id) => allowedIds.has(id)));
  }, [isHackathon, eligiblePrizes]);

  const resetCsvImport = () => {
    setCsvImportPlan(null);
    setCsvImportNotice(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const resolvePrizeIdsForImport = (row: ParsedTeamCsvRow) => {
    if (!isHackathon || row.prizeNames.length === 0) {
      return [] as Id<"prizes">[];
    }

    const prizeIds: Id<"prizes">[] = [];
    const seen = new Set<string>();

    for (const prizeName of row.prizeNames) {
      const key = normalizeLookupKey(prizeName);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const matches = prizeLookup.get(key) || [];
      if (matches.length === 0) {
        throw new Error(
          `Row ${row.rowNumber}: prize "${prizeName}" does not exist for this event.`,
        );
      }
      if (matches.length > 1) {
        throw new Error(
          `Row ${row.rowNumber}: prize "${prizeName}" matches multiple event prizes. Rename the prize before importing.`,
        );
      }

      const prize = matches[0];
      if (prize.isActive === false) {
        throw new Error(
          `Row ${row.rowNumber}: prize "${prize.name}" is inactive.`,
        );
      }
      if (
        (prize.type === "track" || prize.type === "track_sponsor") &&
        prize.track &&
        prize.track !== row.track
      ) {
        throw new Error(
          `Row ${row.rowNumber}: prize "${prize.name}" only accepts teams in the "${prize.track}" track.`,
        );
      }

      prizeIds.push(prize._id as Id<"prizes">);
    }

    return prizeIds;
  };

  const handleDownloadTemplate = () => {
    const csvContent = createTeamCsvTemplate(
      isDemoDay ? "demo_day" : isCodeAndTell ? "code_and_tell" : "hackathon",
      isHackathon && (eventPrizes?.length || 0) > 0,
    );
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = isDemoDay
      ? "demo-day-team-template.csv"
      : isCodeAndTell
        ? "code-and-tell-project-template.csv"
        : "hackathon-team-template.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCsvFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    // Clear the input so choosing the same file again still triggers a read.
    event.target.value = "";
    if (!file) return;

    try {
      const parsedRows = parseTeamCsv(
        await file.text(),
        isDemoDay ? "demo_day" : isCodeAndTell ? "code_and_tell" : "hackathon",
      );
      const preparedRows = parsedRows.map((row) => ({
        ...row,
        prizeIds: resolvePrizeIdsForImport(row),
      }));

      setCsvImportPlan({
        fileName: file.name,
        rows: preparedRows,
      });
      setCsvImportNotice({
        tone: "neutral",
        summary: `${preparedRows.length} ${entityLabel.toLowerCase()}${preparedRows.length === 1 ? "" : "s"} ready to import from ${file.name}.`,
        details: [],
      });
    } catch (error: any) {
      const details = errorMessage(error, "Failed to read CSV")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      setCsvImportPlan(null);
      setCsvImportNotice({
        tone: "error",
        summary: "CSV file has errors. Fix the rows below and try again.",
        details,
      });
      toast.error("CSV file has errors.");
    }
  };

  const handleImportCsv = async () => {
    if (!csvImportPlan) return;

    setImportingCsv(true);
    const failures: string[] = [];
    const partialFailures: string[] = [];
    const failedRows: PreparedTeamCsvRow[] = [];
    let importedCount = 0;
    const label = entityLabel.toLowerCase();

    try {
      for (const row of csvImportPlan.rows) {
        let teamId = row.createdTeamId;
        if (!teamId) {
          try {
            teamId = (await onSubmit({
              eventId,
              name: row.name,
              description: row.description,
              members: row.members,
              entrantEmails: row.entrantEmails,
              projectUrl: row.projectUrl || undefined,
              githubUrl: row.githubUrl || undefined,
              ...(isDemoDay
                ? { courseCode: row.courseCode || undefined }
                : isHackathon
                  ? {
                      track: row.track || undefined,
                    }
                  : {}),
            })) as Id<"teams">;
          } catch (error: any) {
            failures.push(
              `Row ${row.rowNumber} (${row.name}): ${errorMessage(error, `Failed to create ${label}`)}`,
            );
            failedRows.push(row);
            continue;
          }
        }

        if (isHackathon && row.prizeIds.length > 0) {
          try {
            await setTeamPrizeSubmissionsAdmin({
              eventId,
              teamId,
              prizeIds: row.prizeIds,
            });
          } catch (error: any) {
            partialFailures.push(
              `Row ${row.rowNumber} (${row.name}): ${errorMessage(error, "Failed to save prize entries")}`,
            );
            failedRows.push({ ...row, createdTeamId: teamId });
            continue;
          }
        }

        importedCount += 1;
      }

      const failedCount = failures.length + partialFailures.length;
      setCsvImportPlan(
        failedCount === 0
          ? null
          : {
              fileName: csvImportPlan.fileName,
              rows: failedRows,
            },
      );
      if (failedCount === 0 && fileInputRef.current) {
        fileInputRef.current.value = "";
      }

      const plural = (n: number) => `${n} ${label}${n === 1 ? "" : "s"}`;
      setCsvImportNotice({
        tone: failedCount === 0 ? "success" : "error",
        summary:
          failedCount === 0
            ? `Imported ${plural(importedCount)} from ${csvImportPlan.fileName}.`
            : `Imported ${importedCount} of ${plural(csvImportPlan.rows.length)} from ${csvImportPlan.fileName}.`,
        details: failures,
        partialDetails: partialFailures,
      });

      if (failedCount === 0) {
        toast.success(`Imported ${plural(importedCount)}.`);
      } else {
        toast.error(
          `Imported ${plural(importedCount)}. ${failedCount} row${failedCount === 1 ? "" : "s"} need attention.`,
        );
      }
    } finally {
      setImportingCsv(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const name = formData.name.trim();
      const members = formData.members
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean);
      const entrantEmails = formData.entrantEmails
        .split(/[;,]/)
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean);
      const projectUrl = formData.projectUrl.trim();
      const githubUrl = formData.githubUrl.trim();

      if (!name) {
        toast.error(`${entityLabel} name is required.`);
        setSubmitting(false);
        return;
      }

      if (isCodeAndTell && entrantEmails.length === 0) {
        toast.error("At least one entrant email is required.");
        setSubmitting(false);
        return;
      }

      if (isDemoDay && !formData.courseCode) {
        toast.error("Please select a course.");
        setSubmitting(false);
        return;
      }

      if (isHackathon && !formData.track) {
        toast.error("Please select a track.");
        setSubmitting(false);
        return;
      }

      if (projectUrl && !projectUrl.startsWith("https://")) {
        toast.error("Project URL must start with https://");
        setSubmitting(false);
        return;
      }
      if (githubUrl && !githubUrl.startsWith("https://github.com/")) {
        toast.error("GitHub URL must start with https://github.com/");
        setSubmitting(false);
        return;
      }

      let teamId: Id<"teams">;
      if (editingTeam && onSubmitEdit) {
        await onSubmitEdit({
          teamId: editingTeam._id,
          name,
          description: formData.description.trim(),
          members,
          entrantEmails,
          projectUrl: projectUrl || undefined,
          githubUrl: githubUrl || undefined,
          ...(isDemoDay
            ? { courseCode: formData.courseCode || undefined }
            : isHackathon
              ? {
                  track: formData.track || undefined,
                }
              : {}),
        });
        teamId = editingTeam._id;
        if (isHackathon) {
          await setTeamPrizeSubmissionsAdmin({
            eventId,
            teamId,
            prizeIds: selectedPrizeIds as Id<"prizes">[],
          });
        }
        toast.success(`${entityLabel} updated.`);
      } else {
        if (createdTeamCheckpoint) {
          // The team already exists from the previous attempt; only prizes are retried.
          teamId = createdTeamCheckpoint.teamId;
        } else {
          teamId = await onSubmit({
            eventId,
            name,
            description: formData.description.trim(),
            members,
            entrantEmails,
            projectUrl: projectUrl || undefined,
            githubUrl: githubUrl || undefined,
            ...(isDemoDay
              ? { courseCode: formData.courseCode || undefined }
              : isHackathon
                ? {
                    track: formData.track || undefined,
                  }
                : {}),
          });
        }
        if (isHackathon) {
          try {
            await setTeamPrizeSubmissionsAdmin({
              eventId,
              teamId,
              prizeIds: selectedPrizeIds as Id<"prizes">[],
            });
          } catch (error: any) {
            setCreatedTeamCheckpoint({
              teamId,
              prizeError: errorMessage(error, "Prize entries weren't saved."),
            });
            return;
          }
        }
        setCreatedTeamCheckpoint(null);
        toast.success(`${entityLabel} added.`);
      }
      onClose();
    } catch (error: any) {
      toast.error(
        errorMessage(error, `Failed to save ${entityLabel.toLowerCase()}`),
      );
    } finally {
      setSubmitting(false);
    }
  };


  const entityNoun = entityLabel.toLowerCase();
  const csvRowCount = csvImportPlan?.rows.length ?? 0;
  const importButtonLabel = !csvImportPlan
    ? ""
    : csvImportPlan.rows.every((row) => row.createdTeamId)
      ? "Retry prize entries"
      : csvImportPlan.rows.some((row) => row.createdTeamId)
        ? `Retry ${csvRowCount} row${csvRowCount === 1 ? "" : "s"}`
        : `Import ${csvRowCount} ${entityNoun}${csvRowCount === 1 ? "" : "s"}`;
  const title = editingTeam
    ? `Edit ${editingTeam.name || entityNoun}`
    : isBulkImportMode
      ? `Import ${entityNoun}s`
      : `Add ${entityNoun}`;
  const setField = (field: keyof typeof formData) => (
    event: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >,
  ) => setFormData({ ...formData, [field]: event.target.value });

  const urlFields = (
    <>
      <Field label="Project URL" optional>
        <input
          type="url"
          value={formData.projectUrl}
          onChange={setField("projectUrl")}
          className={inputClass}
          placeholder="https://example.com/project"
        />
      </Field>
      <Field label="GitHub URL" optional>
        <input
          type="url"
          value={formData.githubUrl}
          onChange={setField("githubUrl")}
          className={inputClass}
          placeholder="https://github.com/team/project"
        />
      </Field>
    </>
  );

  const prizeListMessage = prizesLoading
    ? "Loading prizes…"
    : (eventPrizes?.length || 0) === 0
      ? "This event has no prizes."
      : eligiblePrizes.length === 0
        ? "Select a track to see its prizes."
        : filteredPrizes.length === 0
          ? "No prizes from this sponsor."
          : null;

  const prizeEntries = (
    <fieldset className="admin-team-fieldset">
      <legend>Prize entries</legend>
      <div className="grid gap-3">
        {sponsorOptions.length > 0 && (
          <Field label="Sponsor">
            <select
              value={sponsorFilter}
              onChange={(e) => setSponsorFilter(e.target.value)}
              className={inputClass}
            >
              <option value="">All sponsors</option>
              {sponsorOptions.map((sponsorName) => (
                <option key={sponsorName} value={sponsorName}>
                  {sponsorName}
                </option>
              ))}
            </select>
          </Field>
        )}
        <ul className="admin-prize-list">
          {prizeListMessage && (
            <li className="admin-prize-empty">{prizeListMessage}</li>
          )}
          {!prizesLoading &&
            filteredPrizes.map((prize: any) => {
              const automatic = isAutomaticPrize(prize);
              const checked =
                automatic || selectedPrizeIds.includes(String(prize._id));
              return (
                <li key={prize._id} data-checked={checked || undefined}>
                  <Checkbox
                    checked={checked}
                    disabled={automatic}
                    onChange={(nextChecked) => {
                      const id = String(prize._id);
                      setSelectedPrizeIds((prev) =>
                        nextChecked
                          ? prev.includes(id)
                            ? prev
                            : [...prev, id]
                          : prev.filter((value) => value !== id),
                      );
                    }}
                    label={
                      <>
                        {prize.name}
                        {automatic && <Badge tone="info">Automatic</Badge>}
                      </>
                    }
                    hint={prizeTypeLabel(prize)}
                  />
                </li>
              );
            })}
        </ul>
        <p className="admin-field-hint">
          Automatic entries for the {entityNoun}&apos;s track are already
          checked. Select any other prizes it is entering.
        </p>
      </div>
    </fieldset>
  );

  const csvImport = (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <p className="admin-subtle">
          {isDemoDay
            ? "Required columns: name, courseCode. Optional: description, members, projectUrl, githubUrl."
            : isCodeAndTell
              ? "Required columns: name, entrantEmails. Optional: description, members, projectUrl, githubUrl."
              : "Required columns: name, track. Optional: description, members, projectUrl, githubUrl, prizes."}
        </p>
        <p className="admin-subtle">
          {isDemoDay
            ? "Separate members with semicolons, or use member1, member2, … columns."
            : isCodeAndTell
              ? "Separate entrant emails with semicolons or commas."
              : "Separate members and prizes with semicolons, or use member1, member2, … columns. Prize names must match this event's prizes exactly."}
        </p>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        aria-label="Team CSV file"
        onChange={handleCsvFileChange}
        className="hidden"
      />
      <div className="admin-row">
        <Button
          icon="upload"
          onClick={() => fileInputRef.current?.click()}
          disabled={importingCsv || (isHackathon && !!prizesLoading)}
        >
          {csvImportPlan ? "Choose a different file" : "Choose CSV file"}
        </Button>
        <Button variant="ghost" icon="download" onClick={handleDownloadTemplate}>
          Download template
        </Button>
      </div>
      {!!prizesLoading && isHackathon && (
        <p className="admin-subtle">
          Loading prizes. You can import once they&apos;re ready.
        </p>
      )}
      {csvImportNotice && (
        <Notice
          live
          tone={
            csvImportNotice.tone === "error"
              ? "danger"
              : csvImportNotice.tone === "success"
                ? "success"
                : "info"
          }
          title={csvImportNotice.summary}
        >
          {(csvImportNotice.details.length > 0 ||
            (csvImportNotice.partialDetails?.length ?? 0) > 0) && (
            <>
              {csvImportNotice.details.length > 0 && (
                <ImportDetailGroup
                  title={`Not created (${csvImportNotice.details.length})`}
                  details={csvImportNotice.details}
                />
              )}
              {(csvImportNotice.partialDetails?.length ?? 0) > 0 && (
                <ImportDetailGroup
                  title={`Created, but prizes not saved (${csvImportNotice.partialDetails!.length})`}
                  hint={`These ${entityNoun}s exist. Retrying only saves their prize entries.`}
                  details={csvImportNotice.partialDetails!}
                />
              )}
            </>
          )}
        </Notice>
      )}
      {csvImportPlan && (
        <div className="admin-row">
          <Button
            variant="primary"
            onClick={handleImportCsv}
            disabled={isHackathon && !!prizesLoading}
            busy={importingCsv}
            busyLabel="Importing…"
          >
            {importButtonLabel}
          </Button>
          <Button variant="ghost" onClick={resetCsvImport} disabled={importingCsv}>
            Clear
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <Section
      title={title}
      headingLevel={3}
      actions={
        <Button variant="ghost" iconOnly icon="close" aria-label="Close" onClick={onClose} />
      }
    >
      {isBulkImportMode ? (
        isHackathon ? (
          <div className="grid gap-5">
            <Segmented
              label="Import source"
              value={importSource}
              onChange={setImportSource}
              options={[
                { value: "devpost", label: "Devpost export" },
                { value: "csv", label: "CSV file" },
              ]}
            />
            {/* Both stay mounted so switching keeps a loaded file. */}
            <div hidden={importSource !== "devpost"}>
              {prizesLoading ? (
                <p className="admin-subtle">Loading prizes…</p>
              ) : (
                <DevpostImport
                  eventId={eventId}
                  tracks={tracks || []}
                  prizes={eventPrizes || []}
                  existingTeams={existingTeams || []}
                />
              )}
            </div>
            <div hidden={importSource !== "csv"}>{csvImport}</div>
          </div>
        ) : (
          csvImport
        )
      ) : (
        <form onSubmit={handleSubmit} className="grid gap-5">
          <Field label={`${entityLabel} name`}>
            <input
              type="text"
              required
              value={formData.name}
              onChange={setField("name")}
              className={inputClass}
              placeholder="Code Crusaders"
            />
          </Field>
          <Field label="Description" optional>
            <textarea
              value={formData.description}
              onChange={setField("description")}
              rows={3}
              className={inputClass}
              placeholder="AI-powered study assistant"
            />
          </Field>
          <Field label="Members" hint="Separate names with commas." optional>
            <input
              type="text"
              value={formData.members}
              onChange={setField("members")}
              className={inputClass}
              placeholder="Alice Smith, Bob Johnson, Carol Lee"
            />
          </Field>
          {isCodeAndTell && (
            <Field
              label="Entrant emails"
              hint="Separate with commas. People with these emails can vote but can't rank this project."
            >
              <input
                type="text"
                required
                value={formData.entrantEmails}
                onChange={setField("entrantEmails")}
                className={inputClass}
                placeholder="alice@example.com, bob@example.com"
              />
            </Field>
          )}
          {isDemoDay && (
            <Field label="Course">
              <select
                required
                value={formData.courseCode}
                onChange={setField("courseCode")}
                className={inputClass}
              >
                <option value="">Select a course…</option>
                {(courseCodes || []).map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {isHackathon && (
            <Field label="Track">
              <select
                required
                value={formData.track}
                onChange={setField("track")}
                className={inputClass}
              >
                <option value="">Select a track…</option>
                {(tracks || []).map((trackOption) => (
                  <option key={trackOption} value={trackOption}>
                    {trackOption}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {urlFields}
          {isHackathon && prizeEntries}
          {createdTeamCheckpoint && !editingTeam && (
            <Notice
              tone="danger"
              title={`${entityLabel} created, but prizes not saved`}
              actions={
                <Button
                  size="sm"
                  onClick={() => {
                    setCreatedTeamCheckpoint(null);
                    onClose();
                  }}
                >
                  Close without prizes
                </Button>
              }
            >
              {createdTeamCheckpoint.prizeError} The {entityNoun} already
              exists; saving again only updates its prize entries.
            </Notice>
          )}
          <div className="admin-row">
            <Button
              type="submit"
              variant="primary"
              busy={submitting}
              busyLabel="Saving…"
            >
              {editingTeam
                ? "Save changes"
                : createdTeamCheckpoint
                  ? "Retry prize entries"
                  : `Add ${entityNoun}`}
            </Button>
            <Button variant="ghost" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}
