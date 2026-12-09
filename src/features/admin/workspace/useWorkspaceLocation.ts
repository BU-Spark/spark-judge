import { useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import type { ResultsView, WorkspaceSection } from "./types";

type Resolved = {
  section: WorkspaceSection;
  /** Explicit Results view from the URL, or null to use the event's default. */
  view: ResultsView | null;
  /** Winner selection is open. */
  choosing: boolean;
  /** Element id to scroll to once the section renders. */
  anchor: string | null;
  /** True when the URL used an old tab name and should be rewritten. */
  legacy: boolean;
};

/**
 * Reads the workspace location from the query string. Old links from the
 * six-tab layout (`details`, `teams`, `setup`, `prizes`, `scores`, `winners`,
 * `scoresView=winners`) still land on the right place.
 */
export function resolveWorkspaceLocation(params: URLSearchParams): Resolved {
  const tab = params.get("tab");
  const choosing = params.get("resultView") === "choose" || params.get("scoresView") === "winners";
  const viewParam = params.get("view");
  const view: ResultsView | null = viewParam === "rankings" || viewParam === "winners" ? viewParam : null;
  const anchor = params.get("focus");

  switch (tab) {
    case null:
    case "overview":
    case "projects":
    case "results":
    case "settings":
      return {
        section: (tab as WorkspaceSection | null) ?? "overview",
        view,
        choosing,
        anchor,
        legacy: params.has("scoresView"),
      };
    case "details":
      return { section: "settings", view: null, choosing: false, anchor, legacy: true };
    case "prizes":
      return { section: "settings", view: null, choosing: false, anchor: "settings-prizes", legacy: true };
    case "teams":
    case "setup":
      return { section: "projects", view: null, choosing: false, anchor, legacy: true };
    case "scores":
      return choosing
        ? { section: "results", view: "winners", choosing: true, anchor, legacy: true }
        : { section: "results", view: "rankings", choosing: false, anchor, legacy: true };
    case "winners":
      return { section: "results", view: "winners", choosing, anchor, legacy: true };
    default:
      return { section: "overview", view: null, choosing: false, anchor: null, legacy: true };
  }
}

export function workspaceSearch(location: {
  section: WorkspaceSection;
  view?: ResultsView | null;
  choosing?: boolean;
  focus?: string | null;
}): string {
  const params = new URLSearchParams();
  params.set("tab", location.section);
  if (location.section === "results") {
    if (location.view) params.set("view", location.view);
    if (location.choosing) params.set("resultView", "choose");
  }
  if (location.focus) params.set("focus", location.focus);
  return `?${params.toString()}`;
}

export function useWorkspaceLocation() {
  const [searchParams, setSearchParams] = useSearchParams();
  const resolved = useMemo(() => resolveWorkspaceLocation(searchParams), [searchParams]);

  // Rewrite old tab names once so the address bar and history use the new ones.
  useEffect(() => {
    if (!resolved.legacy) return;
    setSearchParams(
      new URLSearchParams(
        workspaceSearch({
          section: resolved.section,
          view: resolved.view,
          choosing: resolved.choosing,
          focus: resolved.anchor,
        }).slice(1),
      ),
      { replace: true },
    );
  }, [resolved, setSearchParams]);

  const go = useCallback(
    (section: WorkspaceSection, options: { view?: ResultsView; choosing?: boolean; focus?: string } = {}) => {
      setSearchParams(new URLSearchParams(workspaceSearch({ section, ...options }).slice(1)));
    },
    [setSearchParams],
  );

  return { ...resolved, go };
}
