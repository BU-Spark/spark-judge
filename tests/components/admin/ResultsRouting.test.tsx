import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import {
  resolveWorkspaceLocation,
  useWorkspaceLocation,
} from "../../../src/features/admin/workspace/useWorkspaceLocation";

function Workspace() {
  const { section, view, choosing, go } = useWorkspaceLocation();
  const location = useLocation();
  return (
    <>
      <p>{`${section}:${view ?? "default"}:${choosing ? "choosing" : "idle"}`}</p>
      <output>{location.search}</output>
      <button onClick={() => go("results", { view: "rankings" })}>Rankings</button>
      <button onClick={() => go("results", { view: "winners", choosing: true })}>Choose</button>
      <button onClick={() => go("results", { view: "winners" })}>Review</button>
    </>
  );
}

describe("Results routes", () => {
  it.each([
    ["?tab=winners", "results:winners:idle"],
    ["?tab=results", "results:default:idle"],
    ["?tab=scores", "results:rankings:idle"],
    ["?tab=scores&scoresView=winners", "results:winners:choosing"],
    ["?tab=results&resultView=choose", "results:default:choosing"],
  ])("resolves %s", (query, expected) => {
    const resolved = resolveWorkspaceLocation(new URLSearchParams(query));
    expect(`${resolved.section}:${resolved.view ?? "default"}:${resolved.choosing ? "choosing" : "idle"}`).toBe(
      expected,
    );
  });

  it("keeps rankings, selection, and review within the canonical Results URL", () => {
    render(
      <MemoryRouter initialEntries={["/admin/events/e?tab=results"]}>
        <Workspace />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Choose" }));
    expect(screen.getByRole("status").textContent).toBe("?tab=results&view=winners&resultView=choose");
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByRole("status").textContent).toBe("?tab=results&view=winners");
    fireEvent.click(screen.getByRole("button", { name: "Rankings" }));
    expect(screen.getByText("results:rankings:idle")).toBeInTheDocument();
  });
});
