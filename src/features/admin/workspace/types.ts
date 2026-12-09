import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import type { EventMode } from "../../../lib/eventModes";

/**
 * `events.getEvent` is typed `any` on the server, so the workspace states the
 * shape it relies on: the stored event, its computed status, resolved format,
 * and the event's teams.
 */
export type WorkspaceEvent = Omit<Doc<"events">, "mode" | "status"> & {
  mode: EventMode;
  status: "upcoming" | "active" | "past";
  teams: Array<Doc<"teams">>;
};

export type EventPrizes = NonNullable<FunctionReturnType<typeof api.prizes.listEventPrizes>>;

/** The four places an organizer works in. Same set for every format. */
export type WorkspaceSection = "overview" | "projects" | "results" | "settings";
export type ResultsView = "rankings" | "winners";
