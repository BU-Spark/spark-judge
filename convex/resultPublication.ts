import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { computeEventStatus } from "./helpers";
import { getEventMode } from "./eventModes";
import { getResultReadiness } from "../shared/resultReadiness";
import { getEffectivePrizeSubmissions } from "../shared/prizeEntries";

export async function assertResultsReady(
  ctx: MutationCtx,
  event: Doc<"events">,
) {
  const [teams, prizes, prizeWinners, submissions] = await Promise.all([
    ctx.db
      .query("teams")
      .withIndex("by_event", (q) => q.eq("eventId", event._id))
      .collect(),
    ctx.db
      .query("prizes")
      .withIndex("by_event", (q) => q.eq("eventId", event._id))
      .collect(),
    ctx.db
      .query("prizeWinners")
      .withIndex("by_event", (q) => q.eq("eventId", event._id))
      .collect(),
    ctx.db
      .query("teamPrizeSubmissions")
      .withIndex("by_event", (q) => q.eq("eventId", event._id))
      .collect(),
  ]);
  const eligibleEntries = getEffectivePrizeSubmissions(
    prizes,
    teams,
    submissions,
  );
  const readiness = getResultReadiness({
    mode: event.mode,
    status: computeEventStatus(event),
    scoringLocked: !!event.scoringLockedAt,
    teams,
    prizes,
    prizeWinners,
    overallWinnerId: event.overallWinner,
    categories: event.categories.map((category) => category.name),
    categoryWinners: event.categoryWinners ?? [],
    eligibleEntries,
  });
  if (!readiness.ready) throw new Error(readiness.blockers.join(" "));
}

export type PublishedWinner = {
  award: string;
  teamId: Id<"teams">;
  teamName: string;
  /** Only set when a prize has more than one placed winner. */
  placement?: number;
};

const OVERALL_AWARD = {
  hackathon: "Overall winner",
  demo_day: "Audience choice",
  code_and_tell: "Winner",
} as const;

/**
 * Released winners in one shape, whichever way the event recorded them:
 * prize winners, or the older overall and category winner fields. Follows
 * current visibility, so hiding a team or deactivating a prize after
 * release withdraws it, matching `prizes.listPrizeWinners`.
 */
export async function getPublishedWinners(
  ctx: QueryCtx,
  event: Doc<"events">,
  teams: Doc<"teams">[],
): Promise<PublishedWinner[]> {
  if (!event.resultsReleased) return [];
  const visibleTeams = new Map(
    teams.filter((team) => !team.hidden).map((team) => [team._id, team]),
  );
  const mode = getEventMode(event.mode);

  if (mode === "hackathon") {
    const [prizeWinners, prizes] = await Promise.all([
      ctx.db
        .query("prizeWinners")
        .withIndex("by_event", (q) => q.eq("eventId", event._id))
        .collect(),
      ctx.db
        .query("prizes")
        .withIndex("by_event", (q) => q.eq("eventId", event._id))
        .collect(),
    ]);
    const prizesById = new Map(
      prizes
        .filter((prize) => prize.isActive !== false)
        .map((prize) => [prize._id, prize]),
    );
    const listed = prizeWinners.filter(
      (winner) =>
        prizesById.has(winner.prizeId) && visibleTeams.has(winner.teamId),
    );
    if (listed.length > 0) {
      const winnersPerPrize = new Map<Id<"prizes">, number>();
      for (const winner of listed) {
        winnersPerPrize.set(
          winner.prizeId,
          (winnersPerPrize.get(winner.prizeId) ?? 0) + 1,
        );
      }
      return listed
        .sort((a, b) => {
          const orderA = prizesById.get(a.prizeId)?.sortOrder ?? Infinity;
          const orderB = prizesById.get(b.prizeId)?.sortOrder ?? Infinity;
          if (orderA !== orderB) return orderA - orderB;
          return (a.placement ?? Infinity) - (b.placement ?? Infinity);
        })
        .map((winner) => ({
          award: prizesById.get(winner.prizeId)!.name,
          teamId: winner.teamId,
          teamName: visibleTeams.get(winner.teamId)!.name,
          ...((winnersPerPrize.get(winner.prizeId) ?? 0) > 1 &&
          typeof winner.placement === "number"
            ? { placement: winner.placement }
            : {}),
        }));
    }
  }

  const winners: PublishedWinner[] = [];
  const overall = event.overallWinner && visibleTeams.get(event.overallWinner);
  if (overall) {
    winners.push({
      award: OVERALL_AWARD[mode],
      teamId: overall._id,
      teamName: overall.name,
    });
  }
  for (const { category, teamId } of event.categoryWinners ?? []) {
    const team = visibleTeams.get(teamId);
    if (team) winners.push({ award: category, teamId, teamName: team.name });
  }
  return winners;
}
