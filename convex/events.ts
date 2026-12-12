import { v, type ObjectType } from "convex/values";
import { query, mutation, internalMutation, MutationCtx } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  appError,
  canAccessEvent,
  eventNotFound,
  isAdmin,
  requireAdmin,
  computeEventStatus,
  getFinishedEventDates,
  getJudgeCodeFailureState,
  isJudgeCodeLocked,
  isJudgeVerifiedForEvent,
  judgeCodesMatch,
  normalizeJudgeCode,
  parseJudgeCodeSetting,
  shapeEventForViewer,
  shouldInvalidateJudgeCodeState,
  requireAuth,
} from "./helpers";
import { Id } from "./_generated/dataModel";
import { paginationOptsValidator } from "convex/server";
import {
  getEventMode,
  isDemoDayMode,
  isCodeAndTellMode,
  isHackathonMode,
} from "./eventModes";
import { insertInitialPrizes, PRIZE_INPUT_VALIDATOR } from "./prizes";
import { EVENT_MODE_VALIDATOR } from "./validators";
import { getPublishedWinners } from "./resultPublication";
import { rankByHearts } from "./appreciations";
import { getOwnTeamPredicate } from "./teamMembership";

async function invalidateJudgeCodeState(
  ctx: MutationCtx,
  eventId: Id<"events">,
) {
  const judges = await ctx.db
    .query("judges")
    .withIndex("by_event", (q) => q.eq("eventId", eventId))
    .collect();
  await Promise.all(
    judges.map((judge) =>
      ctx.db.patch(judge._id, {
        judgeCodeVerifiedAt: undefined,
        judgeCodeFailedAttempts: undefined,
        judgeCodeLockedUntil: undefined,
      }),
    ),
  );
}

export const listEvents = query({
  args: {},
  returns: v.object({
    upcoming: v.array(v.any()),
    active: v.array(v.any()),
    past: v.array(v.any()),
  }),
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    const userIsAdmin = await isAdmin(ctx);
    const allEvents = await ctx.db.query("events").collect();
    const events = userIsAdmin
      ? allEvents
      : allEvents.filter((event) => !event.hidden);

    let judgesByEventId = new Map<
      Id<"events">,
      { _id: Id<"judges">; judgeCodeVerifiedAt?: number }
    >();
    let participantEventIds = new Set<Id<"events">>();
    let rankedVoteEventIds = new Set<Id<"events">>();
    if (userId) {
      const [allMyJudgeRows, allMyParticipantRows, allMyRankedVotes] =
        await Promise.all([
          ctx.db
            .query("judges")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .collect(),
          ctx.db
            .query("participants")
            .withIndex("by_user", (q) => q.eq("userId", userId))
            .collect(),
          ctx.db
            .query("rankedVotes")
            .withIndex("by_voter", (q) => q.eq("voterUserId", userId))
            .collect(),
        ]);
      judgesByEventId = new Map(
        allMyJudgeRows.map((judge) => [judge.eventId, judge]),
      );
      participantEventIds = new Set(
        allMyParticipantRows.map((participant) => participant.eventId),
      );
      rankedVoteEventIds = new Set(
        allMyRankedVotes.map((vote) => vote.eventId),
      );
    }

    const eventsWithTeamCounts = await Promise.all(
      events.map(async (event) => {
        const teams = await ctx.db
          .query("teams")
          .withIndex("by_event", (q) => q.eq("eventId", event._id))
          .collect();

        // Compute status based on dates
        const status = computeEventStatus(event);

        // Check user's role for this event
        let userRole = null;
        let judgeProgress: {
          completedTeams: number;
          totalTeams: number;
        } | null = null;
        if (userId) {
          const judge = judgesByEventId.get(event._id);
          if (
            judge &&
            isHackathonMode(event.mode) &&
            isJudgeVerifiedForEvent(event, judge)
          ) {
            userRole = { role: "judge" as const, isAdmin: userIsAdmin };
            const judgeScores = await ctx.db
              .query("scores")
              .withIndex("by_event", (q) => q.eq("eventId", event._id))
              .filter((q) => q.eq(q.field("judgeId"), judge._id))
              .collect();
            judgeProgress = {
              completedTeams: judgeScores.length,
              totalTeams: teams.length,
            };
          } else if (participantEventIds.has(event._id)) {
            userRole = { role: "participant" as const };
          }
        }

        const mode = getEventMode(event.mode);
        const publicEvent = shapeEventForViewer(event, undefined, userIsAdmin);
        return {
          ...publicEvent,
          status, // Use computed status
          teamCount: userIsAdmin
            ? teams.length
            : teams.filter((team) => !team.hidden).length,
          mode,
          userRole,
          judgeProgress,
          hasRankedVote: rankedVoteEventIds.has(event._id),
          winners: await getPublishedWinners(ctx, event, teams),
          requiresJudgeCode:
            mode === "hackathon" && status === "active",
        };
      }),
    );

    return {
      upcoming: eventsWithTeamCounts.filter((e) => e.status === "upcoming"),
      active: eventsWithTeamCounts.filter((e) => e.status === "active"),
      past: eventsWithTeamCounts.filter((e) => e.status === "past"),
    };
  },
});

/**
 * Released winners of a judged event for its public results page: award,
 * placement and team only. Judge scores stay with organizers.
 */
