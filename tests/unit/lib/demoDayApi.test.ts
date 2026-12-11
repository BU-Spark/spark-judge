import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { sendAppreciation, useAppreciation } from "@/lib/demoDayApi";
import * as demoDayIdentity from "@/lib/demoDayIdentity";

// Mock the identity module
vi.mock("@/lib/demoDayIdentity", () => ({
  getIdentity: vi.fn(),
}));

describe("demoDayApi", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    delete (window as any).turnstile;
    global.fetch = vi.fn();
  });

  describe("sendAppreciation", () => {
    it("should send appreciation request with correct data", async () => {
      const mockIdentity = {
        attendeeId: "test-attendee-id",
        fingerprintKey: "test-fingerprint",
      };
      vi.mocked(demoDayIdentity.getIdentity).mockResolvedValue(mockIdentity);

      const mockResponse = {
        success: true,
        remainingForTeam: 2,
        remainingTotal: 14,
      };

      global.fetch = vi.fn().mockResolvedValue({
        json: async () => mockResponse,
      } as Response);

      const result = await sendAppreciation("event-id", "team-id");

      expect(demoDayIdentity.getIdentity).toHaveBeenCalled();
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/demo-day/appreciations"),
        expect.objectContaining({
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: expect.any(String),
        }),
      );
      const [, requestInit] = vi.mocked(global.fetch).mock.calls[0];
      const body = JSON.parse((requestInit as RequestInit).body as string);
      expect(body).toMatchObject({
        eventId: "event-id",
        teamId: "team-id",
        attendeeId: "test-attendee-id",
        fingerprintKey: "test-fingerprint",
      });
      expect(body.clientSignals).toEqual(expect.any(Object));
      expect(result).toEqual(mockResponse);
    });

    it("uses the server auth token when sending a vote", async () => {
      vi.mocked(demoDayIdentity.getIdentity).mockResolvedValue({
        attendeeId: "changed-client-id",
        fingerprintKey: "test-fingerprint",
      });
      global.fetch = vi.fn().mockResolvedValue({
        json: async () => ({
          success: true,
          remainingForTeam: 1,
          remainingTotal: 1,
        }),
      } as Response);

      await sendAppreciation("event-id", "team-id", {}, "server-jwt");

      const [, requestInit] = vi.mocked(global.fetch).mock.calls[0];
      expect((requestInit as RequestInit).headers).toEqual(
        expect.objectContaining({ Authorization: "Bearer server-jwt" }),
      );
    });

    it("should retry with Turnstile when captcha is required", async () => {
      vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "test-site-key");
      vi.mocked(demoDayIdentity.getIdentity).mockResolvedValue({
        attendeeId: "test-attendee-id",
        fingerprintKey: "test-fingerprint",
      });

      const render = vi.fn((_container, options) => {
        queueMicrotask(() => options.callback("turnstile-token"));
        return "widget-id";
      });
      const remove = vi.fn();
      (window as any).turnstile = { render, remove };

      global.fetch = vi
        .fn()
        .mockResolvedValueOnce({
          json: async () => ({
            success: false,
            requiresCaptcha: true,
            error: "Verification required",
            remainingForTeam: 0,
            remainingTotal: 0,
          }),
        } as Response)
        .mockResolvedValueOnce({
          json: async () => ({
            success: true,
            remainingForTeam: 2,
            remainingTotal: 14,
          }),
        } as Response);

      const result = await sendAppreciation("event-id", "team-id");

      expect(result.success).toBe(true);
      expect(global.fetch).toHaveBeenCalledTimes(2);
      const [, retryInit] = vi.mocked(global.fetch).mock.calls[1];
      const retryBody = JSON.parse((retryInit as RequestInit).body as string);
      expect(retryBody.turnstileToken).toBe("turnstile-token");
      expect(render).toHaveBeenCalled();
      expect(remove).toHaveBeenCalledWith("widget-id");
      expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    describe("when the human check needs the attendee", () => {
      const captchaRequired = () =>
        ({
          json: async () => ({
            success: false,
            requiresCaptcha: true,
            error: "Verification required",
            remainingForTeam: 0,
            remainingTotal: 0,
          }),
        }) as Response;
      const identity = () =>
        vi.mocked(demoDayIdentity.getIdentity).mockResolvedValue({
          attendeeId: "test-attendee-id",
          fingerprintKey: "test-fingerprint",
        });
      const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
      beforeEach(() => {
        document.body.innerHTML = "";
      });

      it("shows the challenge on screen and hides it once answered", async () => {
        vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "test-site-key");
        identity();
        let options: any;
        const render = vi.fn((_container, given) => {
          options = given;
          return "widget-id";
        });
        (window as any).turnstile = { render, remove: vi.fn() };
        global.fetch = vi
          .fn()
          .mockResolvedValueOnce(captchaRequired())
          .mockResolvedValueOnce({
            json: async () => ({ success: true, remainingForTeam: 2, remainingTotal: 14 }),
          } as Response);

        const sending = sendAppreciation("event-id", "team-id");
        await waitFor(() => expect(render).toHaveBeenCalled());
        expect(options.appearance).toBe("interaction-only");
        expect(dialog()!.style.left).toBe("-10000px");

        options["before-interactive-callback"]();
        expect(dialog()!.style.left).toBe("");
        expect(dialog()!.style.display).toBe("grid");
        expect(dialog()!.textContent).toContain("Confirm you're human");

        options.callback("turnstile-token");
        await expect(sending).resolves.toMatchObject({ success: true });
        expect(dialog()).toBeNull();
      });

      it("gives up instead of hanging when the check never finishes", async () => {
        vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "test-site-key");
        identity();
        const remove = vi.fn();
        const render = vi.fn(() => "widget-id");
        (window as any).turnstile = { render, remove };
        global.fetch = vi.fn().mockResolvedValueOnce(captchaRequired());

        vi.useFakeTimers();
        try {
          const sending = sendAppreciation("event-id", "team-id");
          const outcome = expect(sending).rejects.toThrow("Verification timed out");
          await vi.waitFor(() => expect(render).toHaveBeenCalled());
          await vi.advanceTimersByTimeAsync(20_000);
          await outcome;
        } finally {
          vi.useRealTimers();
        }
        expect(remove).toHaveBeenCalledWith("widget-id");
        expect(dialog()).toBeNull();
        expect(global.fetch).toHaveBeenCalledTimes(1);
      });

      it("lets the attendee cancel a visible challenge", async () => {
        vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "test-site-key");
        identity();
        let options: any;
        const render = vi.fn((_container, given) => {
          options = given;
          return "widget-id";
        });
        (window as any).turnstile = { render, remove: vi.fn() };
        global.fetch = vi.fn().mockResolvedValueOnce(captchaRequired());

        const sending = sendAppreciation("event-id", "team-id");
        const outcome = expect(sending).rejects.toThrow("Verification cancelled");
        await waitFor(() => expect(render).toHaveBeenCalled());
        options["before-interactive-callback"]();
        dialog()!.querySelector("button")!.click();
        await outcome;
        expect(dialog()).toBeNull();
      });
    });

    it("should handle error response", async () => {
      const mockIdentity = {
        attendeeId: "test-attendee-id",
        fingerprintKey: "test-fingerprint",
      };
      vi.mocked(demoDayIdentity.getIdentity).mockResolvedValue(mockIdentity);

      const mockErrorResponse = {
        success: false,
        error: "Rate limit exceeded",
        remainingForTeam: 0,
        remainingTotal: 0,
      };

      global.fetch = vi.fn().mockResolvedValue({
        json: async () => mockErrorResponse,
      } as Response);

      const result = await sendAppreciation("event-id", "team-id");

      expect(result.success).toBe(false);
      expect(result.error).toBe("Rate limit exceeded");
    });

    it("should handle network errors", async () => {
      vi.mocked(demoDayIdentity.getIdentity).mockResolvedValue({
        attendeeId: "test-id",
        fingerprintKey: "test-fp",
      });

      global.fetch = vi.fn().mockRejectedValue(new Error("Network error"));

      await expect(sendAppreciation("event-id", "team-id")).rejects.toThrow();
    });
  });

  describe("useAppreciation hook", () => {
    it("should initialize with correct default state", () => {
      const { result } = renderHook(() => useAppreciation());

      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBe(null);
      expect(typeof result.current.appreciate).toBe("function");
      expect(typeof result.current.clearError).toBe("function");
    });

    it("should handle successful appreciation", async () => {
      vi.mocked(demoDayIdentity.getIdentity).mockResolvedValue({
        attendeeId: "test-id",
        fingerprintKey: "test-fp",
      });

      const mockResponse = {
        success: true,
        remainingForTeam: 2,
        remainingTotal: 14,
      };

      global.fetch = vi.fn().mockResolvedValue({
        json: async () => mockResponse,
      } as Response);

      const onSuccess = vi.fn();
      const { result } = renderHook(() => useAppreciation());

      let promise: Promise<any>;
      act(() => {
        promise = result.current.appreciate("event-id", "team-id", onSuccess);
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      await promise!;

      expect(onSuccess).toHaveBeenCalledWith(mockResponse);
      expect(result.current.error).toBe(null);
    });

    it("should handle error response", async () => {
      vi.mocked(demoDayIdentity.getIdentity).mockResolvedValue({
        attendeeId: "test-id",
        fingerprintKey: "test-fp",
      });

      const mockErrorResponse = {
        success: false,
        error: "Limit exceeded",
        remainingForTeam: 0,
        remainingTotal: 0,
      };

      global.fetch = vi.fn().mockResolvedValue({
        json: async () => mockErrorResponse,
      } as Response);

      const onError = vi.fn();
      const { result } = renderHook(() => useAppreciation());

      await act(async () => {
        await result.current.appreciate(
          "event-id",
          "team-id",
          undefined,
          onError,
        );
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
        expect(result.current.error).toBe("Limit exceeded");
      });

      expect(onError).toHaveBeenCalledWith("Limit exceeded");
    });

    it("should handle network errors", async () => {
      vi.mocked(demoDayIdentity.getIdentity).mockResolvedValue({
        attendeeId: "test-id",
        fingerprintKey: "test-fp",
      });

      global.fetch = vi.fn().mockRejectedValue(new Error("Network error"));

      const onError = vi.fn();
      const { result } = renderHook(() => useAppreciation());

      await act(async () => {
        await result.current.appreciate(
          "event-id",
          "team-id",
          undefined,
          onError,
        );
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
        expect(result.current.error).toBe("Network error");
      });

      expect(onError).toHaveBeenCalledWith("Network error");
    });

    it("should clear error when clearError is called", async () => {
      vi.mocked(demoDayIdentity.getIdentity).mockResolvedValue({
        attendeeId: "test-id",
        fingerprintKey: "test-fp",
      });

      global.fetch = vi.fn().mockRejectedValue(new Error("Test error"));

      const { result } = renderHook(() => useAppreciation());

      await act(async () => {
        await result.current.appreciate("event-id", "team-id");
      });

      await waitFor(() => {
        expect(result.current.error).toBe("Test error");
      });

      act(() => {
        result.current.clearError();
      });

      expect(result.current.error).toBe(null);
    });
  });
});
