import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  getResultReadiness,
  type ResultsInput,
} from "../../../../shared/resultReadiness";
import { InlineFailure } from "../../../components/ui/TaskStatus";
import {
  toRecoverableFailure,
  type OperationResult,
  type RecoverableFailure,
} from "../../../lib/operationOutcome";
import { Badge, Button, ButtonLink, Notice } from "../ui";

export function ResultsTab({
  input,
  eventName,
  publicUrl,
  published,
  hidden,
  loading,
  editing,
  editor,
  onEdit,
  onScores,
  onPrizes,
  onTeams,
  onFinish,
  onLock,
  locking,
  onPublish,
  onWithdraw,
}: {
  input: ResultsInput;
  eventName: string;
  publicUrl: string;
  published: boolean;
  hidden?: boolean;
  loading?: boolean;
  editing: boolean;
  editor: ReactNode;
  onEdit: () => void;
  onScores: () => void;
  onPrizes: () => void;
  onTeams?: () => void;
  onFinish: () => Promise<void>;
  /** Resolves with a failure instead of throwing. */
  onLock: () => Promise<OperationResult>;
  locking: boolean;
  onPublish: () => Promise<unknown>;
  onWithdraw: () => Promise<unknown>;
}) {
  const [reviewing, setReviewing] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [lockFailure, setLockFailure] = useState<RecoverableFailure | null>(
    null,
  );
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const previous = useRef({ editing, published });
  const readiness = getResultReadiness(input);
  const isHackathon = (input.mode ?? "hackathon") === "hackathon";
  const hasVisibleTeams = input.teams.some((team) => !team.hidden);
  const savedResults =
    published &&
    isHackathon &&
    readiness.awards.length === 0 &&
    (input.overallWinnerId || input.categoryWinners.length > 0)
      ? getResultReadiness({ ...input, mode: "demo_day" })
      : readiness;
  const canEdit =
    !published &&
    !loading &&
    hasVisibleTeams &&
    (isHackathon
      ? input.scoringLocked && readiness.awards.length > 0
      : input.mode !== "code_and_tell" || input.status === "past");

  useEffect(() => {
    if (reviewing || correcting) reviewHeading.current?.focus();
  }, [reviewing, correcting]);

  useEffect(() => {
    if (
      (previous.current.editing && !editing) ||
      previous.current.published !== published
    ) {
      title.current?.focus();
      title.current?.scrollIntoView?.({ block: "start" });
    }
    previous.current = { editing, published };
  }, [editing, published]);

  const perform = async (action: () => Promise<unknown>) => {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await action();
      setReviewing(false);
      setCorrecting(false);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not save this change. Try again.",
      );
    } finally {
      setPending(false);
    }
  };

  const lockScoring = async () => {
    if (pending) return;
    setPending(true);
    setError("");
    setLockFailure(null);
    try {
      const result = await onLock();
      if (!result.ok) setLockFailure(result.failure);
    } catch (failure) {
      setLockFailure(toRecoverableFailure(failure, "lock scoring"));
    } finally {
      setPending(false);
    }
  };

  if (loading)
    return (
      <div className="admin-results admin-subtle" role="status">
        Loading saved winners…
      </div>
    );
  if (editing && canEdit) return <div className="admin-results">{editor}</div>;

  const heading = published
    ? "Published"
    : readiness.ready
      ? "Ready to publish"
      : "Not ready to publish";
  const summary = published
    ? "Winners are on the event page. To change them, withdraw the results first."
    : readiness.ready
      ? "All required winners are saved. Review them, then publish to the event page."
      : "Choose winners, review them, then publish. Saving winners never publishes them.";
  const fixActions = [
    !hasVisibleTeams && onTeams && (
      <Button key="teams" size="sm" icon="users" onClick={onTeams}>
        Review teams
      </Button>
    ),
    input.status === "active" && (
      <Button
        key="finish"
        size="sm"
        icon="flag"
        onClick={() => void perform(onFinish)}
        disabled={pending}
      >
        Finish event
      </Button>
    ),
    isHackathon && !input.scoringLocked && (
      <Button
        key="lock"
        size="sm"
        icon="lock"
        onClick={() => void lockScoring()}
        disabled={pending}
        busy={locking}
        busyLabel="Locking…"
      >
        Lock scoring
      </Button>
    ),
    isHackathon && readiness.awards.length === 0 && (
      <Button key="prizes" size="sm" icon="trophy" onClick={onPrizes}>
        Edit prizes
      </Button>
    ),
  ].filter(Boolean);

  return (
    <section
      className="admin-results"
      aria-labelledby="results-title"
      aria-busy={pending}
    >
      <header className="admin-results-heading">
        <div>
          <h2 id="results-title" ref={title} tabIndex={-1}>
            {heading}
          </h2>
          <p>{summary}</p>
        </div>
        {!reviewing && (
          <Button size="sm" variant="ghost" icon="chart" onClick={onScores}>
            Review rankings
          </Button>
        )}
      </header>

      <div className="admin-stack">
        {error && <Notice tone="danger">{error}</Notice>}
        {lockFailure && !input.scoringLocked && (
          <InlineFailure
            failure={lockFailure}
            title="Scoring is still unlocked"
            onRetry={() => void lockScoring()}
            busy={pending || locking}
            onDismiss={() => setLockFailure(null)}
          />
        )}
        {hidden && (
          <Notice>
            This event is hidden, so published results are visible to admins
            only.
          </Notice>
        )}

        {published ? (
          <div className="admin-results-actions">
            <ButtonLink variant="primary" icon="eye" to={publicUrl}>
              View published results
            </ButtonLink>
            {!correcting && (
              <Button
                icon="pencil"
                onClick={() => setCorrecting(true)}
                disabled={pending}
              >
                Correct results
              </Button>
            )}
          </div>
        ) : (
          !reviewing && (
            <>
              {(readiness.blockers.length > 0 || !hasVisibleTeams) && (
                <Notice
                  tone="warning"
                  title="Before you publish"
                  actions={fixActions.length > 0 ? fixActions : undefined}
                >
                  <ul className="list-disc pl-5">
                    {!hasVisibleTeams && (
                      <li>Add at least one visible project.</li>
                    )}
                    {readiness.blockers.map((blocker) => (
                      <li key={blocker}>{blocker}</li>
                    ))}
                    {input.status === "upcoming" && (
                      <li>The event has not started yet.</li>
                    )}
                  </ul>
                </Notice>
              )}
              <div className="admin-results-actions">
                <Button
                  variant={readiness.ready ? "secondary" : "primary"}
                  icon={readiness.selectedCount ? "pencil" : "trophy"}
                  onClick={onEdit}
                  disabled={!canEdit || pending}
                >
                  {readiness.selectedCount ? "Edit winners" : "Choose winners"}
                </Button>
                {readiness.ready && (
                  <Button
                    variant="primary"
                    onClick={() => {
                      setError("");
                      setReviewing(true);
                    }}
                  >
                    Review and publish
                  </Button>
                )}
              </div>
            </>
          )
        )}
      </div>

      {correcting && (
        <section
          className="admin-results-review"
          aria-labelledby="correct-results-title"
        >
          <h3 id="correct-results-title" ref={reviewHeading} tabIndex={-1}>
            Withdraw results to make corrections?
          </h3>
          <p>
            Results will be removed from the event page. Your saved selections
            stay available to edit and publish again.
          </p>
          {!readiness.ready && (
            <p>Before republishing: {readiness.blockers.join(" ")}</p>
          )}
          <div className="admin-results-actions">
            <Button
              variant="danger"
              busy={pending}
              busyLabel="Withdrawing…"
              onClick={() => void perform(onWithdraw)}
            >
              Withdraw results
            </Button>
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() => setCorrecting(false)}
            >
              Keep published
            </Button>
          </div>
        </section>
      )}

      {reviewing && (
        <div className="admin-results-review">
          <h3 ref={reviewHeading} tabIndex={-1}>
            Review results for {eventName}
          </h3>
          <p>
            Publishing shows these saved winners on the event page
            {isHackathon
              ? ", along with every team's rank and average score."
              : input.mode === "demo_day"
                ? ", along with every project's heart count."
                : "."}
          </p>
          {readiness.optionalUnassigned.length > 0 && (
            <p>
              Optional categories without awards:{" "}
              {readiness.optionalUnassigned
                .map((award) => award.name)
                .join(", ")}
              .
            </p>
          )}
          {!readiness.ready && (
            <div role="alert" className="mt-4">
              <Notice
                tone="warning"
                title="The event changed while you were reviewing"
              >
                {readiness.blockers.join(" ")}
              </Notice>
            </div>
          )}
        </div>
      )}

      <div className="admin-results-awards">
        <div className="admin-results-awards-heading">
          <h3>{reviewing ? "Winners to publish" : "Saved winners"}</h3>
          {savedResults.awards.length > 0 && (
            <span>
              {savedResults.selectedCount} of {savedResults.awards.length}{" "}
              selected
            </span>
          )}
        </div>
        {savedResults.awards.length === 0 ? (
          <p className="admin-subtle mt-4">
            No prizes are configured for this event.
          </p>
        ) : (
          <dl>
            {savedResults.awards.map((award) => (
              <div className="admin-award-row" key={award.id}>
                <dt>
                  {award.name}
                  {!award.required && <span>Optional</span>}
                </dt>
                <dd>
                  {award.team?.name ??
                    (award.required ? (
                      <Badge tone="warning">Winner needed</Badge>
                    ) : (
                      <span className="admin-subtle">No award selected</span>
                    ))}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      {reviewing && (
        <footer className="admin-results-actions">
          <Button
            variant="primary"
            icon="upload"
            disabled={!readiness.ready}
            busy={pending}
            busyLabel="Publishing…"
            onClick={() => void perform(onPublish)}
          >
            Publish results
          </Button>
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => setReviewing(false)}
          >
            Cancel review
          </Button>
        </footer>
      )}
    </section>
  );
}