export const getJudgedResults = query({
  args: { eventId: v.id("events") },
  returns: v.union(
    v.null(),
    v.object({
      winners: v.array(
        v.object({
          award: v.string(),
          teamId: v.id("teams"),
          teamName: v.string(),
          placement: v.optional(v.number()),
        }),
      ),
      teams: v.array(
        v.object({
          teamId: v.id("teams"),
          rank: v.number(),
          tied: v.boolean(),
        }),
      ),
    }),
  ),
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event || !(await canAccessEvent(ctx, event))) return null;
    if (!isHackathonMode(event.mode)) return null;
    if (!event.resultsReleased || computeEventStatus(event) !== "past") {
      return null;
    }
    const teams = await ctx.db
      .query("teams")
      .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
      .collect();
    const scores = await ctx.db
      .query("scores")
      .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
      .collect();
    // Rank scored, visible teams by average score; only the rank leaves here.
    const scored = teams
      .filter((team) => !team.hidden)
      .map((team) => {
        const own = scores.filter((score) => score.teamId === team._id);
        return {
          teamId: team._id,
          judged: own.length > 0,
          hearts:
            own.reduce((sum, score) => sum + score.totalScore, 0) /
            Math.max(own.length, 1),
        };
      })
      .filter((row) => row.judged);
    return {
      winners: await getPublishedWinners(ctx, event, teams),
      teams: rankByHearts(scored).map(({ teamId, rank, tied }) => ({
        teamId,
        rank,
        tied,
      })),
    };
  },
});

export const getEvent = query({
  args: { eventId: v.id("events") },
  returns: v.union(v.null(), v.any()),
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event) return null;
    if (!(await canAccessEvent(ctx, event))) return null;
    const userIsAdmin = await isAdmin(ctx);

    const teams = await ctx.db
      .query("teams")
      .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
      .collect();

    // Compute status based on dates
    const status = computeEventStatus(event);

    return shapeEventForViewer(
      { ...event, status, mode: getEventMode(event.mode) },
      teams,
      userIsAdmin,
    );
  },
});

export const joinAsJudge = mutation({
  args: { eventId: v.id("events") },
  returns: v.id("judges"),
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);

    const event = await ctx.db.get(args.eventId);
    if (!event) throw eventNotFound();
    if (!(await canAccessEvent(ctx, event))) throw eventNotFound();
    if (!isHackathonMode(event.mode)) {
      throw appError("judging_unsupported_mode", "validation", "Judge registration is only available for hackathon events");
    }

    // Check if already a participant
    const participant = await ctx.db
      .query("participants")
      .withIndex("by_user_and_event", (q) =>
        q.eq("userId", userId).eq("eventId", args.eventId),
      )
      .first();

    if (participant) {
      throw appError("already_participant", "conflict", "You are already a participant for this event");
    }

    // Teammates other than the submitter have no participant row, so check
    // submissions and listed entrant emails directly.
    const isOwnTeam = await getOwnTeamPredicate(ctx, userId);
    const eventTeams = await ctx.db
      .query("teams")
      .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
      .collect();
    if (eventTeams.some(isOwnTeam)) {
      throw appError(
        "judge_is_entrant",
        "conflict",
        "You are listed on a project in this event, so you can't judge it",
      );
    }

    const existing = await ctx.db
      .query("judges")
      .withIndex("by_user_and_event", (q) =>
        q.eq("userId", userId).eq("eventId", args.eventId),
      )
      .first();

    if (existing) {
      return existing._id;
    }

    return await ctx.db.insert("judges", {
      userId,
      eventId: args.eventId,
    });
  },
});

const JUDGE_CODE_FAILURE_VALIDATOR = v.object({
  ok: v.literal(false),
  code: v.string(),
  category: v.union(v.literal("verification"), v.literal("rate_limit")),
  message: v.string(),
  retryAfterMs: v.optional(v.number()),
});

/**
 * Wrong and locked-out codes are returned, not thrown: Convex discards every
 * write from a mutation that throws, and the failed-attempt counter must
 * persist for the lockout to work. Clients treat `ok: false` like a typed
 * `appError` with the same code/category/message shape.
 */
export const verifyJudgeCodeAndStartJudging = mutation({
  args: {
    eventId: v.id("events"),
    judgeCode: v.string(),
  },
  returns: v.union(v.object({ ok: v.literal(true) }), JUDGE_CODE_FAILURE_VALIDATOR),
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);

    const event = await ctx.db.get(args.eventId);
    if (!event) throw eventNotFound();
    if (!(await canAccessEvent(ctx, event))) throw eventNotFound();
    if (!isHackathonMode(event.mode)) {
      throw appError("judging_unsupported_mode", "validation", "Judging access is only available for hackathon events");
    }

    // Judges may check in before the event starts; scoring itself stays
    // gated on the start time (see assertScoringTarget).
    if (computeEventStatus(event) === "past") {
      throw appError("event_ended", "lifecycle", "Judging has closed for this event");
    }
    if (!normalizeJudgeCode(event.judgeCode)) {
      throw appError(
        "judge_code_not_set",
        "lifecycle",
        "This event isn't accepting judges yet. Ask an organizer to set a judge code.",
      );
    }

    // Verify user is a judge
    const judge = await ctx.db
      .query("judges")
      .withIndex("by_user_and_event", (q) =>
        q.eq("userId", userId).eq("eventId", args.eventId),
      )
      .first();

    if (!judge) {
      throw appError("not_a_judge", "permission", "You are not registered as a judge for this event");
    }

    const now = Date.now();
    if (isJudgeCodeLocked(judge, now)) {
      return {
        ok: false as const,
        code: "judge_code_locked",
        category: "rate_limit" as const,
        message: "Too many incorrect codes. Try again in a few minutes.",
        retryAfterMs: Math.max(0, (judge.judgeCodeLockedUntil ?? now) - now),
      };
    }

    if (!judgeCodesMatch(event.judgeCode, args.judgeCode)) {
      // A verified judge already has valid access. A mistyped retry must not
      // revoke or lock that access; only unverified judges accrue failures.
      if (typeof judge.judgeCodeVerifiedAt === "number") {
        return {
          ok: false as const,
          code: "invalid_judge_code",
          category: "verification" as const,
          message: "Invalid judge code",
        };
      }
      const failureState = getJudgeCodeFailureState(judge, now);
      await ctx.db.patch(judge._id, failureState);
      const lockedUntil = failureState.judgeCodeLockedUntil;
      if (typeof lockedUntil === "number" && lockedUntil > now) {
        return {
          ok: false as const,
          code: "judge_code_locked",
          category: "rate_limit" as const,
          message: "Too many incorrect codes. Try again in a few minutes.",
          retryAfterMs: lockedUntil - now,
        };
      }
      return {
        ok: false as const,
        code: "invalid_judge_code",
        category: "verification" as const,
        message: "Invalid judge code",
      };
    }

    await ctx.db.patch(judge._id, {
      judgeCodeVerifiedAt: Date.now(),
      judgeCodeFailedAttempts: undefined,
      judgeCodeLockedUntil: undefined,
    });

    return { ok: true as const };
  },
});

