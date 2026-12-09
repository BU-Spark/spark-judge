import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { ConfirmDialog } from "../../../../components/ui/ConfirmDialog";
import { InlineFailure } from "../../../../components/ui/TaskStatus";
import { errorMessage } from "../../../../lib/operationOutcome";
import { escapeCsvCell } from "../../panels/teamCsv";
import { CodeAndTellWinnerPanel } from "../../panels/CodeAndTellWinnerPanel";
import { DemoDayWinnersPanel } from "../../panels/DemoDayWinnersPanel";
import { PrizeWinnerWizardPanel } from "../../panels/PrizeWinnerWizardPanel";
import { ResultsTab } from "../../tabs/ResultsTab";
import { ScoresTab } from "../../tabs/ScoresTab";
import { Segmented } from "../../ui";
import type { ResultsView, WorkspaceEvent, WorkspaceSection } from "../types";
import type { EventActions } from "../useEventActions";

type ReviewStatus = "accepted" | "flagged" | "rejected";

/**
 * Review rankings, choose winners, publish. Rankings and winners are two views
 * of the same job, so they share one section.
 */
export function ResultsSection({
  event,
  actions,
  view: requestedView,
  choosing,
  go,
}: {
  event: WorkspaceEvent;
  actions: EventActions;
  view: ResultsView | null;
  choosing: boolean;
  go: (section: WorkspaceSection, options?: { view?: ResultsView; choosing?: boolean; focus?: string }) => void;
}) {
  const eventId = event._id;
  const mode = event.mode;
  const isHackathon = mode === "hackathon";
  const isDemoDay = mode === "demo_day";
  const isCodeAndTell = mode === "code_and_tell";

  const detailedScores = useQuery(api.scores.getDetailedEventScores, isHackathon ? { eventId } : "skip");
  const appreciationSummary = useQuery(api.appreciations.getEventAppreciationSummary, isDemoDay ? { eventId } : "skip");
  const integritySummary = useQuery(api.demoDayIntegrity.getEventIntegritySummary, isDemoDay ? { eventId } : "skip");
  const codeAndTellSummary = useQuery(api.codeAndTell.getAdminSummary, isCodeAndTell ? { eventId } : "skip");
  const eventPrizes = useQuery(api.prizes.listEventPrizes, isHackathon ? { eventId } : "skip");
  const deliberation = useQuery(api.prizes.getPrizeDeliberationData, isHackathon ? { eventId } : "skip");
  const prizeWinners = useQuery(api.prizes.listPrizeWinners, isHackathon ? { eventId } : "skip");

  const updateEventStatus = useMutation(api.events.updateEventStatus);
  const setWinners = useMutation(api.scores.setWinners);
  const setCodeAndTellWinner = useMutation(api.codeAndTell.setWinner);
  const setPrizeWinners = useMutation(api.prizes.setPrizeWinners);
  const releaseResults = useMutation(api.scores.releaseResults);
  const withdrawResults = useMutation(api.scores.withdrawResults);
  const releaseCodeAndTellResults = useMutation(api.codeAndTell.releaseResults);
  const runIntegrityScan = useMutation(api.demoDayIntegrity.runIntegrityScan);
  const markFindingReviewed = useMutation(api.demoDayIntegrity.markFindingReviewed);
  const rejectFinding = useMutation(api.demoDayIntegrity.rejectFinding);
  const restoreFinding = useMutation(api.demoDayIntegrity.restoreFinding);
  const reviewAppreciations = useMutation(api.demoDayIntegrity.reviewAppreciations);

  const [scanning, setScanning] = useState(false);
  const [pendingReject, setPendingReject] = useState<Id<"appreciations">[] | null>(null);
  const [rejecting, setRejecting] = useState(false);

  const view: ResultsView =
    requestedView ?? (choosing || event.status === "past" || event.resultsReleased ? "winners" : "rankings");
  const scoringLocked = !!event.scoringLockedAt;

  const prizeFilters = useMemo(
    () =>
      (deliberation?.prizes ?? [])
        .filter((card) => card.prize.isActive !== false)
        .map((card) => ({
          id: String(card.prize._id),
          name: card.prize.name,
          teamIds: card.candidates.map((candidate) => String(candidate.teamId)),
          categoryNames: card.prize.scoreBasis === "categories" ? (card.prize.scoreCategoryNames ?? []) : [],
        })),
    [deliberation],
  );

  const runScan = async () => {
    setScanning(true);
    try {
      const result = await runIntegrityScan({ eventId });
      toast.success(
        `Checked ${result.scannedCount} hearts and found ${result.findingCount} pattern${result.findingCount === 1 ? "" : "s"} to review.`,
      );
    } catch (error) {
      toast.error(errorMessage(error, "The integrity check didn't run. Try again."));
    } finally {
      setScanning(false);
    }
  };

  const attempt = async (run: () => Promise<unknown>, success: string, failure: string) => {
    try {
      await run();
      toast.success(success);
    } catch (error) {
      toast.error(errorMessage(error, failure));
    }
  };

  const review = (ids: Id<"appreciations">[], status: ReviewStatus) => {
    if (ids.length === 0) return;
    if (status === "rejected") {
      setPendingReject(ids);
      return;
    }
    void attempt(
      () => reviewAppreciations({ appreciationIds: ids, reviewStatus: status }),
      "Selected hearts restored to clean counts",
      "Those hearts couldn't be updated. Try again.",
    );
  };

  const confirmReject = async () => {
    if (!pendingReject) return;
    setRejecting(true);
    try {
      await reviewAppreciations({ appreciationIds: pendingReject, reviewStatus: "rejected" });
      toast.success("Selected hearts removed from clean counts");
      setPendingReject(null);
    } catch (error) {
      toast.error(errorMessage(error, "Those hearts couldn't be updated. Try again."));
    } finally {
      setRejecting(false);
    }
  };

  const exportHeartsCsv = () => {
    if (!appreciationSummary) return;
    const rows = [
      ["Project", "Course", "Hearts", "Clean hearts"],
      ...appreciationSummary.teams.map((team) => [
        team.teamName,
        team.courseCode ?? "",
        String(team.rawScore),
        String(team.cleanScore),
      ]),
    ];
    const csv = rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
    actions.downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8;" }), `${event.name || "event"}_hearts.csv`);
    toast.success("CSV downloaded");
  };

  const closeEditor = () => go("results", { view: "winners" });
  const winnersEditor = isDemoDay ? (
    <DemoDayWinnersPanel
      eventId={eventId}
      teams={event.teams}
      categories={event.categories.map((category) => category.name)}
      existingOverallWinner={event.overallWinner}
      existingCategoryWinners={event.categoryWinners}
      rankings={appreciationSummary?.teams}
      onClose={closeEditor}
      onSubmit={setWinners}
    />
  ) : isCodeAndTell ? (
    <CodeAndTellWinnerPanel
      eventId={eventId}
      standings={codeAndTellSummary?.standings || []}
      defaultWinnerId={codeAndTellSummary?.defaultWinnerId}
      selectedWinnerId={codeAndTellSummary?.selectedWinnerId}
      totalBallots={codeAndTellSummary?.totalBallots || 0}
      onClose={closeEditor}
      onSubmit={setCodeAndTellWinner}
    />
  ) : (
    <PrizeWinnerWizardPanel
      eventId={eventId}
      deliberationData={deliberation}
      existingWinners={prizeWinners || []}
      detailedScores={detailedScores}
      onClose={closeEditor}
      onSubmit={setPrizeWinners}
    />
  );

  return (
    <div className="admin-stack">
      <Segmented
        label="Results view"
        value={view}
        onChange={(next) => go("results", { view: next })}
        options={[
          { value: "rankings", label: "Rankings" },
          { value: "winners", label: event.resultsReleased ? "Published winners" : "Winners" },
        ]}
      />

      {actions.lockFailure && !scoringLocked && (
        <InlineFailure
          failure={actions.lockFailure}
          title="Scoring is still unlocked"
          busy={actions.locking}
          onRetry={() => void actions.lockScoring()}
          onDismiss={actions.dismissLockFailure}
        />
      )}

      {view === "rankings" ? (
        <ScoresTab
          eventMode={mode}
          eventStatus={event.status}
          resultsReleased={event.resultsReleased}
          scoringLocked={scoringLocked}
          appreciationSummary={appreciationSummary}
          integritySummary={integritySummary}
          isScanningIntegrity={scanning}
          onRunIntegrityScan={() => void runScan()}
          onMarkIntegrityFindingReviewed={(findingId) =>
            void attempt(() => markFindingReviewed({ findingId }), "Marked reviewed", "That change couldn't be saved.")
          }
          onRejectIntegrityFinding={(findingId) =>
            void attempt(
              () => rejectFinding({ findingId }),
              "Hearts in this pattern removed from clean counts",
              "That change couldn't be saved.",
            )
          }
          onRestoreIntegrityFinding={(findingId) =>
            void attempt(
              () => restoreFinding({ findingId }),
              "Hearts in this pattern restored to clean counts",
              "That change couldn't be saved.",
            )
          }
          onReviewIntegrityAppreciations={review}
          onExportAppreciationsCsv={exportHeartsCsv}
          detailedScores={detailedScores}
          prizeFilters={prizeFilters}
          codeAndTellSummary={codeAndTellSummary ?? null}
        />
      ) : (
        <ResultsTab
          key={eventId}
          input={{
            mode,
            status: event.status,
            scoringLocked,
            teams: event.teams,
            prizes: eventPrizes || [],
            prizeWinners: prizeWinners || [],
            overallWinnerId: event.overallWinner,
            categories: event.categories.map((category) => category.name),
            categoryWinners: event.categoryWinners || [],
            eligibleEntries: isHackathon
              ? (deliberation?.prizes || []).flatMap((entry) =>
                  entry.candidates.map((candidate) => ({
                    prizeId: String(entry.prize._id),
                    teamId: String(candidate.teamId),
                  })),
                )
              : undefined,
          }}
          eventName={event.name}
          publicUrl={`/event/${eventId}`}
          published={event.resultsReleased}
          hidden={event.hidden}
          loading={
            isHackathon
              ? eventPrizes === undefined || prizeWinners === undefined || deliberation === undefined
              : isCodeAndTell
                ? codeAndTellSummary === undefined
                : appreciationSummary === undefined
          }
          editing={choosing}
          editor={winnersEditor}
          onEdit={() => go("results", { view: "winners", choosing: true })}
          onScores={() => go("results", { view: "rankings" })}
          onPrizes={() => go("settings", { focus: "settings-prizes" })}
          onTeams={() => go("projects")}
          onFinish={async () => {
            await updateEventStatus({ eventId, status: "past" });
          }}
          onLock={actions.lockScoring}
          locking={actions.locking}
          onPublish={async () => {
            if (isCodeAndTell) await releaseCodeAndTellResults({ eventId });
            else await releaseResults({ eventId });
            toast.success("Results published");
          }}
          onWithdraw={async () => {
            await withdrawResults({ eventId });
            toast.success("Results withdrawn. Saved winners are ready to edit.");
          }}
        />
      )}

      <ConfirmDialog
        open={pendingReject !== null}
        title={`Remove ${pendingReject?.length ?? 0} heart${pendingReject?.length === 1 ? "" : "s"} from clean counts?`}
        confirmLabel="Remove from clean counts"
        tone="danger"
        busy={rejecting}
        onCancel={() => setPendingReject(null)}
        onConfirm={() => void confirmReject()}
      >
        <p>Raw counts keep them for auditing. You can restore them later.</p>
      </ConfirmDialog>
    </div>
  );
}
