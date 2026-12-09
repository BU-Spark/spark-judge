import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { EventMode } from "../../../../lib/eventModes";
import { toRecoverableFailure, type RecoverableFailure } from "../../../../lib/operationOutcome";
import {
  SETTINGS_SECTIONS,
  categoriesForSave,
  derivePrizeDrafts,
  deriveSettingsForm,
  normalizePrizeDraftsForSave,
  sectionsForMode,
  splitList,
  stableKey,
  validateSettings,
  type SettingsErrors,
  type SettingsForm,
  type SettingsSection,
} from "./settingsModel";

type Baseline = { eventId: Id<"events">; sections: Partial<SettingsForm> };

export type SaveOutcome = { ok: true } | { ok: false; reason: "invalid" | "failed" };

/**
 * The whole Settings form as one draft with one save.
 *
 * Each section keeps a baseline (the server values it was hydrated from).
 * Server changes are applied silently to sections without unsaved edits;
 * sections with edits keep them, and `externallyChanged` lists them so the
 * page can offer "Load latest". Save writes only the sections that changed,
 * in a fixed order, and reports per-section failures without losing edits.
 */
export function useEventSettings({
  eventId,
  event,
  eventPrizes,
  mode,
  judgingEditable,
  ended,
}: {
  eventId: Id<"events">;
  event: Parameters<typeof deriveSettingsForm>[0] | null | undefined;
  eventPrizes: Parameters<typeof derivePrizeDrafts>[0] | undefined;
  mode: EventMode;
  /** False once judging has started or scoring is locked. */
  judgingEditable: boolean;
  ended: boolean;
}) {
  const updateEventDetails = useMutation(api.events.updateEventDetails);
  const updateJudgingSettings = useMutation(api.events.updateJudgingSettings);
  const updateEventMode = useMutation(api.events.updateEventMode);
  const saveEventPrizes = useMutation(api.prizes.saveEventPrizes);

  const [form, setForm] = useState<Partial<SettingsForm>>({});
  const [failures, setFailures] = useState<Partial<Record<SettingsSection, RecoverableFailure>>>({});
  const [errors, setErrors] = useState<SettingsErrors>({});
  const [saving, setSaving] = useState(false);
  // Bumped whenever a baseline changes so derived values recompute.
  const [baselineVersion, setBaselineVersion] = useState(0);

  const serverForm: Partial<SettingsForm> = useMemo(
    () => ({
      ...(event ? deriveSettingsForm(event, mode) : {}),
      ...(eventPrizes ? { prizes: derivePrizeDrafts(eventPrizes) } : {}),
    }),
    [event, eventPrizes, mode],
  );

  const formRef = useRef(form);
  formRef.current = form;
  const serverRef = useRef(serverForm);
  serverRef.current = serverForm;
  const baselineRef = useRef<Baseline | null>(null);
  const savingSectionsRef = useRef(new Set<SettingsSection>());
  const acceptNextServerRef = useRef(new Set<SettingsSection>());

  const setSection = useCallback(
    <K extends SettingsSection>(section: K, value: SettingsForm[K]) => {
      setForm((current) => ({ ...current, [section]: value }));
    },
    [],
  );

  // Hydrate once per event, then follow server changes where it's safe.
  useEffect(() => {
    let baseline = baselineRef.current;
    if (!baseline || baseline.eventId !== eventId) {
      baseline = { eventId, sections: {} };
      baselineRef.current = baseline;
      savingSectionsRef.current.clear();
      acceptNextServerRef.current.clear();
      setForm({});
      setFailures({});
      setErrors({});
    }
    let changed = false;
    const next: Partial<SettingsForm> = {};
    for (const section of SETTINGS_SECTIONS) {
      const server = serverForm[section];
      if (server === undefined) continue;
      const base = baseline.sections[section];
      if (base === undefined) {
        (next as Record<string, unknown>)[section] = server;
        (baseline.sections as Record<string, unknown>)[section] = server;
        changed = true;
        continue;
      }
      if (savingSectionsRef.current.has(section)) continue;
      const serverKey = stableKey(server);
      const baseKey = stableKey(base);
      if (serverKey === baseKey) continue;
      const localKey = stableKey(formRef.current[section]);
      if (acceptNextServerRef.current.has(section) || localKey === baseKey || localKey === serverKey) {
        acceptNextServerRef.current.delete(section);
        if (localKey !== serverKey) (next as Record<string, unknown>)[section] = server;
        (baseline.sections as Record<string, unknown>)[section] = server;
        changed = true;
      }
      // Otherwise keep the organizer's edits; `externallyChanged` offers a reload.
    }
    if (Object.keys(next).length > 0) setForm((current) => ({ ...current, ...next }));
    if (changed) setBaselineVersion((v) => v + 1);
  }, [serverForm, eventId]);

  const applicable = useMemo(() => sectionsForMode(form.format?.mode ?? mode), [form.format?.mode, mode]);
  const ready = applicable.every((section) => form[section] !== undefined);

  const dirtySections = useMemo(() => {
    const baseline = baselineRef.current;
    if (!baseline) return [];
    return applicable.filter((section) => {
      const local = form[section];
      const base = baseline.sections[section];
      return local !== undefined && base !== undefined && stableKey(local) !== stableKey(base);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, applicable, baselineVersion]);

  const externallyChanged = useMemo(() => {
    const baseline = baselineRef.current;
    if (!baseline || baseline.eventId !== eventId) return [];
    return SETTINGS_SECTIONS.filter((section) => {
      const server = serverForm[section];
      const base = baseline.sections[section];
      if (server === undefined || base === undefined) return false;
      if (savingSectionsRef.current.has(section) || acceptNextServerRef.current.has(section)) return false;
      const serverKey = stableKey(server);
      return serverKey !== stableKey(base) && serverKey !== stableKey(form[section]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverForm, form, eventId, baselineVersion]);

  const adoptServer = useCallback((sections: SettingsSection[]) => {
    const baseline = baselineRef.current;
    if (!baseline) return;
    const next: Partial<SettingsForm> = {};
    for (const section of sections) {
      const server = serverRef.current[section];
      if (server === undefined) continue;
      (next as Record<string, unknown>)[section] = server;
      (baseline.sections as Record<string, unknown>)[section] = server;
    }
    setForm((current) => ({ ...current, ...next }));
    setBaselineVersion((v) => v + 1);
  }, []);

  const discard = useCallback(() => {
    const baseline = baselineRef.current;
    if (!baseline) return;
    setForm({ ...baseline.sections });
    setErrors({});
    setFailures({});
  }, []);

  const markSaved = (section: SettingsSection) => {
    savingSectionsRef.current.delete(section);
    setFailures(({ [section]: _cleared, ...rest }) => rest);
    const baseline = baselineRef.current;
    if (!baseline) return;
    const server = serverRef.current[section];
    if (server !== undefined && stableKey(server) !== stableKey(baseline.sections[section])) {
      // The query already reflects the save: adopt the server's normalized values.
      (baseline.sections as Record<string, unknown>)[section] = server;
      setForm((current) => ({ ...current, [section]: server }));
    } else {
      // The query hasn't caught up; accept its next value for this section.
      acceptNextServerRef.current.add(section);
    }
    setBaselineVersion((v) => v + 1);
  };

  const markFailed = (section: SettingsSection, error: unknown, label: string) => {
    savingSectionsRef.current.delete(section);
    setFailures((current) => ({ ...current, [section]: toRecoverableFailure(error, `save ${label}`) }));
  };

  const saveSection = async (section: SettingsSection, draft: SettingsForm, nextMode: EventMode) => {
    switch (section) {
      case "format":
        await updateEventMode({ eventId, mode: draft.format.mode });
        return;
      case "details": {
        const d = draft.details;
        await updateEventDetails({
          eventId,
          name: d.name.trim(),
          description: d.description.trim(),
          startDate: Date.parse(d.start),
          endDate: Date.parse(d.end),
          hidden: d.hidden,
          ...(nextMode === "hackathon" ? { tracks: splitList(d.tracks) } : {}),
        });
        return;
      }
      case "judging":
        // One mutation: categories, cohorts, and judge code commit together or not at all.
        await updateJudgingSettings({
          eventId,
          categories: categoriesForSave(draft.judging.categories),
          enableCohorts: draft.judging.enableCohorts,
          judgeCode: draft.judging.judgeCode.trim() || null,
        });
        return;
      case "voting": {
        const v = draft.voting;
        if (nextMode === "demo_day") {
          await updateEventDetails({
            eventId,
            appreciationBudgetPerAttendee: Math.max(0, Math.round(v.budget)),
            appreciationMaxPerTeam: Math.max(0, Math.round(v.maxPerTeam)),
            captchaEnabled: v.captchaEnabled,
            venueLocationEnabled: v.venueLocationEnabled,
            venueLatitude: v.venueLatitude.trim() === "" ? null : Number(v.venueLatitude),
            venueLongitude: v.venueLongitude.trim() === "" ? null : Number(v.venueLongitude),
            venueRadiusMeters: v.venueLocationEnabled ? v.venueRadiusMeters : null,
          });
        } else if (nextMode === "code_and_tell") {
          const raw = v.codeAndTellMaxBallots.trim();
          await updateEventDetails({
            eventId,
            codeAndTellMaxBallots: raw === "" ? null : Number.parseInt(raw, 10),
          });
        }
        return;
      }
      case "prizes":
        await saveEventPrizes({ eventId, prizes: normalizePrizeDraftsForSave(draft.prizes) });
        return;
    }
  };

  const save = async (): Promise<SaveOutcome> => {
    const draft = formRef.current as SettingsForm;
    const nextMode = draft.format?.mode ?? mode;
    // Judging can't change once scoring has started; never send it then.
    const toSave = dirtySections.filter((section) => section !== "judging" || judgingEditable);
    const validation = validateSettings(draft, toSave, { mode: nextMode, ended });
    setErrors(validation);
    if (Object.keys(validation).length > 0) return { ok: false, reason: "invalid" };
    if (toSave.length === 0) return { ok: true };

    setSaving(true);
    let failed = false;
    try {
      // Format first so the other sections save against the right mode.
      for (const section of toSave) {
        savingSectionsRef.current.add(section);
        try {
          await saveSection(section, draft, nextMode);
          markSaved(section);
        } catch (error) {
          failed = true;
          markFailed(section, error, labelFor(section));
          if (section === "format") break;
        }
      }
    } finally {
      setSaving(false);
    }
    if (!failed) toast.success("Settings saved");
    return failed ? { ok: false, reason: "failed" } : { ok: true };
  };

  const dismissFailure = (section: SettingsSection) =>
    setFailures(({ [section]: _cleared, ...rest }) => rest);

  return {
    form: form as SettingsForm,
    ready,
    setSection,
    sections: applicable,
    dirtySections,
    externallyChanged,
    loadLatest: adoptServer,
    discard,
    save,
    saving,
    failures,
    dismissFailure,
    errors,
  };
}

function labelFor(section: SettingsSection) {
  return {
    format: "format",
    details: "event details",
    judging: "judging settings",
    voting: "voting settings",
    prizes: "prizes",
  }[section];
}