export const getJudgeStatus = query({
  args: { eventId: v.id("events") },
  returns: v.union(v.null(), v.any()),
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    const event = await ctx.db.get(args.eventId);
    if (!event || !isHackathonMode(event.mode)) return null;
    if (!(await canAccessEvent(ctx, event))) return null;

    const judge = await ctx.db
      .query("judges")
      .withIndex("by_user_and_event", (q) =>
        q.eq("userId", userId).eq("eventId", args.eventId),
      )
      .first();

    return judge && isJudgeVerifiedForEvent(event, judge) ? judge : null;
  },
});

const CREATE_EVENT_ARGS = {
  name: v.string(),
  description: v.optional(v.string()),
  status: v.union(
    v.literal("upcoming"),
    v.literal("active"),
    v.literal("past"),
  ),
  startDate: v.number(),
  endDate: v.number(),
  categories: v.array(
    v.object({
      name: v.string(),
      weight: v.number(),
      optOutAllowed: v.optional(v.boolean()),
    }),
  ),
  tracks: v.optional(v.array(v.string())),
  judgeCode: v.optional(v.string()),
  enableCohorts: v.optional(v.boolean()),
  mode: v.optional(EVENT_MODE_VALIDATOR),
  courseCodes: v.optional(v.array(v.string())),
};

type CreateEventArgs = ObjectType<typeof CREATE_EVENT_ARGS>;

async function insertEvent(ctx: MutationCtx, args: CreateEventArgs) {
  if (args.startDate >= args.endDate) {
    throw appError("invalid_date_range", "validation", "End date must be after start date");
  }

  const computedStatus = computeEventStatus({
    startDate: args.startDate,
    endDate: args.endDate,
  });

  const judgeCode =
    args.judgeCode === undefined ? undefined : parseJudgeCodeSetting(args.judgeCode);

  return await ctx.db.insert("events", {
    ...args,
    ...(judgeCode !== undefined ? { judgeCode } : {}),
    description: args.description ?? "",
    status: computedStatus,
    resultsReleased: false,
    ...(args.mode === "code_and_tell" ? { codeAndTellPhase: "submissions" as const } : {}),
    mode: getEventMode(args.mode),
  });
}

/**
 * Creates an event and its initial prize catalog in one transaction. If any
 * prize fails validation, the event is not created either, so a retry can
 * never produce a duplicate event.
 */
export const createEventWithPrizes = mutation({
  args: {
    ...CREATE_EVENT_ARGS,
    prizes: v.array(PRIZE_INPUT_VALIDATOR),
  },
  returns: v.id("events"),
  handler: async (ctx, args) => {
    const adminId = await requireAdmin(ctx);
    const { prizes, ...eventArgs } = args;
    if (prizes.length > 0 && !isHackathonMode(eventArgs.mode)) {
      throw appError("prizes_unsupported_mode", "validation", "Prizes are only supported for hackathon events");
    }
    const eventId = await insertEvent(ctx, eventArgs);
    if (prizes.length > 0) {
      const event = await ctx.db.get(eventId);
      if (!event) throw eventNotFound();
      await insertInitialPrizes(ctx, event, prizes, adminId);
    }
    return eventId;
  },
});

