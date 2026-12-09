import type { Id } from "../../../../../convex/_generated/dataModel";
import { supportsAutomaticEntry } from "../../../../../shared/prizeEntries";
import { formatDateTimeInput } from "../../../../lib/dateTimeInput";
import type { EventMode } from "../../../../lib/eventModes";
import {
  formatRubricPercent,
  getRubricPercentages,
  getRubricPercentTotal,
  isRubricPercentTotalValid,
  rubricPercentToWeight,
} from "../../../../lib/scoringWeights";

export type PrizeType = "general" | "track" | "sponsor" | "track_sponsor";
export type PrizeScoreBasis = "overall" | "categories" | "none";

export type CategoryDraft = {
  name: string;
  weight: number;
  rubricPercent: number;
  optOutAllowed?: boolean;
};

export type PrizeDraft = {
  prizeId?: Id<"prizes">;
  name: string;
  description: string;
  type: PrizeType;
  track: string;
  entryMode: "automatic" | "opt_in";
  sponsorName: string;
  scoreBasis: PrizeScoreBasis;
  scoreCategoryNames: string[];
  isActive: boolean;
  sortOrder: number;
};

export const PRIZE_TYPE_LABELS: Record<PrizeType, string> = {
  general: "General",
  track: "Track",
  sponsor: "Sponsor",
  track_sponsor: "Track and sponsor",
};

export const PRIZE_SCORE_LABELS: Record<PrizeScoreBasis, string> = {
  overall: "Overall score",
  categories: "Specific categories",
  none: "No score hint",
};

export function createPrizeDraft(sortOrder: number, overrides?: Partial<PrizeDraft>): PrizeDraft {
  return {
    name: "",
    description: "",
    type: "general",
    track: "",
    entryMode: "opt_in",
    sponsorName: "",
    scoreBasis: "none",
    scoreCategoryNames: [],
    isActive: true,
    sortOrder,
    ...overrides,
  };
}

export function normalizePrizeDraftsForSave(prizes: PrizeDraft[]) {
  return prizes
    .map((prize, index) => ({
      prizeId: prize.prizeId,
      name: prize.name.trim(),
      description: prize.description.trim() || undefined,
      type: prize.type,
      track: prize.track.trim() || undefined,
      entryMode: supportsAutomaticEntry(prize.type) ? prize.entryMode : ("opt_in" as const),
      sponsorName: prize.sponsorName.trim() || undefined,
      scoreBasis: prize.scoreBasis,
      scoreCategoryNames:
        prize.scoreBasis === "categories" ? prize.scoreCategoryNames.filter(Boolean) : undefined,
      isActive: prize.isActive,
      sortOrder: prize.sortOrder ?? index,
    }))
    .filter((prize) => prize.name.length > 0);
}

// ---------- The settings form ----------

export type SettingsSection = "format" | "details" | "judging" | "voting" | "prizes";
export const SETTINGS_SECTIONS: SettingsSection[] = ["format", "details", "judging", "voting", "prizes"];
export const SETTINGS_SECTION_LABELS: Record<SettingsSection, string> = {
  format: "format",
  details: "event details",
  judging: "judging settings",
  voting: "voting settings",
  prizes: "prizes",
};

export type FormatForm = { mode: EventMode };
export type DetailsForm = {
  name: string;
  description: string;
  start: string;
  end: string;
  hidden: boolean;
  /** Comma-separated; hackathon only. Saved with the details. */
  tracks: string;
};
export type JudgingForm = {
  categories: CategoryDraft[];
  enableCohorts: boolean;
  judgeCode: string;
};
export type VotingForm = {
  budget: number;
  maxPerTeam: number;
  captchaEnabled: boolean;
  venueLocationEnabled: boolean;
  venueLatitude: string;
  venueLongitude: string;
  venueRadiusMeters: number;
  codeAndTellMaxBallots: string;
};
export type SettingsForm = {
  format: FormatForm;
  details: DetailsForm;
  judging: JudgingForm;
  voting: VotingForm;
  prizes: PrizeDraft[];
};

