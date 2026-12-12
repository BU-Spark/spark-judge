/** Released winners as `events.listEvents` returns them, already in display order. */
export type PublishedWinner = {
  award: string;
  teamId: string;
  teamName: string;
  /** Only set when a prize has more than one placed winner. */
  placement?: number;
};

export function winnerAwardLabel(winner: PublishedWinner): string {
  return winner.placement === undefined
    ? winner.award
    : `${winner.award} · ${ordinal(winner.placement)}`;
}

/**
 * The overall award's winner ("Best Overall", "Top Overall", or the older
 * "Overall winner"), first place when it has placements. Null when the event
 * gave no overall award.
 */
export function overallWinner<T extends PublishedWinner>(
  winners: T[],
): T | null {
  const overall = winners.filter((winner) => /\boverall\b/i.test(winner.award));
  return (
    overall.find((winner) => (winner.placement ?? 1) === 1) ??
    overall[0] ??
    null
  );
}

/** "Top Overall: EMBR, and 12 more awards" for a one-line summary. */
export function winnerSummary(winners: PublishedWinner[]): string | null {
  const [headline, ...rest] = winners;
  if (!headline) return null;
  const lead = `${winnerAwardLabel(headline)}: ${headline.teamName}`;
  if (rest.length === 0) return lead;
  return `${lead}, and ${rest.length} more ${rest.length === 1 ? "award" : "awards"}`;
}

export function ordinal(value: number): string {
  const tens = value % 100;
  if (tens >= 11 && tens <= 13) return `${value}th`;
  switch (value % 10) {
    case 1:
      return `${value}st`;
    case 2:
      return `${value}nd`;
    case 3:
      return `${value}rd`;
    default:
      return `${value}th`;
  }
}
