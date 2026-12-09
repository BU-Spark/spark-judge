import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../../convex/_generated/api";
import type { Doc } from "../../../../../convex/_generated/dataModel";
import { ConfirmDialog } from "../../../../components/ui/ConfirmDialog";
import { errorMessage } from "../../../../lib/operationOutcome";
import { AddTeamPanel } from "../../panels/AddTeamPanel";
import { DemoDaySetupPanel } from "../../panels/DemoDaySetupPanel";
import { Badge, Button, EmptyState, Menu, Segmented, inputClass } from "../../ui";
import type { WorkspaceEvent } from "../types";
import type { EventActions } from "../useEventActions";
import { entityNoun } from "../labels";
import "./projects.css";

type Team = Doc<"teams">;
type Editor = { kind: "add" } | { kind: "edit"; team: Team } | { kind: "import" } | null;

/**
 * Teams (or projects) for the event: one list, one editor, one way to import.
 * Demo Day keeps its import, board, and QR workflow beside the list.
 */
export function ProjectsSection({
  event,
  actions,
  initialView,
}: {
  event: WorkspaceEvent;
  actions: EventActions;
  initialView?: "list" | "setup";
}) {
  const eventId = event._id;
  const mode = event.mode;
  const noun = entityNoun(mode);
  const isHackathon = mode === "hackathon";
  const isDemoDay = mode === "demo_day";

  const eventPrizes = useQuery(api.prizes.listEventPrizes, isHackathon ? { eventId } : "skip");
  const deliberation = useQuery(api.prizes.getPrizeDeliberationData, isHackathon ? { eventId } : "skip");
  const createTeam = useMutation(api.teams.createTeam);
  const updateTeamAdmin = useMutation(api.teams.updateTeamAdmin);
  const hideTeam = useMutation(api.teams.hideTeam);
  const removeTeam = useMutation(api.teams.removeTeam);

  const [view, setView] = useState<"list" | "setup">(isDemoDay ? (initialView ?? "list") : "list");
  const [editor, setEditor] = useState<Editor>(null);
  const [search, setSearch] = useState("");
  const [toRemove, setToRemove] = useState<Team | null>(null);
  const [removing, setRemoving] = useState(false);

  const teamPrizeIdsByTeamId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const card of deliberation?.prizes ?? []) {
      const prizeId = String(card.prize._id);
      for (const candidate of card.candidates ?? []) {
        const key = String(candidate.teamId);
        const list = map.get(key) ?? [];
        if (!list.includes(prizeId)) list.push(prizeId);
        map.set(key, list);
      }
    }
    return map;
  }, [deliberation]);

  const tracks = useMemo(() => {
    if (event.tracks && event.tracks.length > 0) return event.tracks;
    return event.categories.map((category) => category.name);
  }, [event.tracks, event.categories]);

  const teams = event.teams;
  const query = search.trim().toLowerCase();
  const visible = query
    ? teams.filter((team) =>
        [team.name, ...(team.members ?? []), ...(team.entrantEmails ?? []), team.courseCode ?? "", team.track ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(query),
      )
    : teams;
  const hiddenCount = teams.filter((team) => team.hidden).length;

  const toggleHidden = async (team: Team) => {
    try {
      await hideTeam({ teamId: team._id, hidden: !team.hidden });
      toast.success(team.hidden ? `${team.name} is visible again` : `${team.name} is hidden`);
    } catch (error) {
      toast.error(errorMessage(error, "That change couldn't be saved. Try again."));
    }
  };

  const confirmRemove = async () => {
    if (!toRemove) return;
    setRemoving(true);
    try {
      await removeTeam({ teamId: toRemove._id });
      toast.success(`${toRemove.name} removed`);
      if (editor?.kind === "edit" && editor.team._id === toRemove._id) setEditor(null);
      setToRemove(null);
    } catch (error) {
      toast.error(errorMessage(error, "That change couldn't be saved. Try again."));
    } finally {
      setRemoving(false);
    }
  };

  // Demo Day imports through its setup view, so the editor only adds or edits there.
  const editorPanel = editor ? (
    <AddTeamPanel
      key={editor.kind === "edit" ? editor.team._id : editor.kind}
      eventId={eventId}
      onClose={() => setEditor(null)}
      onSubmit={createTeam}
      onSubmitEdit={updateTeamAdmin}
      editingTeam={editor.kind === "edit" ? editor.team : null}
      panelMode={editor.kind === "import" ? "bulk" : "manual"}
      eventMode={event.mode}
      tracks={tracks}
      eventPrizes={eventPrizes}
      prizesLoading={isHackathon && eventPrizes === undefined}
      teamPrizeIdsByTeamId={teamPrizeIdsByTeamId}
      courseCodes={event.courseCodes || []}
      existingTeams={teams}
    />
  ) : null;

  return (
    <div className="admin-stack">
      {isDemoDay && (
        <Segmented
          label="Projects view"
          value={view}
          onChange={setView}
          options={[
            { value: "list", label: "Projects", count: teams.length },
            { value: "setup", label: "Import, boards, and QR codes" },
          ]}
        />
      )}

      {isDemoDay && view === "setup" ? (
        <DemoDaySetupPanel
          eventId={eventId}
          event={event}
          onDownloadQrCodes={() => void actions.downloadQrCodes()}
          isGeneratingQr={actions.generatingQr}
        />
      ) : (
        <div className="admin-projects" data-editing={editorPanel ? "true" : undefined}>
          <div className="admin-projects-list">
            <div className="admin-projects-toolbar">
              <label className="admin-projects-search">
                <span className="sr-only">Search {noun.plural}</span>
                <input
                  type="search"
                  className={inputClass}
                  placeholder={`Search ${noun.plural}`}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
              <div className="admin-row">
                <Button
                  icon="upload"
                  onClick={() => (isDemoDay ? setView("setup") : setEditor({ kind: "import" }))}
                >
                  Import
                </Button>
                <Button variant="primary" icon="plus" onClick={() => setEditor({ kind: "add" })}>
                  Add {noun.singular}
                </Button>
              </div>
            </div>
            <p className="admin-subtle" aria-live="polite">
              {query
                ? `${visible.length} of ${teams.length} ${noun.plural}`
                : `${teams.length} ${teams.length === 1 ? noun.singular : noun.plural}`}
              {hiddenCount > 0 && ` · ${hiddenCount} hidden`}
            </p>

            {teams.length === 0 ? (
              <EmptyState
                title={`No ${noun.plural} yet`}
                action={
                  <>
                    <Button onClick={() => (isDemoDay ? setView("setup") : setEditor({ kind: "import" }))}>
                      Import {noun.plural}
                    </Button>
                    <Button variant="primary" onClick={() => setEditor({ kind: "add" })}>
                      Add {noun.singular}
                    </Button>
                  </>
                }
              >
                {isDemoDay
                  ? "Import projects from Airtable or a CSV, then assign boards."
                  : `Add ${noun.plural} one at a time or import a CSV or Devpost export.`}
              </EmptyState>
            ) : visible.length === 0 ? (
              <EmptyState title={`No ${noun.plural} match “${search}”`} />
            ) : (
              <ul className="admin-team-list">
                {visible.map((team) => {
                  const selected = editor?.kind === "edit" && editor.team._id === team._id;
                  const people =
                    mode === "code_and_tell" && (team.entrantEmails ?? []).length > 0
                      ? team.entrantEmails!.join(", ")
                      : team.members.join(", ");
                  return (
                    <li key={team._id} data-selected={selected || undefined} data-hidden={team.hidden || undefined}>
                      <div className="admin-team-main">
                        <button
                          type="button"
                          className="admin-team-name"
                          onClick={() => setEditor({ kind: "edit", team })}
                        >
                          {team.name}
                        </button>
                        <div className="admin-team-tags">
                          {team.hidden && <Badge tone="warning">Hidden</Badge>}
                          {isHackathon && team.track && <Badge>{team.track}</Badge>}
                          {isDemoDay && team.courseCode && <Badge>{team.courseCode}</Badge>}
                          {isDemoDay && team.demoDayBoardNumber && (
                            <Badge>
                              Board {team.demoDayRound ? `${team.demoDayRound}` : ""}
                              {team.demoDayBoardNumber}
                            </Badge>
                          )}
                        </div>
                        {people && <p className="admin-team-people">{people}</p>}
                      </div>
                      <Menu
                        label={`Actions for ${team.name}`}
                        items={[
                          { label: `Edit ${noun.singular}`, onSelect: () => setEditor({ kind: "edit", team }) },
                          { label: team.hidden ? "Show on public pages" : "Hide from public pages", onSelect: () => void toggleHidden(team) },
                          { label: `Remove ${noun.singular}…`, tone: "danger", onSelect: () => setToRemove(team) },
                        ]}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {editorPanel && <div className="admin-projects-editor">{editorPanel}</div>}
        </div>
      )}

      <ConfirmDialog
        open={toRemove !== null}
        title={`Remove ${toRemove?.name ?? ""}?`}
        confirmLabel={`Remove ${noun.singular}`}
        tone="danger"
        busy={removing}
        onCancel={() => setToRemove(null)}
        onConfirm={() => void confirmRemove()}
      >
        <p>
          This permanently deletes the {noun.singular} and every score, ballot, or heart it received. To keep it but
          take it off public pages, hide it instead.
        </p>
      </ConfirmDialog>
    </div>
  );
}