/** Which sections of the form apply to an event format. */
export function sectionsForMode(mode: EventMode): SettingsSection[] {
  if (mode === "hackathon") return ["format", "details", "judging", "prizes"];
  return ["format", "details", "voting"];
}

/** Order-insensitive serialization so key order never looks like an edit. */
export function stableKey(value: unknown): string {
  return JSON.stringify(value, (_key, inner) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.keys(inner)
            .sort()
            .map((key) => [key, (inner as Record<string, unknown>)[key]]),
        )
      : inner,
  );
}

type EventLike = {
  mode?: EventMode | null;
  name?: string;
  description?: string;
  startDate: number;
  endDate: number;
  hidden?: boolean;
  tracks?: string[];
  categories?: Array<string | { name: string; weight?: number; optOutAllowed?: boolean }>;
  enableCohorts?: boolean;
  judgeCode?: string | null;
  appreciationBudgetPerAttendee?: number;
  appreciationMaxPerTeam?: number;
  captchaEnabled?: boolean;
  venueLocationEnabled?: boolean;
  venueLatitude?: number;
  venueLongitude?: number;
  venueRadiusMeters?: number;
  codeAndTellMaxBallots?: number;
};

export function deriveSettingsForm(event: EventLike, mode: EventMode): Omit<SettingsForm, "prizes"> {
  const categories = event.categories ?? [];
  return {
    format: { mode },
    details: {
      name: event.name || "",
      description: event.description || "",
      start: formatDateTimeInput(event.startDate),
      end: formatDateTimeInput(event.endDate),
      hidden: Boolean(event.hidden),
      tracks: event.tracks?.join(", ") || "",
    },
    judging: {
      categories: getRubricPercentages(
        categories.map((cat) => ({
          name: typeof cat === "string" ? cat : cat.name,
          weight: typeof cat === "string" ? 1 : (cat.weight ?? 1),
        })),
      ).map((category, index) => {
        const source = categories[index];
        return {
          name: category.name,
          weight: category.weight,
          rubricPercent: category.percent,
          optOutAllowed: typeof source === "string" ? false : (source?.optOutAllowed ?? false),
        };
      }),
      enableCohorts: !!event.enableCohorts,
      judgeCode: event.judgeCode || "",
    },
    voting: {
      budget: typeof event.appreciationBudgetPerAttendee === "number" ? event.appreciationBudgetPerAttendee : 100,
      maxPerTeam: typeof event.appreciationMaxPerTeam === "number" ? event.appreciationMaxPerTeam : 10,
      captchaEnabled: event.captchaEnabled === true,
      venueLocationEnabled: event.venueLocationEnabled === true,
      venueLatitude: typeof event.venueLatitude === "number" ? String(event.venueLatitude) : "",
      venueLongitude: typeof event.venueLongitude === "number" ? String(event.venueLongitude) : "",
      venueRadiusMeters: typeof event.venueRadiusMeters === "number" ? event.venueRadiusMeters : 100,
      codeAndTellMaxBallots:
        typeof event.codeAndTellMaxBallots === "number" ? String(event.codeAndTellMaxBallots) : "",
    },
  };
}

type PrizeLike = {
  _id: Id<"prizes">;
  name?: string;
  description?: string;
  type?: PrizeType;
  entryMode?: "automatic" | "opt_in";
  track?: string;
  sponsorName?: string;
  scoreBasis?: PrizeScoreBasis;
  scoreCategoryNames?: string[];
  isActive?: boolean;
  sortOrder?: number;
};

