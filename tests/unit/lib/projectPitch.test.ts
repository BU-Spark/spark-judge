import { describe, expect, it } from "vitest";
import { projectPitch } from "../../../src/lib/projectPitch";

describe("projectPitch", () => {
  it("uses the first paragraph with text and drops Markdown syntax", () => {
    expect(
      projectPitch("# AgriSense\n\n**Soil** sensing for [community gardens](https://x.dev).\n\nMore detail."),
    ).toBe("Soil sensing for community gardens.");
    expect(projectPitch("## Inspiration\nGardeners overwater.\n\n## What it does")).toBe(
      "Gardeners overwater.",
    );
    expect(projectPitch("![logo](a.png)\n\n- **Soil** sensing for [gardens](https://x.dev)")).toBe(
      "Soil sensing for gardens",
    );
  });

  it("shortens long text at a word boundary", () => {
    const pitch = projectPitch("word ".repeat(100), 40);
    expect(pitch.length).toBeLessThanOrEqual(41);
    expect(pitch.endsWith("word…")).toBe(true);
  });

  it("returns an empty string when there is nothing to show", () => {
    expect(projectPitch(undefined)).toBe("");
    expect(projectPitch("```\ncode\n```")).toBe("");
  });
});
