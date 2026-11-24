import { describe, expect, it } from "vitest";
import { splitTeamName } from "../../../src/lib/teamTitle";

describe("splitTeamName", () => {
  it("splits the client from the project at the first colon", () => {
    expect(splitTeamName("Salesforce: Dynamic Knowledge Graph")).toEqual({
      client: "Salesforce",
      project: "Dynamic Knowledge Graph",
    });
    expect(splitTeamName("GBH: Lawsuits: Phase 2")).toEqual({ client: "GBH", project: "Lawsuits: Phase 2" });
  });

  it("treats a name without a client as just the project", () => {
    expect(splitTeamName("Sapling")).toEqual({ project: "Sapling" });
    expect(splitTeamName("Time 10:30")).toEqual({ project: "Time 10:30" });
    expect(splitTeamName(": Untitled")).toEqual({ project: ": Untitled" });
    expect(splitTeamName("Client: ")).toEqual({ project: "Client:" });
  });
});