export const updateEventStatus = mutation({
  args: {
    eventId: v.id("events"),
    status: v.union(
      v.literal("upcoming"),
      v.literal("active"),
      v.literal("past"),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const event = await ctx.db.get(args.eventId);
    if (!event) throw new Error("Event not found");

    if (isCodeAndTellMode(event.mode)) {
      if (event.resultsReleased) throw new Error("Unrelease results before changing participation");
      const phase = args.status === "upcoming" ? "submissions" : args.status === "active" ? "voting" : "closed";
      const ballot = await ctx.db.query("rankedVotes").withIndex("by_event", q => q.eq("eventId", args.eventId)).first();
      if (phase === "submissions" && ballot) throw new Error("Submissions cannot reopen after ballots have been saved");
      await ctx.db.patch(args.eventId, { codeAndTellPhase: phase });
      return null;
    }

    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const duration = event.endDate - event.startDate;

    // Update dates to achieve the desired status
    let updates: { startDate: number; endDate: number };

    switch (args.status) {
      case "upcoming":
        // Set event to start tomorrow, preserve duration
        updates = {
          startDate: now + day,
          endDate: now + day + duration,
        };
        break;
      case "active":
        // Set event to have started yesterday, end tomorrow (or preserve duration)
        updates = {
          startDate: now - day,
          endDate: Math.max(now + day, now - day + duration),
        };
        break;
      case "past":
        updates = getFinishedEventDates(event, now);
        break;
    }

    // Store the status too, so open pages change at once instead of waiting
    // for the next scheduled status sync.
    await ctx.db.patch(args.eventId, { ...updates, status: args.status });
    return null;
  },
});

/**
 * Keeps each event's stored status in step with its start and end times.
 *
 * Event pages derive "live" from the clock, but Convex only re-runs a query
 * when the documents it read change, so a page opened before the start time
 * would keep showing voting as closed. Writing the new status at the boundary
 * pushes the change to every open page, which is what opens and closes Demo
 * Day voting on schedule. Code & Tell events are skipped: organizers move them
 * through phases by hand, and their legacy status doubles as a phase.
 */
export const syncScheduledEventStatuses = internalMutation({
  args: {},
  returns: v.object({ updated: v.number() }),
  handler: async (ctx) => {
    const events = await ctx.db.query("events").collect();
    let updated = 0;
    for (const event of events) {
      if (isCodeAndTellMode(event.mode)) continue;
      const status = computeEventStatus(event);
      if (event.status === status) continue;
      await ctx.db.patch(event._id, { status });
      updated += 1;
    }
    return { updated };
  },
});

/** Deletes an event with everything that belongs to it. */
export async function deleteEventCascade(
  ctx: MutationCtx,
  eventId: Id<"events">,
) {
  const event = await ctx.db.get(eventId);
  if (!event) {
    throw new Error("Event not found");
  }

  const [
    scores,
    teams,
    judges,
    participants,
    prizes,
    prizeSubmissions,
    prizeWinners,
    rankedVotes,
    appreciations,
    captchaPasses,
    integrityFindings,
  ] = await Promise.all([
    ctx.db
      .query("scores")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect(),
    ctx.db
      .query("teams")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect(),
    ctx.db
      .query("judges")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect(),
    ctx.db
      .query("participants")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect(),
    ctx.db
      .query("prizes")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect(),
    ctx.db
      .query("teamPrizeSubmissions")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect(),
    ctx.db
      .query("prizeWinners")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect(),
    ctx.db
      .query("rankedVotes")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect(),
    ctx.db
      .query("appreciations")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect(),
    ctx.db
      .query("demoDayCaptchaPasses")
      .withIndex("by_event_and_ip", (q) => q.eq("eventId", eventId))
      .collect(),
    ctx.db
      .query("demoDayIntegrityFindings")
      .withIndex("by_event", (q) => q.eq("eventId", eventId))
      .collect(),
  ]);

  await Promise.all(scores.map((score) => ctx.db.delete(score._id)));
  await Promise.all(
    appreciations.map((appreciation) => ctx.db.delete(appreciation._id)),
  );
  await Promise.all(captchaPasses.map((pass) => ctx.db.delete(pass._id)));
  await Promise.all(
    integrityFindings.map((finding) => ctx.db.delete(finding._id)),
  );

  for (const team of teams) {
    if (team.logoStorageId) {
      await ctx.storage.delete(team.logoStorageId);
    }
    await ctx.db.delete(team._id);
  }

  await Promise.all(judges.map((judge) => ctx.db.delete(judge._id)));
  await Promise.all(
    participants.map((participant) => ctx.db.delete(participant._id)),
  );
  await Promise.all(
    prizeSubmissions.map((submission) => ctx.db.delete(submission._id)),
  );
  await Promise.all(prizeWinners.map((winner) => ctx.db.delete(winner._id)));
  await Promise.all(rankedVotes.map((vote) => ctx.db.delete(vote._id)));
  await Promise.all(prizes.map((prize) => ctx.db.delete(prize._id)));

  await ctx.db.delete(eventId);
}

export const removeEvent = mutation({
  args: { eventId: v.id("events") },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    await requireAdmin(ctx);
    await deleteEventCascade(ctx, eventId);
    return null;
  },
});