export function derivePrizeDrafts(eventPrizes: PrizeLike[]): PrizeDraft[] {
  return eventPrizes.map((prize, index) =>
    createPrizeDraft(index, {
      prizeId: prize._id,
      name: prize.name || "",
      description: prize.description || "",
      type: prize.type || "general",
      entryMode: prize.entryMode ?? "opt_in",
      track: prize.track || "",
      sponsorName: prize.sponsorName || "",
      scoreBasis: prize.scoreBasis || "none",
      scoreCategoryNames: prize.scoreCategoryNames || [],
      isActive: prize.isActive !== false,
      sortOrder: prize.sortOrder ?? index,
    }),
  );
}

export function splitList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Tracks shown to teams: explicit tracks, or the rubric categories when none are set. */
export function effectiveTracks(form: Pick<SettingsForm, "details" | "judging">): string[] {
  const explicit = splitList(form.details.tracks);
  if (explicit.length > 0) return explicit;
  return form.judging.categories.map((category) => category.name.trim()).filter(Boolean);
}

// ---------- Validation ----------

export type SettingsErrors = Partial<Record<string, string>>;

/**
 * Field-level problems that would make a save fail. Keys are
 * `<section>.<field>`; the form shows each one next to its field.
 */
export function validateSettings(
  form: SettingsForm,
  sections: SettingsSection[],
  options: { mode: EventMode; ended: boolean },
): SettingsErrors {
  const errors: SettingsErrors = {};
  if (sections.includes("details")) {
    if (!form.details.name.trim()) errors["details.name"] = "Enter a name.";
    const start = Date.parse(form.details.start);
    const end = Date.parse(form.details.end);
    if (!form.details.start || Number.isNaN(start)) errors["details.start"] = "Choose a start date and time.";
    if (!form.details.end || Number.isNaN(end)) errors["details.end"] = "Choose an end date and time.";
    else if (!Number.isNaN(start) && end < start) errors["details.end"] = "End must be after the start.";
  }
  if (sections.includes("judging") && options.mode === "hackathon") {
    const named = form.judging.categories.filter((category) => category.name.trim());
    if (named.length === 0) {
      errors["judging.categories"] = "Add at least one category with a name.";
    } else {
      const total = getRubricPercentTotal(named);
      if (!isRubricPercentTotalValid(total)) {
        errors["judging.categories"] = `Percentages must add up to 100%. They add up to ${formatRubricPercent(total)}.`;
      }
    }
  }
  if (sections.includes("voting")) {
    if (options.mode === "demo_day" && form.voting.venueLocationEnabled) {
      const lat = Number(form.voting.venueLatitude);
      const lng = Number(form.voting.venueLongitude);
      if (form.voting.venueLatitude.trim() === "" || !Number.isFinite(lat)) {
        errors["voting.venueLatitude"] = "Enter the venue latitude.";
      }
      if (form.voting.venueLongitude.trim() === "" || !Number.isFinite(lng)) {
        errors["voting.venueLongitude"] = "Enter the venue longitude.";
      }
    }
    if (options.mode === "code_and_tell" && !options.ended) {
      const raw = form.voting.codeAndTellMaxBallots.trim();
      if (raw !== "" && (!/^\d+$/.test(raw) || Number.parseInt(raw, 10) < 1)) {
        errors["voting.codeAndTellMaxBallots"] = "Use a whole number of at least 1, or leave it empty.";
      }
    }
  }
  if (sections.includes("prizes") && options.mode === "hackathon") {
    if (normalizePrizeDraftsForSave(form.prizes).length === 0) {
      errors["prizes"] = "Add at least one prize with a name.";
    }
  }
  return errors;
}

export function categoriesForSave(categories: CategoryDraft[]) {
  const cleaned = categories
    .map((cat) => ({
      name: cat.name.trim(),
      rubricPercent: Math.max(0, Number(cat.rubricPercent) || 0),
      optOutAllowed: cat.optOutAllowed ?? false,
    }))
    .filter((cat) => cat.name.length > 0);
  return cleaned.map((cat) => ({
    name: cat.name,
    weight: rubricPercentToWeight(cat.rubricPercent, cleaned.length),
    optOutAllowed: cat.optOutAllowed,
  }));
}
