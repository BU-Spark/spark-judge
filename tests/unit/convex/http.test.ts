import { describe, expect, it, vi } from "vitest";

import {
  DEMO_DAY_TURNSTILE_ACTION,
  getExpectedTurnstileHostname,
  isNetlifyPreviewOrigin,
  isWriteConflict,
  retryOnWriteConflict,
  validateTurnstileResponse,
} from "../../../convex/http";

describe("HTTP Turnstile validation", () => {
  it("requires the expected action and configured hostname", () => {
    const expectedHostname = ["hackjudge", "netlify", "app"].join(".");

    expect(
      validateTurnstileResponse(
        {
          success: true,
          action: DEMO_DAY_TURNSTILE_ACTION,
          hostname: expectedHostname,
        },
        expectedHostname,
      ),
    ).toEqual({ success: true });

    expect(
      validateTurnstileResponse({
        success: true,
        action: "other_action",
        hostname: expectedHostname,
      }, expectedHostname).success,
    ).toBe(false);
    expect(
      validateTurnstileResponse({
        success: true,
        action: DEMO_DAY_TURNSTILE_ACTION,
        hostname: "evil.example",
      }, expectedHostname).success,
    ).toBe(false);
  });

  it("derives the expected hostname from the configured site URL or an explicit hostname", () => {
    const siteUrlKey = ["SITE", "URL"].join("_");
    const expectedHostname = ["hackjudge", "netlify", "app"].join(".");

    expect(
      getExpectedTurnstileHostname({
        [siteUrlKey]: `https://${expectedHostname}`,
      }),
    ).toBe(expectedHostname);
    expect(
      getExpectedTurnstileHostname({ TURNSTILE_EXPECTED_HOSTNAME: "example.com" }),
    ).toBe("example.com");
  });
});

describe("retryOnWriteConflict", () => {
  const conflict = () =>
    new Error(
      'Documents read from or written to the "teams" table changed while this mutation was being run and on every subsequent retry.',
    );
  const noWait = { sleep: async () => {}, random: () => 0.5 };

  it("recognises Convex's write-conflict error and nothing else", () => {
    expect(isWriteConflict(conflict())).toBe(true);
    expect(isWriteConflict(new Error("ArgumentValidationError: Value does not match validator."))).toBe(false);
    expect(isWriteConflict("OptimisticConcurrencyControlFailure")).toBe(true);
  });

  it("runs the vote again after a conflict and returns its result", async () => {
    const run = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(conflict())
      .mockRejectedValueOnce(conflict())
      .mockResolvedValue("saved");

    await expect(retryOnWriteConflict(run, noWait)).resolves.toBe("saved");
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("waits longer before each further try", async () => {
    const waits: number[] = [];
    const run = vi.fn<() => Promise<string>>().mockRejectedValue(conflict());

    await expect(
      retryOnWriteConflict(run, { attempts: 4, random: () => 1, sleep: async (ms) => void waits.push(ms) }),
    ).rejects.toThrow("changed while this mutation was being run");

    expect(run).toHaveBeenCalledTimes(4);
    expect(waits).toEqual([80, 160, 320]);
  });

  it("does not retry other failures", async () => {
    const run = vi.fn<() => Promise<string>>().mockRejectedValue(new Error("Team not found"));

    await expect(retryOnWriteConflict(run, noWait)).rejects.toThrow("Team not found");
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("isNetlifyPreviewOrigin", () => {
  it("accepts this site's Netlify previews and nothing else", () => {
    expect(isNetlifyPreviewOrigin("https://dev--hackjudge.netlify.app")).toBe(true);
    expect(isNetlifyPreviewOrigin("https://6750aa1b2c--hackjudge.netlify.app")).toBe(true);
    expect(isNetlifyPreviewOrigin("https://dev--otherjudge.netlify.app")).toBe(false);
    expect(isNetlifyPreviewOrigin("https://dev--hackjudge.netlify.app.evil.example")).toBe(false);
    expect(isNetlifyPreviewOrigin("http://dev--hackjudge.netlify.app")).toBe(false);
    expect(isNetlifyPreviewOrigin("https://evil.example/--hackjudge.netlify.app")).toBe(false);
  });
});