export const duplicateEvent = mutation({
  args: {
    eventId: v.id("events"),
    hidden: v.optional(v.boolean()),
  },
  returns: v.id("events"),
  handler: async (ctx, { eventId, hidden }) => {
    await requireAdmin(ctx);

    const event = await ctx.db.get(eventId);
    if (!event) {
      throw new Error("Event not found");
    }

    const baseName = event.name.replace(/\s\(Copy(?: \d+)?\)$/, "");
    let copyIndex = 0;
    let newName = `${baseName} (Copy)`;

    const existingEvents = await ctx.db.query("events").collect();
    const nameSet = new Set(existingEvents.map((e) => e.name));

    while (nameSet.has(newName)) {
      copyIndex += 1;
      newName = `${baseName} (Copy ${copyIndex + 1})`;
    }

    const [
      teams,
      judges,
      participants,
      scores,
      judgeAssignments,
      prizes,
      teamPrizeSubmissions,
      prizeWinners,
      rankedVotes,
      appreciations,
    ] = await Promise.all([
      ctx.db
        .query("teams")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .collect(),
      ctx.db
        .query("judges")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .collect(),
      ctx.db
        .query("participants")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .collect(),
      ctx.db
        .query("scores")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .collect(),
      ctx.db
        .query("judgeAssignments")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .collect(),
      ctx.db
        .query("prizes")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .collect(),
      ctx.db
        .query("teamPrizeSubmissions")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .collect(),
      ctx.db
        .query("prizeWinners")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .collect(),
      ctx.db
        .query("rankedVotes")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .collect(),
      ctx.db
        .query("appreciations")
        .withIndex("by_event", (q) => q.eq("eventId", eventId))
        .collect(),
    ]);

    const newEventId = await ctx.db.insert("events", {
      name: newName,
      description: event.description,
      status: event.status,
      startDate: event.startDate,
      endDate: event.endDate,
      categories: event.categories,
      tracks: event.tracks,
      resultsReleased: event.resultsReleased,
      appreciationBudgetPerAttendee: event.appreciationBudgetPerAttendee,
      appreciationMaxPerTeam: event.appreciationMaxPerTeam,
      captchaEnabled: event.captchaEnabled,
      venueLocationEnabled: event.venueLocationEnabled,
      venueLatitude: event.venueLatitude,
      venueLongitude: event.venueLongitude,
      venueRadiusMeters: event.venueRadiusMeters,
      judgeCode: event.judgeCode,
      enableCohorts: event.enableCohorts,
      mode: getEventMode(event.mode),
      courseCodes: event.courseCodes,
      scoringLockedAt: event.scoringLockedAt,
      scoringLockedBy: event.scoringLockedBy,
      scoringLockReason: event.scoringLockReason,
      codeAndTellMaxBallots: event.codeAndTellMaxBallots,
      codeAndTellPhase: event.codeAndTellPhase,
      hidden: hidden ?? true,
    });

    const teamIdMap = new Map<Id<"teams">, Id<"teams">>();
    const judgeIdMap = new Map<Id<"judges">, Id<"judges">>();
    const prizeIdMap = new Map<Id<"prizes">, Id<"prizes">>();

    for (const team of teams) {
      const newTeamId = await ctx.db.insert("teams", {
        eventId: newEventId,
        name: team.name,
        description: team.description,
        members: team.members,
        // logoStorageId is intentionally omitted so deleting a clone cannot delete original logos.
        githubUrl: team.githubUrl,
        track: team.track,
        submittedBy: team.submittedBy,
        submittedAt: team.submittedAt,
        projectUrl: team.projectUrl,
        devpostUrl: team.devpostUrl,
        hidden: team.hidden,
        entrantEmails: team.entrantEmails,
        rawScore: team.rawScore,
        cleanScore: team.cleanScore,
        flagged: team.flagged,
        courseCode: team.courseCode,
        demoDayRound: team.demoDayRound,
        demoDayBoardNumber: team.demoDayBoardNumber,
        demoDayProjectInstance: team.demoDayProjectInstance,
        airtableProjectRecordId: team.airtableProjectRecordId,
        airtableProjectInstanceRecordId: team.airtableProjectInstanceRecordId,
        demoDaySignName: team.demoDaySignName,
        demoDayFullSignName: team.demoDayFullSignName,
        demoDayBoardTime: team.demoDayBoardTime,
        demoDayCourseName: team.demoDayCourseName,
      });
      teamIdMap.set(team._id, newTeamId);
    }

    for (const judge of judges) {
      const newJudgeId = await ctx.db.insert("judges", {
        userId: judge.userId,
        eventId: newEventId,
      });
      judgeIdMap.set(judge._id, newJudgeId);
    }

    for (const participant of participants) {
      await ctx.db.insert("participants", {
        userId: participant.userId,
        eventId: newEventId,
        createdAt: participant.createdAt,
      });
    }

    for (const prize of prizes) {
      const newPrizeId = await ctx.db.insert("prizes", {
        eventId: newEventId,
        name: prize.name,
        description: prize.description,
        type: prize.type,
        track: prize.track,
        entryMode: prize.entryMode,
        sponsorName: prize.sponsorName,
        scoreBasis: prize.scoreBasis,
        scoreCategoryNames: prize.scoreCategoryNames,
        isActive: prize.isActive,
        sortOrder: prize.sortOrder,
        createdAt: prize.createdAt,
        updatedAt: prize.updatedAt,
        createdBy: prize.createdBy,
      });
      prizeIdMap.set(prize._id, newPrizeId);
    }

    for (const assignment of judgeAssignments) {
      const newJudgeId = judgeIdMap.get(assignment.judgeId);
      const newTeamId = teamIdMap.get(assignment.teamId);
      if (!newJudgeId || !newTeamId) continue;

      await ctx.db.insert("judgeAssignments", {
        judgeId: newJudgeId,
        eventId: newEventId,
        teamId: newTeamId,
        addedAt: assignment.addedAt,
      });
    }

    for (const score of scores) {
      const newJudgeId = judgeIdMap.get(score.judgeId);
      const newTeamId = teamIdMap.get(score.teamId);
      if (!newJudgeId || !newTeamId) continue;

      await ctx.db.insert("scores", {
        judgeId: newJudgeId,
        teamId: newTeamId,
        eventId: newEventId,
        categoryScores: score.categoryScores,
        totalScore: score.totalScore,
        submittedAt: score.submittedAt,
      });
    }

    for (const submission of teamPrizeSubmissions) {
      const newTeamId = teamIdMap.get(submission.teamId);
      const newPrizeId = prizeIdMap.get(submission.prizeId);
      if (!newTeamId || !newPrizeId) continue;

      await ctx.db.insert("teamPrizeSubmissions", {
        eventId: newEventId,
        teamId: newTeamId,
        prizeId: newPrizeId,
        submittedAt: submission.submittedAt,
        submittedBy: submission.submittedBy,
      });
    }

    for (const winner of prizeWinners) {
      const newTeamId = teamIdMap.get(winner.teamId);
      const newPrizeId = prizeIdMap.get(winner.prizeId);
      if (!newTeamId || !newPrizeId) continue;

      await ctx.db.insert("prizeWinners", {
        eventId: newEventId,
        prizeId: newPrizeId,
        teamId: newTeamId,
        placement: winner.placement,
        notes: winner.notes,
        selectedAt: winner.selectedAt,
        selectedBy: winner.selectedBy,
      });
    }

    for (const vote of rankedVotes) {
      const rankedTeamIds = vote.rankedTeamIds
        .map((teamId) => teamIdMap.get(teamId))
        .filter((teamId): teamId is Id<"teams"> => !!teamId);

      await ctx.db.insert("rankedVotes", {
        eventId: newEventId,
        voterUserId: vote.voterUserId,
        rankedTeamIds,
        submittedAt: vote.submittedAt,
        updatedAt: vote.updatedAt,
      });
    }

    for (const appreciation of appreciations) {
      const newTeamId = teamIdMap.get(appreciation.teamId);
      if (!newTeamId) continue;

      await ctx.db.insert("appreciations", {
        eventId: newEventId,
        teamId: newTeamId,
        attendeeId: appreciation.attendeeId,
        fingerprintKey: appreciation.fingerprintKey,
        ipAddress: appreciation.ipAddress,
        userAgent: appreciation.userAgent,
        timestamp: appreciation.timestamp,
        reviewStatus: appreciation.reviewStatus,
        riskScore: appreciation.riskScore,
        riskReasons: appreciation.riskReasons,
        reviewedAt: appreciation.reviewedAt,
        reviewedBy: appreciation.reviewedBy,
        reviewNote: appreciation.reviewNote,
      });
    }

    const winnerUpdates: {
      overallWinner?: Id<"teams">;
      categoryWinners?: Array<{ category: string; teamId: Id<"teams"> }>;
    } = {};

    if (event.overallWinner) {
      const newOverallWinner = teamIdMap.get(event.overallWinner);
      if (newOverallWinner) {
        winnerUpdates.overallWinner = newOverallWinner;
      }
    }

    if (event.categoryWinners) {
      winnerUpdates.categoryWinners = event.categoryWinners
        .map((winner) => {
          const newTeamId = teamIdMap.get(winner.teamId);
          return newTeamId
            ? { category: winner.category, teamId: newTeamId }
            : null;
        })
        .filter(
          (winner): winner is { category: string; teamId: Id<"teams"> } =>
            winner !== null,
        );
    }

    if (Object.keys(winnerUpdates).length > 0) {
      await ctx.db.patch(newEventId, winnerUpdates);
    }

    return newEventId;
  },
});

