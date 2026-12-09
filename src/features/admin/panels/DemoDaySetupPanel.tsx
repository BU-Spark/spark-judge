import { useAction, useMutation } from "convex/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { errorMessage } from "../../../lib/operationOutcome";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { formatDateTime } from "../../../lib/utils";
import {
  Badge,
  Button,
  Checkbox,
  Field,
  Notice,
  Section,
  Stats,
  inputClass,
} from "../ui";
import "./DemoDaySetupPanel.css";

type ImportPreview = {
  success: boolean;
  configured: boolean;
  source: "airtable" | "csv";
  error?: string;
  summary: {
    createCount: number;
    updateCount: number;
    unchangedCount: number;
    skipCount: number;
    totalRows: number;
  };
  courseCodes: string[];
  duplicateNames: string[];
  creates: PreviewItem[];
  updates: PreviewItem[];
  unchanged: PreviewItem[];
  skipped: Array<{ projectInstance: string; reason: string }>;
};

type PreviewItem = {
  action: "create" | "update" | "unchanged";
  teamId?: Id<"teams">;
  projectInstance: string;
  name: string;
  courseCode?: string;
  memberCount: number;
  changes: string[];
};

type BoardPreview = {
  success: boolean;
  summary: {
    matchedCount: number;
    unmatchedCount: number;
    invalidCount: number;
    duplicateCount: number;
  };
  matched: Array<{
    teamId: Id<"teams">;
    teamName: string;
    matchKey: string;
    projectInstance?: string;
    projectName?: string;
    signName?: string;
    fullSignName?: string;
    courseCode?: string;
    courseName?: string;
    time?: string;
    round: number;
    boardNumber: string;
    previousRound?: number;
    previousBoardNumber?: string;
  }>;
  unmatched: BoardUnmatchedRow[];
  invalidRows: Array<{
    rowNumber: number;
    projectInstance?: string;
    reason: string;
  }>;
  duplicateProjectInstances: string[];
};

type BoardUnmatchedRow = {
  matchKey: string;
  projectInstance?: string;
  projectName?: string;
  signName?: string;
  fullSignName?: string;
  courseCode?: string;
  courseName?: string;
  time?: string;
  round: number;
  boardNumber: string;
  reason: string;
};

type TeamOption = {
  _id: Id<"teams">;
  name: string;
  courseCode?: string;
  demoDayProjectInstance?: string;
  demoDayRound?: number;
  demoDayBoardNumber?: string;
};

function readFileText(file: File | undefined) {
  if (!file) return Promise.resolve("");
  return file.text();
}

