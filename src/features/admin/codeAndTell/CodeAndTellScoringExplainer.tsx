import { CODE_AND_TELL_MAX_RANKS, CODE_AND_TELL_RANK_HEADERS } from "../../../lib/codeAndTellConstants";
import { Icon } from "../ui";
import "./CodeAndTellScoringExplainer.css";


/** A disclosure, not a hover tooltip, so keyboard and touch users can read it. */
export function CodeAndTellScoringExplainer({
  className = "",
}: {
  className?: string;
}) {
  return (
    <details
      className={
        className
          ? `admin-scoring-explainer ${className}`
          : "admin-scoring-explainer"
      }
    >
      <summary>
        <Icon name="info" size={16} />
        How points are calculated
      </summary>
      <p>
        Voters rank up to {CODE_AND_TELL_MAX_RANKS} projects. A 1st-place vote
        is worth {CODE_AND_TELL_MAX_RANKS} points, down to 1 point for{" "}
        {CODE_AND_TELL_RANK_HEADERS[CODE_AND_TELL_MAX_RANKS - 1]}. Ties go to
        the most 1st-place votes, then 2nd-place, and so on.
      </p>
    </details>
  );
}