export const updateEventCategories = mutation({
  args: {
    eventId: v.id("events"),
    categories: v.array(
      v.object({
        name: v.string(),
        weight: v.number(),
        optOutAllowed: v.optional(v.boolean()),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    await ctx.db.patch(args.eventId, { categories: args.categories });
    return null;
  },
});

/**
 * Saves rubric categories, cohort setting, and judge code together. Convex
 * commits all three or none, so organizers never see a half-applied setup.
 */
export const updateJudgingSettings = mutation({
  args: {
    eventId: v.id("events"),
    categories: v.array(
      v.object({
        name: v.string(),
        weight: v.number(),
        optOutAllowed: v.optional(v.boolean()),
      }),
    ),
    enableCohorts: v.boolean(),
    judgeCode: v.union(v.string(), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const event = await ctx.db.get(args.eventId);
    if (!event) throw eventNotFound();
    if (!isHackathonMode(event.mode)) {
      throw appError("judging_unsupported_mode", "validation", "Judging settings are only available for hackathon events");
    }
    if (event.scoringLockedAt) {
      throw appError("scoring_locked", "lifecycle", "Judging settings are locked while scoring is locked");
    }
    const existingScore = await ctx.db
      .query("scores")
      .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
      .first();
    if (existingScore) {
      throw appError("scoring_started", "lifecycle", "Judging settings are locked once scoring has started");
    }

    const categories = args.categories.map((category) => ({
      ...category,
      name: category.name.trim(),
    }));
    if (categories.length === 0 || categories.some((category) => !category.name)) {
      throw appError("category_name_required", "validation", "Every judging category must have a name");
    }
    const names = new Set(categories.map((category) => category.name.toLowerCase()));
    if (names.size !== categories.length) {
      throw appError("duplicate_category_names", "validation", "Judging category names must be unique");
    }
    if (categories.some((category) => !Number.isFinite(category.weight) || category.weight < 0)) {
      throw appError("invalid_category_weight", "validation", "Judging category weights must be zero or more");
    }

    const judgeCode = parseJudgeCodeSetting(args.judgeCode);
    await ctx.db.patch(args.eventId, {
      categories,
      enableCohorts: args.enableCohorts,
      judgeCode,
    });
    if (shouldInvalidateJudgeCodeState(event.judgeCode, judgeCode)) {
      await invalidateJudgeCodeState(ctx, args.eventId);
    }
    return null;
  },
});

export const updateEventCourseCodes = mutation({
  args: {
    eventId: v.id("events"),
    courseCodes: v.array(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const event = await ctx.db.get(args.eventId);
    if (!event) throw new Error("Event not found");
    if (!isDemoDayMode(event.mode)) {
      throw new Error("Course codes are only available for Demo Day events");
    }

    const courseCodes = Array.from(
      new Set(
        args.courseCodes
          .map((code) => code.trim().toUpperCase().replace(/\s+/g, ""))
          .filter(Boolean),
      ),
    );

    await ctx.db.patch(args.eventId, { courseCodes });
    return null;
  },
});

export const updateEventCohorts = mutation({
  args: {
    eventId: v.id("events"),
    enableCohorts: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    await ctx.db.patch(args.eventId, { enableCohorts: args.enableCohorts });
    return null;
  },
});

export function assertEventModeChangeAllowed(state: {
  hasTeams: boolean;
  hasActivity: boolean;
}) {
  if (state.hasTeams || state.hasActivity) {
    throw new Error(
      "Event format can't change once teams, projects, scores, ballots, or appreciations exist. Clone the event to try another format.",
    );
  }
}

export const updateEventMode = mutation({
  args: {
    eventId: v.id("events"),
    mode: EVENT_MODE_VALIDATOR,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const event = await ctx.db.get(args.eventId);
    if (!event) {
      throw new Error("Event not found");
    }

    const currentMode = getEventMode(event.mode);
    const nextMode = getEventMode(args.mode);
    if (currentMode === nextMode) {
      return null;
    }

    // Changing format reinterprets teams, scores, ballots, and appreciations,
    // so it is only allowed while the event is still empty.
    const [team, score, ballot, appreciation] = await Promise.all([
      ctx.db
        .query("teams")
        .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
        .first(),
      ctx.db
        .query("scores")
        .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
        .first(),
      ctx.db
        .query("rankedVotes")
        .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
        .first(),
      ctx.db
        .query("appreciations")
        .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
        .first(),
    ]);
    assertEventModeChangeAllowed({
      hasTeams: team !== null,
      hasActivity: score !== null || ballot !== null || appreciation !== null,
    });

    const updates: {
      mode: typeof nextMode;
      categories?: typeof event.categories;
      tracks?: string[];
      judgeCode?: string;
      enableCohorts?: boolean;
      courseCodes?: string[];
      categoryWinners?: typeof event.categoryWinners;
      resultsReleased?: boolean;
    } = { mode: nextMode };

    if (isCodeAndTellMode(nextMode)) {
      const prizes = await ctx.db
        .query("prizes")
        .withIndex("by_event", (q) => q.eq("eventId", args.eventId))
        .collect();
      await Promise.all(prizes.map((prize) => ctx.db.delete(prize._id)));

      updates.categories = [];
      updates.tracks = [];
      updates.judgeCode = "";
      updates.enableCohorts = false;
      updates.courseCodes = [];
      updates.categoryWinners = [];
      updates.resultsReleased = false;
    } else if (isDemoDayMode(nextMode)) {
      updates.judgeCode = "";
      updates.enableCohorts = false;
      updates.tracks = [];
    } else {
      updates.courseCodes = [];
    }

    await ctx.db.patch(args.eventId, updates);
    if (
      updates.judgeCode !== undefined &&
      shouldInvalidateJudgeCodeState(event.judgeCode, updates.judgeCode)
    ) {
      await invalidateJudgeCodeState(ctx, args.eventId);
    }
    return null;
  },
});

export const updateEventDetails = mutation({
  args: {
    eventId: v.id("events"),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
    judgeCode: v.optional(v.union(v.string(), v.null())),
    appreciationBudgetPerAttendee: v.optional(v.number()),
    appreciationMaxPerTeam: v.optional(v.number()),
    captchaEnabled: v.optional(v.boolean()),
    venueLocationEnabled: v.optional(v.boolean()),
    venueLatitude: v.optional(v.union(v.number(), v.null())),
    venueLongitude: v.optional(v.union(v.number(), v.null())),
    venueRadiusMeters: v.optional(v.union(v.number(), v.null())),
    tracks: v.optional(v.array(v.string())),
    codeAndTellMaxBallots: v.optional(v.union(v.number(), v.null())),
    hidden: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);

    const event = await ctx.db.get(args.eventId);
    if (!event) {
      throw new Error("Event not found");
    }

    const updates: {
      name?: string;
      description?: string;
      startDate?: number;
      endDate?: number;
      judgeCode?: string;
      appreciationBudgetPerAttendee?: number;
      appreciationMaxPerTeam?: number;
      captchaEnabled?: boolean;
      venueLocationEnabled?: boolean;
      venueLatitude?: number | undefined;
      venueLongitude?: number | undefined;
      venueRadiusMeters?: number | undefined;
      tracks?: string[];
      codeAndTellMaxBallots?: number | undefined;
      hidden?: boolean;
    } = {};
    if (args.name !== undefined) updates.name = args.name;
    if (args.description !== undefined) updates.description = args.description;
    if (args.startDate !== undefined) updates.startDate = args.startDate;
    if (args.endDate !== undefined) updates.endDate = args.endDate;
    if (args.tracks !== undefined) updates.tracks = args.tracks;
    if (args.hidden !== undefined) updates.hidden = args.hidden;
    if (args.captchaEnabled !== undefined) {
      updates.captchaEnabled = args.captchaEnabled;
    }
    if (args.venueLocationEnabled !== undefined) {
      updates.venueLocationEnabled = args.venueLocationEnabled;
    }
    if (args.venueLatitude !== undefined) {
      updates.venueLatitude = args.venueLatitude ?? undefined;
    }
    if (args.venueLongitude !== undefined) {
      updates.venueLongitude = args.venueLongitude ?? undefined;
    }
    if (args.venueRadiusMeters !== undefined) {
      updates.venueRadiusMeters =
        args.venueRadiusMeters === null
          ? undefined
          : Math.max(1, Math.round(args.venueRadiusMeters));
    }
    if (args.judgeCode !== undefined) {
      // Treat null as a request to clear the judge code, which closes judging.
      updates.judgeCode = parseJudgeCodeSetting(args.judgeCode);
    }
    if (args.appreciationBudgetPerAttendee !== undefined) {
      updates.appreciationBudgetPerAttendee = Math.max(
        0,
        args.appreciationBudgetPerAttendee,
      );
    }
    if (args.appreciationMaxPerTeam !== undefined) {
      updates.appreciationMaxPerTeam = Math.max(
        0,
        Math.floor(args.appreciationMaxPerTeam),
      );
    }

    if (args.codeAndTellMaxBallots !== undefined) {
      if (!isCodeAndTellMode(event.mode)) {
        throw new Error("Ballot cap only applies to Code & Tell events");
      }
      if (computeEventStatus(event) === "past") {
        throw new Error(
          "Ballot cap cannot be changed after the event has ended",
        );
      }
      if (args.codeAndTellMaxBallots === null) {
        updates.codeAndTellMaxBallots = undefined;
      } else {
        const n = Math.floor(args.codeAndTellMaxBallots);
        if (!Number.isFinite(n) || n < 1) {
          throw new Error("Ballot cap must be a whole number of at least 1");
        }
        updates.codeAndTellMaxBallots = n;
      }
    }

    if (Object.keys(updates).length > 0) {
      await ctx.db.patch(args.eventId, updates);
      if (
        updates.judgeCode !== undefined &&
        shouldInvalidateJudgeCodeState(event.judgeCode, updates.judgeCode)
      ) {
        await invalidateJudgeCodeState(ctx, args.eventId);
      }
    }
    return null;
  },
});

export const setScoringLock = mutation({
  args: {
    eventId: v.id("events"),
    locked: v.boolean(),
    reason: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const adminId = await requireAdmin(ctx);

    const event = await ctx.db.get(args.eventId);
    if (!event) throw eventNotFound();

    if (!isHackathonMode(event.mode)) {
      throw appError("scoring_lock_unsupported_mode", "validation", "Scoring lock is only available for hackathon events");
    }

    if (args.locked) {
      await ctx.db.patch(args.eventId, {
        scoringLockedAt: Date.now(),
        scoringLockedBy: adminId,
        scoringLockReason: args.reason?.trim() || undefined,
      });
    } else {
      // Released results are computed live from scores, so reopening scoring
      // would let published numbers change underneath readers.
      if (event.resultsReleased) {
        throw appError("results_released", "lifecycle", "Withdraw results before unlocking scoring");
      }
      await ctx.db.patch(args.eventId, {
        scoringLockedAt: undefined,
        scoringLockedBy: undefined,
        scoringLockReason: undefined,
      });
    }
    return null;
  },
});

export const isUserAdmin = query({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => await isAdmin(ctx),
});

export const getAdminInsights = query({
  args: {
    eventId: v.optional(v.id("events")),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.union(
    v.null(),
    v.object({
      eventName: v.string(),
      totalEvents: v.number(),
      upcomingEvents: v.number(),
      activeEvents: v.number(),
      pastEvents: v.number(),
      judgeRegistrations: v.number(),
      judgeRegistrationsWithScores: v.number(),
      totalScoreSubmissions: v.number(),
      totalBallotsSubmitted: v.number(),
      uniqueVoters: v.number(),
      totalAppreciations: v.number(),
      uniqueAppreciators: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const userIsAdmin = await isAdmin(ctx);
    if (!userIsAdmin) {
      return null;
    }

    let event = args.eventId ? await ctx.db.get(args.eventId) : null;
    if (!event) {
      const statusPriority: Array<"active" | "upcoming" | "past"> = [
        "active",
        "upcoming",
        "past",
      ];

      for (const status of statusPriority) {
        const candidate = await ctx.db
          .query("events")
          .withIndex("by_status", (q) => q.eq("status", status))
          .first();
        if (candidate) {
          event = candidate;
          break;
        }
      }
    }

    if (!event) {
      return null;
    }

    const pageSize = Math.max(1, args.paginationOpts.numItems);
    const eventStatus = computeEventStatus(event);
    const targetEventId = event._id;

    let judgeRegistrations = 0;
    let totalScoreSubmissions = 0;
    let totalBallotsSubmitted = 0;
    let totalAppreciations = 0;

    const uniqueJudgesWithScores = new Set<Id<"judges">>();
    const uniqueVoterIds = new Set<Id<"users">>();
    const uniqueAppreciatorIds = new Set<string>();

    let judgesCursor: string | null = null;
    do {
      const page = await ctx.db
        .query("judges")
        .withIndex("by_event", (q) => q.eq("eventId", targetEventId))
        .paginate({ numItems: pageSize, cursor: judgesCursor });
      judgeRegistrations += page.page.length;
      judgesCursor = page.isDone ? null : page.continueCursor;
    } while (judgesCursor !== null);

    let scoresCursor: string | null = null;
    do {
      const page = await ctx.db
        .query("scores")
        .withIndex("by_event", (q) => q.eq("eventId", targetEventId))
        .paginate({ numItems: pageSize, cursor: scoresCursor });
      totalScoreSubmissions += page.page.length;
      for (const score of page.page) {
        uniqueJudgesWithScores.add(score.judgeId);
      }
      scoresCursor = page.isDone ? null : page.continueCursor;
    } while (scoresCursor !== null);

    let rankedVotesCursor: string | null = null;
    do {
      const page = await ctx.db
        .query("rankedVotes")
        .withIndex("by_event", (q) => q.eq("eventId", targetEventId))
        .paginate({ numItems: pageSize, cursor: rankedVotesCursor });
      totalBallotsSubmitted += page.page.length;
      for (const vote of page.page) {
        uniqueVoterIds.add(vote.voterUserId);
      }
      rankedVotesCursor = page.isDone ? null : page.continueCursor;
    } while (rankedVotesCursor !== null);

    let appreciationsCursor: string | null = null;
    do {
      const page = await ctx.db
        .query("appreciations")
        .withIndex("by_event", (q) => q.eq("eventId", targetEventId))
        .paginate({ numItems: pageSize, cursor: appreciationsCursor });
      totalAppreciations += page.page.length;
      for (const appreciation of page.page) {
        uniqueAppreciatorIds.add(appreciation.attendeeId);
      }
      appreciationsCursor = page.isDone ? null : page.continueCursor;
    } while (appreciationsCursor !== null);

    return {
      eventName: event.name,
      totalEvents: 1,
      upcomingEvents: eventStatus === "upcoming" ? 1 : 0,
      activeEvents: eventStatus === "active" ? 1 : 0,
      pastEvents: eventStatus === "past" ? 1 : 0,
      judgeRegistrations,
      judgeRegistrationsWithScores: uniqueJudgesWithScores.size,
      totalScoreSubmissions,
      totalBallotsSubmitted,
      uniqueVoters: uniqueVoterIds.size,
      totalAppreciations,
      uniqueAppreciators: uniqueAppreciatorIds.size,
    };
  },
});