function normalizeMatchText(value: string | undefined) {
  return (value || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCourseCode(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

function getBoardRowTitle(row: BoardUnmatchedRow) {
  return (
    row.projectName ||
    row.signName ||
    row.fullSignName ||
    row.projectInstance ||
    row.matchKey
  );
}

function getBoardRowMeta(row: BoardUnmatchedRow) {
  return [
    row.courseCode,
    row.courseName,
    `Round ${row.round}`,
    `Board ${row.boardNumber}`,
    row.time,
  ]
    .filter(Boolean)
    .join(" · ");
}

function scoreTeamForBoardRow(row: BoardUnmatchedRow, team: TeamOption) {
  let score = 0;
  const rowNames = [
    row.projectInstance,
    row.projectName,
    row.signName,
    row.fullSignName,
  ]
    .map(normalizeMatchText)
    .filter(Boolean);
  const teamNames = [team.demoDayProjectInstance, team.name]
    .map(normalizeMatchText)
    .filter(Boolean);

  if (row.courseCode && team.courseCode === row.courseCode) score += 8;
  for (const rowName of rowNames) {
    for (const teamName of teamNames) {
      if (rowName === teamName) score += 20;
      else if (rowName.includes(teamName) || teamName.includes(rowName)) {
        score += 10;
      }
    }
  }
  return score;
}

function PreviewList({
  title,
  items,
}: {
  title: string;
  items: PreviewItem[];
}) {
  if (items.length === 0) return null;
  return (
    <div className="admin-setup-group">
      <h4 className="admin-setup-subhead">
        {title}
        <span className="admin-count">{items.length}</span>
      </h4>
      <ul className="admin-setup-list">
        {items.slice(0, 5).map((item) => (
          <li key={`${item.action}-${item.projectInstance}`}>
            <div className="admin-row">
              <span className="admin-setup-title">{item.name}</span>
              {item.courseCode && <Badge>{item.courseCode}</Badge>}
              <span className="admin-setup-meta">
                {item.memberCount} member{item.memberCount === 1 ? "" : "s"}
              </span>
            </div>
            <p className="admin-setup-meta mt-1">
              {item.projectInstance}
              {item.changes.length > 0 ? ` · ${item.changes.join(", ")}` : ""}
            </p>
          </li>
        ))}
      </ul>
      {items.length > 5 && (
        <p className="admin-setup-meta">{items.length - 5} more not shown</p>
      )}
    </div>
  );
}

function CsvFileRow({
  label,
  fileName,
  optional,
  onFile,
}: {
  label: string;
  fileName: string;
  optional?: boolean;
  onFile: (file: File | undefined) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="admin-setup-title">
          {label}
          {optional && <span className="admin-field-optional"> Optional</span>}
        </p>
        <p className="admin-setup-meta truncate">
          {fileName || "No file chosen"}
        </p>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => onFile(e.target.files?.[0])}
      />
      <Button
        size="sm"
        icon="upload"
        aria-label={`Choose file for ${label}`}
        onClick={() => inputRef.current?.click()}
      >
        Choose file
      </Button>
    </li>
  );
}

function TeamMatchPicker({
  row,
  teams,
  selectedTeamId,
  query,
  onQueryChange,
  onSelect,
}: {
  row: BoardUnmatchedRow;
  teams: TeamOption[];
  selectedTeamId?: Id<"teams">;
  query: string;
  onQueryChange: (value: string) => void;
  onSelect: (teamId: Id<"teams"> | "") => void;
}) {
  const selectedTeam = teams.find((team) => team._id === selectedTeamId);
  const candidates = useMemo(() => {
    const search = normalizeMatchText(query);
    return teams
      .map((team) => ({
        team,
        score: scoreTeamForBoardRow(row, team),
        searchText: normalizeMatchText(
          [
            team.name,
            team.courseCode,
            team.demoDayProjectInstance,
            team.demoDayBoardNumber,
          ]
            .filter(Boolean)
            .join(" "),
        ),
      }))
      .filter(
        (item) =>
          !search ||
          item.searchText.includes(search) ||
          normalizeMatchText(getBoardRowTitle(row)).includes(search),
      )
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.team.name.localeCompare(b.team.name);
      })
      .slice(0, 6);
  }, [query, row, teams]);

  return (
    <div className="admin-setup-group">
      <Field label="Match to a project">
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          className={inputClass}
          placeholder="Search projects"
        />
      </Field>
      {candidates.length === 0 ? (
        <p className="admin-subtle">No projects match that search.</p>
      ) : (
        <ul className="admin-setup-options">
          {candidates.map(({ team, score }) => {
            const selected = team._id === selectedTeamId;
            return (
              <li key={team._id}>
                <button
                  type="button"
                  className="admin-setup-option"
                  aria-pressed={selected}
                  onClick={() => onSelect(team._id)}
                >
                  <span className="min-w-0">
                    <span className="admin-setup-title block truncate">
                      {team.name}
                    </span>
                    <span className="admin-setup-meta block truncate">
                      {[
                        team.courseCode,
                        team.demoDayProjectInstance,
                        team.demoDayRound && team.demoDayBoardNumber
                          ? `now round ${team.demoDayRound}, board ${team.demoDayBoardNumber}`
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {selected ? (
                    <Badge tone="success">Selected</Badge>
                  ) : score > 0 ? (
                    <Badge tone="info">Suggested</Badge>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {selectedTeam && (
        <div className="admin-row">
          <span className="admin-subtle">Matched to {selectedTeam.name}</span>
          <Button size="sm" variant="ghost" onClick={() => onSelect("")}>
            Clear match
          </Button>
        </div>
      )}
    </div>
  );
}

export function DemoDaySetupPanel({
  eventId,
  event,
  onDownloadQrCodes,
  isGeneratingQr,
}: {
  eventId: Id<"events">;
  event: any;
  onDownloadQrCodes: () => void;
  isGeneratingQr: boolean;
}) {
  const listSemesters = useAction(api.demoDayImport.listDemoDayImportSemesters);
  const previewImport = useAction(api.demoDayImport.previewDemoDayImport);
  const applyImport = useAction(api.demoDayImport.applyDemoDayImport);
  const previewBoardCsv = useAction(
    api.demoDayImport.previewBoardAssignmentCsv,
  );
  const applyBoardCsv = useAction(api.demoDayImport.applyBoardAssignmentCsv);
  const updateEventCourseCodes = useMutation(api.events.updateEventCourseCodes);

  const [loadingSemesters, setLoadingSemesters] = useState(false);
  const [semesterStatus, setSemesterStatus] = useState<{
    configured: boolean;
    semesters: string[];
    error?: string;
  } | null>(null);
  const [semester, setSemester] = useState("");
  const [assignmentsCsv, setAssignmentsCsv] = useState("");
  const [projectInstancesCsv, setProjectInstancesCsv] = useState("");
  const [projectsCsv, setProjectsCsv] = useState("");
  const [assignmentsFileName, setAssignmentsFileName] = useState("");
  const [projectInstancesFileName, setProjectInstancesFileName] = useState("");
  const [projectsFileName, setProjectsFileName] = useState("");
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(
    null,
  );
  const [importBusy, setImportBusy] = useState<"preview" | "apply" | null>(
    null,
  );
  const [courseInput, setCourseInput] = useState("");
  const [courseBusy, setCourseBusy] = useState(false);

  const [boardCsv, setBoardCsv] = useState("");
  const [boardFileName, setBoardFileName] = useState("");
  const [boardPreview, setBoardPreview] = useState<BoardPreview | null>(null);
  const [boardBusy, setBoardBusy] = useState<"preview" | "apply" | null>(
    null,
  );
  const [manualBoardMatches, setManualBoardMatches] = useState<
    Record<string, Id<"teams"> | "">
  >({});
  const [createBoardTeams, setCreateBoardTeams] = useState<
    Record<string, boolean>
  >({});
  const [boardMatchSearch, setBoardMatchSearch] = useState<
    Record<string, string>
  >({});

  const visibleTeams = useMemo(
    () => (event.teams || []).filter((team: any) => !team.hidden),
    [event.teams],
  );
  const teamOptions = useMemo(
    () =>
      visibleTeams
        .map((team: any) => ({
          _id: team._id as Id<"teams">,
          name: team.name as string,
          courseCode: team.courseCode as string | undefined,
          demoDayProjectInstance: team.demoDayProjectInstance as
            | string
            | undefined,
          demoDayRound: team.demoDayRound as number | undefined,
          demoDayBoardNumber: team.demoDayBoardNumber as string | undefined,
        }))
        .sort((a: TeamOption, b: TeamOption) => {
          const courseCompare = (a.courseCode || "").localeCompare(
            b.courseCode || "",
          );
          return courseCompare || a.name.localeCompare(b.name);
        }),
    [visibleTeams],
  );
  const missingCourseCount = visibleTeams.filter(
    (team: any) => !team.courseCode,
  ).length;
  const missingBoardCount = visibleTeams.filter(
    (team: any) => !team.demoDayRound || !team.demoDayBoardNumber,
  ).length;
  const configuredCourseCodes = useMemo(
    () =>
      ((event.courseCodes || []) as string[])
        .map(normalizeCourseCode)
        .filter(Boolean),
    [event.courseCodes],
  );
  const detectedCourseCodes = useMemo(() => {
    const codes = new Set<string>();
    for (const team of visibleTeams) {
      const code = normalizeCourseCode(team.courseCode || "");
      if (code) codes.add(code);
    }
    for (const code of importPreview?.courseCodes || []) {
      const normalized = normalizeCourseCode(code);
      if (normalized) codes.add(normalized);
    }
    for (const row of boardPreview?.matched || []) {
      const code = normalizeCourseCode(row.courseCode || "");
      if (code) codes.add(code);
    }
    for (const row of boardPreview?.unmatched || []) {
      const code = normalizeCourseCode(row.courseCode || "");
      if (code) codes.add(code);
    }
    return Array.from(codes).sort();
  }, [boardPreview, importPreview, visibleTeams]);
  const missingDetectedCourseCodes = detectedCourseCodes.filter(
    (code) => !configuredCourseCodes.includes(code),
  );
  const teamCountByCourse = useMemo(() => {
    const counts = new Map<string, number>();
    for (const team of visibleTeams) {
      const code = normalizeCourseCode(team.courseCode || "");
      if (!code) continue;
      counts.set(code, (counts.get(code) || 0) + 1);
    }
    return counts;
  }, [visibleTeams]);
  const hasCsvPair = !!assignmentsCsv && !!projectsCsv;
  const canPreviewImport =
    !!semester.trim() && (!!semesterStatus?.configured || hasCsvPair);
  const manualMatchesPayload = () =>
    Object.entries(manualBoardMatches)
      .filter((entry): entry is [string, Id<"teams">] => !!entry[1])
      .map(([matchKey, teamId]) => ({ matchKey, teamId }));
  const createTeamsPayload = () =>
    Object.entries(createBoardTeams)
      .filter(([, shouldCreate]) => shouldCreate)
      .map(([matchKey]) => ({ matchKey }));
  const unresolvedBoardRows = boardPreview
    ? boardPreview.unmatched
        .filter((row) => !manualBoardMatches[row.matchKey])
        .filter((row) => !createBoardTeams[row.matchKey])
    : [];
  const resolvedManualCount = boardPreview
    ? boardPreview.unmatched.length - unresolvedBoardRows.length
    : 0;
  const canApplyBoards =
    !!boardPreview &&
    !!boardCsv &&
    boardPreview.summary.invalidCount === 0 &&
    boardPreview.summary.duplicateCount === 0 &&
    unresolvedBoardRows.length === 0;

  const loadSemesters = async () => {
    setLoadingSemesters(true);
    try {
      const result = await listSemesters({});
      setSemesterStatus(result);
      if (!semester && result.semesters.length > 0) {
        setSemester(result.semesters[result.semesters.length - 1]);
      }
    } catch (error: any) {
      setSemesterStatus({
        configured: false,
        semesters: [],
        error: errorMessage(error, "Failed to load Airtable semesters."),
      });
    } finally {
      setLoadingSemesters(false);
    }
  };

  useEffect(() => {
    void loadSemesters();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const importArgs = () => ({
    eventId,
    semester: semester.trim(),
    ...(hasCsvPair
      ? {
          assignmentsCsv,
          ...(projectInstancesCsv ? { projectInstancesCsv } : {}),
          projectsCsv,
        }
      : {}),
  });

  const saveCourseCodes = async (
    courseCodes: string[],
    successMessage: string,
  ) => {
    const normalized = Array.from(
      new Set(courseCodes.map(normalizeCourseCode).filter(Boolean)),
    );
    setCourseBusy(true);
    try {
      await updateEventCourseCodes({ eventId, courseCodes: normalized });
      toast.success(successMessage);
      setCourseInput("");
    } catch (error: any) {
      toast.error(errorMessage(error, "Could not update course codes."));
    } finally {
      setCourseBusy(false);
    }
  };

  const handleAddCourseCode = async () => {
    const code = normalizeCourseCode(courseInput);
    if (!code) {
      toast.error("Enter a course code.");
      return;
    }
    if (configuredCourseCodes.includes(code)) {
      toast.error(`${code} is already configured.`);
      return;
    }
    await saveCourseCodes(
      [...configuredCourseCodes, code],
      `Added ${code} to this event.`,
    );
  };

  const handleRemoveCourseCode = async (code: string) => {
    await saveCourseCodes(
      configuredCourseCodes.filter((existing) => existing !== code),
      `Removed ${code} from this event.`,
    );
  };

  const handleSyncDetectedCourses = async () => {
    if (missingDetectedCourseCodes.length === 0) {
      toast.info("All detected courses are already configured.");
      return;
    }
    await saveCourseCodes(
      [...configuredCourseCodes, ...missingDetectedCourseCodes],
      `Added ${missingDetectedCourseCodes.length} detected course${
        missingDetectedCourseCodes.length === 1 ? "" : "s"
      }.`,
    );
  };

  const handlePreviewImport = async () => {
    if (!canPreviewImport) {
      toast.error(
        "Choose a semester and connect Airtable or upload both CSVs.",
      );
      return;
    }

    setImportBusy("preview");
    try {
      const result = (await previewImport(importArgs())) as ImportPreview;
      setImportPreview(result);
      if (!result.success) {
        toast.error(result.error || "Import preview failed.");
      } else {
        toast.success("Import preview ready.");
      }
    } catch (error: any) {
      toast.error(errorMessage(error, "Import preview failed."));
    } finally {
      setImportBusy(null);
    }
  };

  const handleApplyImport = async () => {
    if (!importPreview?.success) return;

    setImportBusy("apply");
    try {
      const result = (await applyImport(importArgs())) as ImportPreview;
      setImportPreview(result);
      if (!result.success) {
        toast.error(result.error || "Import failed.");
      } else {
        toast.success(
          `Imported ${result.summary.createCount} new and updated ${result.summary.updateCount}.`,
        );
      }
    } catch (error: any) {
      toast.error(errorMessage(error, "Import failed."));
    } finally {
      setImportBusy(null);
    }
  };

  const handlePreviewBoardCsv = async () => {
    if (!boardCsv) {
      toast.error("Upload a board assignment CSV first.");
      return;
    }

    setBoardBusy("preview");
    try {
      const result = (await previewBoardCsv({
        eventId,
        csv: boardCsv,
        manualMatches: manualMatchesPayload(),
      })) as BoardPreview;
      setBoardPreview(result);
      if (result.success) {
        toast.success("Board preview ready.");
      } else {
        toast.error("Board CSV needs attention before applying.");
      }
    } catch (error: any) {
      toast.error(errorMessage(error, "Board preview failed."));
    } finally {
      setBoardBusy(null);
    }
  };

  const handleApplyBoardCsv = async () => {
    if (!canApplyBoards || !boardCsv) return;

    setBoardBusy("apply");
    try {
      const result = (await applyBoardCsv({
        eventId,
        csv: boardCsv,
        manualMatches: manualMatchesPayload(),
        createTeams: createTeamsPayload(),
      })) as BoardPreview;
      setBoardPreview(result);
      if (result.success) {
        toast.success(
          `Updated ${result.summary.matchedCount} board assignments.`,
        );
      } else {
        toast.error("Board assignments were not applied.");
      }
    } catch (error: any) {
      toast.error(errorMessage(error, "Board assignment import failed."));
    } finally {
      setBoardBusy(null);
    }
  };


  const semesterHint = semesterStatus?.configured
    ? "Loaded from Airtable."
    : semesterStatus
      ? "Airtable isn't connected. Type the semester and upload the CSV files below."
      : loadingSemesters
        ? "Checking Airtable…"
        : undefined;

  return (
    <div className="admin-stack">
      <Stats
        items={[
          { label: "Projects", value: visibleTeams.length },
          { label: "Missing course", value: missingCourseCount },
          { label: "Missing board", value: missingBoardCount },
        ]}
      />

      <Section
        headingLevel={3}
        title="Import projects"
        description="Pull a semester's projects from Airtable. Without Airtable, upload Assignments.csv and Projects.csv instead."
        actions={
          <Button
            size="sm"
            variant="ghost"
            icon="refresh"
            busy={loadingSemesters}
            busyLabel="Refreshing…"
            onClick={() => void loadSemesters()}
          >
            Refresh semesters
          </Button>
        }
      >
        <div className="admin-stack">
          {semesterStatus?.error && (
            <Notice tone="warning" title="Airtable isn't available">
              {semesterStatus.error}
            </Notice>
          )}

          <Field label="Semester" hint={semesterHint} className="max-w-sm">
            {semesterStatus?.semesters.length ? (
              <select
                value={semester}
                onChange={(e) => {
                  setSemester(e.target.value);
                  setImportPreview(null);
                }}
                className={inputClass}
              >
                {semesterStatus.semesters.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={semester}
                onChange={(e) => {
                  setSemester(e.target.value);
                  setImportPreview(null);
                }}
                className={inputClass}
                placeholder="Fall 2026"
              />
            )}
          </Field>

          <div className="admin-setup-group">
            <h4 className="admin-setup-subhead">CSV upload</h4>
            <p className="admin-subtle">
              Only needed without Airtable. Add Project Instances.csv to keep
              instance details.
            </p>
            <ul className="admin-setup-list">
              <CsvFileRow
                label="Assignments.csv"
                fileName={assignmentsFileName}
                onFile={async (file) => {
                  setAssignmentsFileName(file?.name || "");
                  setAssignmentsCsv(await readFileText(file));
                  setImportPreview(null);
                }}
              />
              <CsvFileRow
                label="Project Instances.csv"
                fileName={projectInstancesFileName}
                optional
                onFile={async (file) => {
                  setProjectInstancesFileName(file?.name || "");
                  setProjectInstancesCsv(await readFileText(file));
                  setImportPreview(null);
                }}
              />
              <CsvFileRow
                label="Projects.csv"
                fileName={projectsFileName}
                onFile={async (file) => {
                  setProjectsFileName(file?.name || "");
                  setProjectsCsv(await readFileText(file));
                  setImportPreview(null);
                }}
              />
            </ul>
          </div>

          <div className="admin-row admin-row-end">
            <Button
              onClick={handlePreviewImport}
              disabled={!!importBusy || !canPreviewImport}
              busy={importBusy === "preview"}
              busyLabel="Working…"
            >
              Preview import
            </Button>
            <Button
              icon="check"
              onClick={handleApplyImport}
              disabled={!!importBusy || !importPreview?.success}
              busy={importBusy === "apply"}
              busyLabel="Importing…"
            >
              Apply import
            </Button>
          </div>

          {importPreview && (
            <div className="admin-stack">
              <Stats
                items={[
                  { label: "New", value: importPreview.summary.createCount },
                  {
                    label: "Updated",
                    value: importPreview.summary.updateCount,
                  },
                  {
                    label: "Unchanged",
                    value: importPreview.summary.unchangedCount,
                  },
                  {
                    label: "Skipped",
                    value: importPreview.summary.skipCount,
                  },
                ]}
              />
              <p className="admin-subtle">
                Source:{" "}
                {importPreview.source === "airtable" ? "Airtable" : "CSV files"}
              </p>
              {importPreview.error && (
                <Notice tone="danger">{importPreview.error}</Notice>
              )}
              {importPreview.duplicateNames.length > 0 && (
                <Notice tone="warning" title="Duplicate project names">
                  {importPreview.duplicateNames.join(", ")}
                </Notice>
              )}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <PreviewList title="New projects" items={importPreview.creates} />
                <PreviewList
                  title="Updated projects"
                  items={importPreview.updates}
                />
              </div>
              {importPreview.skipped.length > 0 && (
                <Notice tone="warning" title="Skipped rows">
                  <ul>
                    {importPreview.skipped.slice(0, 6).map((row, index) => (
                      <li key={`${row.projectInstance}-${index}`}>
                        {row.projectInstance || "Missing project"}: {row.reason}
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}
            </div>
          )}
        </div>
      </Section>

      <Section
        headingLevel={3}
        title="Match courses"
        description="Course codes drive team forms and the Demo Day course filters."
      >
        <div className="admin-stack">
          {configuredCourseCodes.length > 0 ? (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Course</th>
                    <th scope="col" className="admin-num">
                      Projects
                    </th>
                    <th scope="col" className="admin-num">
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {configuredCourseCodes.map((code) => (
                    <tr key={code}>
                      <td>{code}</td>
                      <td className="admin-num">
                        {teamCountByCourse.get(code) || 0}
                      </td>
                      <td className="admin-num">
                        <Button
                          size="sm"
                          variant="ghost"
                          icon="trash"
                          iconOnly
                          aria-label={`Remove ${code}`}
                          disabled={courseBusy}
                          onClick={() => void handleRemoveCourseCode(code)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="admin-subtle">No courses yet.</p>
          )}

          {missingDetectedCourseCodes.length > 0 && (
            <Notice
              tone="warning"
              title="Found in imports but not added"
              actions={
                <>
                  {missingDetectedCourseCodes.length > 1 && (
                    <Button
                      size="sm"
                      onClick={handleSyncDetectedCourses}
                      disabled={courseBusy}
                    >
                      Add all {missingDetectedCourseCodes.length}
                    </Button>
                  )}
                  {missingDetectedCourseCodes.map((code) => (
                    <Button
                      key={code}
                      size="sm"
                      icon="plus"
                      onClick={() =>
                        void saveCourseCodes(
                          [...configuredCourseCodes, code],
                          `Added ${code} to this event.`,
                        )
                      }
                      disabled={courseBusy}
                    >
                      Add {code}
                    </Button>
                  ))}
                </>
              }
            />
          )}

          <div className="flex max-w-md items-end gap-2">
            <Field label="Add a course" className="flex-1">
              <input
                value={courseInput}
                onChange={(event) => setCourseInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleAddCourseCode();
                  }
                }}
                className={inputClass}
                placeholder="XC475 or DS488/688"
              />
            </Field>
            <Button
              icon="plus"
              onClick={() => void handleAddCourseCode()}
              disabled={courseBusy}
            >
              Add
            </Button>
          </div>
        </div>
      </Section>

      <Section
        headingLevel={3}
        title="Assign boards"
        description="Upload the board assignment export as is. Rows match by project instance, otherwise by project or sign name plus course."
      >
        <div className="admin-stack">
          <ul className="admin-setup-list">
            <CsvFileRow
              label="Board assignments CSV"
              fileName={boardFileName}
              onFile={async (file) => {
                setBoardFileName(file?.name || "");
                setBoardCsv(await readFileText(file));
                setBoardPreview(null);
                setManualBoardMatches({});
                setCreateBoardTeams({});
                setBoardMatchSearch({});
              }}
            />
          </ul>

          <div className="admin-row admin-row-end">
            <Button
              onClick={handlePreviewBoardCsv}
              disabled={!!boardBusy || !boardCsv}
              busy={boardBusy === "preview"}
              busyLabel="Working…"
            >
              Preview boards
            </Button>
            <Button
              icon="check"
              onClick={handleApplyBoardCsv}
              disabled={!!boardBusy || !canApplyBoards}
              busy={boardBusy === "apply"}
              busyLabel="Applying…"
            >
              Apply boards
            </Button>
          </div>

          {boardPreview && (
            <div className="admin-stack">
              <Stats
                items={[
                  {
                    label: "Matched",
                    value: boardPreview.summary.matchedCount,
                  },
                  {
                    label: "Need a match",
                    value: boardPreview.summary.unmatchedCount,
                  },
                  { label: "Matched by hand", value: resolvedManualCount },
                  {
                    label: "Invalid rows",
                    value: boardPreview.summary.invalidCount,
                  },
                  {
                    label: "Duplicates",
                    value: boardPreview.summary.duplicateCount,
                  },
                ]}
              />

              {(boardPreview.invalidRows.length > 0 ||
                boardPreview.duplicateProjectInstances.length > 0) && (
                <Notice tone="danger" title="Fix the CSV before applying">
                  <ul>
                    {boardPreview.invalidRows.slice(0, 5).map((row) => (
                      <li key={`invalid-${row.rowNumber}`}>
                        Row {row.rowNumber}: {row.reason}
                      </li>
                    ))}
                    {boardPreview.duplicateProjectInstances.length > 0 && (
                      <li>
                        Duplicate project instances:{" "}
                        {boardPreview.duplicateProjectInstances.join(", ")}
                      </li>
                    )}
                  </ul>
                </Notice>
              )}

              {boardPreview.matched.length > 0 && (
                <div className="admin-setup-group">
                  <h4 className="admin-setup-subhead">
                    Matched
                    <span className="admin-count">
                      {boardPreview.matched.length}
                    </span>
                  </h4>
                  <ul className="admin-setup-list">
                    {boardPreview.matched.slice(0, 6).map((row) => (
                      <li key={row.matchKey}>
                        <p className="admin-setup-title">
                          {row.signName || row.teamName}
                        </p>
                        <p className="admin-setup-meta">
                          {row.projectInstance ||
                            row.projectName ||
                            row.matchKey}{" "}
                          · Round {row.round} · Board {row.boardNumber}
                          {row.time ? ` · ${row.time}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                  {boardPreview.matched.length > 6 && (
                    <p className="admin-setup-meta">
                      Showing 6 of {boardPreview.matched.length}
                    </p>
                  )}
                </div>
              )}

              {boardPreview.unmatched.length > 0 && (
                <div className="admin-setup-group">
                  <h4 className="admin-setup-subhead">
                    Needs a match
                    <Badge
                      tone={unresolvedBoardRows.length > 0 ? "warning" : "success"}
                    >
                      {unresolvedBoardRows.length} remaining
                    </Badge>
                  </h4>
                  <Notice tone="info">
                    If a course has Project Instances rows but no Assignments
                    rows, run the import again first: it creates those
                    projects with no members. Then match the rest here, or
                    create a project from the row when the course isn't in
                    Airtable.
                  </Notice>
                  <ul className="admin-setup-reconcile">
                    {boardPreview.unmatched.map((row) => {
                      const selectedTeamId = manualBoardMatches[row.matchKey];
                      const shouldCreateTeam = !!createBoardTeams[row.matchKey];
                      return (
                        <li
                          key={row.matchKey}
                          className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]"
                        >
                          <div className="min-w-0">
                            <div className="admin-row">
                              <Badge>Board {row.boardNumber}</Badge>
                              <Badge>Round {row.round}</Badge>
                              {row.courseCode && <Badge>{row.courseCode}</Badge>}
                            </div>
                            <p className="admin-setup-title mt-3">
                              {getBoardRowTitle(row)}
                            </p>
                            <p className="admin-setup-meta mt-1">
                              {getBoardRowMeta(row)}
                            </p>
                            {row.fullSignName && (
                              <p className="admin-setup-meta mt-1">
                                Sign: {row.fullSignName}
                              </p>
                            )}
                            <p className="admin-setup-reason mt-2">
                              {row.reason}
                            </p>
                          </div>

                          <div className="admin-setup-match">
                            <TeamMatchPicker
                              row={row}
                              teams={teamOptions}
                              selectedTeamId={
                                shouldCreateTeam
                                  ? undefined
                                  : selectedTeamId || undefined
                              }
                              query={boardMatchSearch[row.matchKey] || ""}
                              onQueryChange={(value) =>
                                setBoardMatchSearch((current) => ({
                                  ...current,
                                  [row.matchKey]: value,
                                }))
                              }
                              onSelect={(teamId) => {
                                setManualBoardMatches((current) => ({
                                  ...current,
                                  [row.matchKey]: teamId,
                                }));
                                if (teamId) {
                                  setCreateBoardTeams((current) => ({
                                    ...current,
                                    [row.matchKey]: false,
                                  }));
                                }
                              }}
                            />
                            <Checkbox
                              checked={shouldCreateTeam}
                              onChange={(checked) => {
                                setCreateBoardTeams((current) => ({
                                  ...current,
                                  [row.matchKey]: checked,
                                }));
                                if (checked) {
                                  setManualBoardMatches((current) => ({
                                    ...current,
                                    [row.matchKey]: "",
                                  }));
                                }
                              }}
                              label="Create a new project from this row instead"
                              hint="It starts with no members."
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </Section>

      <Section
        headingLevel={3}
        title="QR codes"
        description="One ZIP with a labeled SVG for every project, print sheets by course and by board, and a project manifest CSV."
        actions={
          <Button
            variant="primary"
            icon="download"
            onClick={onDownloadQrCodes}
            disabled={visibleTeams.length === 0}
            busy={isGeneratingQr}
            busyLabel="Generating…"
          >
            Download QR codes
          </Button>
        }
      >
        <p className="admin-subtle">
          Event window: {formatDateTime(event.startDate)} to{" "}
          {formatDateTime(event.endDate)}
          {visibleTeams.length === 0 ? ". Import projects first." : ""}
        </p>
      </Section>
    </div>
  );
}
