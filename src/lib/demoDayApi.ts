/**
 * Demo Day API Client
 *
 * Handles API calls to the Demo Day appreciation endpoints.
 */

import { useState, useCallback } from "react";

import { getIdentity } from "./demoDayIdentity";
import { useAuthToken } from "@convex-dev/auth/react";

// Get the Convex site URL from environment or derive from deployment
function getConvexSiteUrl(): string {
  // In production, this should be set via environment variable
  // For development, we can derive it from the Convex deployment
  if (typeof window !== "undefined") {
    // Check for environment variable first
    const envUrl = import.meta.env.VITE_CONVEX_SITE_URL;
    if (envUrl) return envUrl;

    // Try to derive from VITE_CONVEX_URL
    const convexUrl = import.meta.env.VITE_CONVEX_URL;
    if (convexUrl) {
      // Convert https://xxx.convex.cloud to https://xxx.convex.site
      return convexUrl.replace(".convex.cloud", ".convex.site");
    }
  }

  // Fallback - this should be configured properly in production
  console.warn("VITE_CONVEX_SITE_URL not configured, using relative path");
  return "";
}

export interface AppreciationResult {
  success: boolean;
  error?: string;
  requiresCaptcha?: boolean;
  remainingForTeam: number;
  remainingTotal: number;
}

export interface AppreciationOptions {
  requestLocation?: boolean;
}

type LocationPayload = {
  status:
    | "in_range"
    | "out_of_range"
    | "denied"
    | "unavailable"
    | "inaccurate"
    | "unknown";
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
};

type ClientSignals = {
  webdriver?: boolean;
  isLikelyMobile?: boolean;
  userAgentDataMobile?: boolean;
  viewportWidth?: number;
  viewportHeight?: number;
  language?: string;
  timezone?: string;
};

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      appearance: "interaction-only";
      action?: string;
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
      "timeout-callback": () => void;
      "before-interactive-callback": () => void;
      "after-interactive-callback": () => void;
    },
  ) => string;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/** How long a check may run with nothing shown before the heart gives up. */
const TURNSTILE_SILENT_TIMEOUT_MS = 20_000;
/** How long an attendee has to answer a visible challenge. */
const TURNSTILE_INTERACTIVE_TIMEOUT_MS = 120_000;

let turnstileScriptPromise: Promise<void> | null = null;

function getTurnstileSiteKey(): string {
  return import.meta.env.VITE_TURNSTILE_SITE_KEY || "";
}

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Verification is unavailable"));
  }
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]',
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error("Verification failed to load")),
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Verification failed to load"));
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

async function executeTurnstile(): Promise<string> {
  const siteKey = getTurnstileSiteKey();
  if (!siteKey) {
    throw new Error("Verification is required but not configured");
  }

  await loadTurnstileScript();
  const turnstile = window.turnstile;
  if (!turnstile) {
    throw new Error("Verification is unavailable");
  }

  // The check normally passes with nothing shown, so the widget waits off
  // screen. When Cloudflare wants a click it has to be visible: an unseen
  // challenge can never be answered and the heart would sit on "Sending…"
  // forever. The panel appears only then, and the attendee can cancel it.
  const overlay = document.createElement("div");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Confirm you're human");
  const panel = document.createElement("div");
  const message = document.createElement("p");
  message.textContent = "Confirm you're human to send your heart.";
  const container = document.createElement("div");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel";
  panel.append(message, container, cancel);
  overlay.append(panel);
  const hide = () => {
    overlay.style.cssText = "position:fixed;left:-10000px;top:0;";
  };
  const show = () => {
    overlay.style.cssText =
      "position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:16px;background:rgb(15 23 42 / 0.6);";
    panel.style.cssText =
      "display:grid;gap:16px;justify-items:center;max-width:360px;padding:24px;border-radius:12px;background:#fff;color:#0f172a;font:500 16px/1.4 system-ui,sans-serif;text-align:center;";
    message.style.margin = "0";
    cancel.style.cssText =
      "min-height:44px;padding:8px 20px;border:1px solid #94a3b8;border-radius:6px;background:#fff;color:inherit;font:inherit;cursor:pointer;";
    cancel.focus();
  };
  hide();
  document.body.appendChild(overlay);

  return await new Promise((resolve, reject) => {
    let settled = false;
    let widgetId: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (widgetId && window.turnstile) {
        window.turnstile.remove(widgetId);
      }
      overlay.remove();
      fn();
    };
    const fail = (reason: string) => settle(() => reject(new Error(reason)));
    const startTimer = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => fail("Verification timed out. Please try again."), ms);
    };

    cancel.addEventListener("click", () => fail("Verification cancelled"));
    startTimer(TURNSTILE_SILENT_TIMEOUT_MS);
    widgetId = turnstile.render(container, {
      sitekey: siteKey,
      appearance: "interaction-only",
      action: "demo_day_appreciation",
      callback: (token) => settle(() => resolve(token)),
      "error-callback": () => fail("Verification failed"),
      "expired-callback": () => fail("Verification expired"),
      "timeout-callback": () => fail("Verification timed out. Please try again."),
      "before-interactive-callback": () => {
        // A person is answering now, so give them time.
        startTimer(TURNSTILE_INTERACTIVE_TIMEOUT_MS);
        show();
      },
      "after-interactive-callback": hide,
    });
  });
}

async function collectLocation(
  requestLocation?: boolean,
): Promise<LocationPayload | undefined> {
  if (!requestLocation) return undefined;
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return { status: "unavailable" };
  }

  return await new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          status: "unknown",
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
        });
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          resolve({ status: "denied" });
          return;
        }
        resolve({ status: "unavailable" });
      },
      // Votes are refused without a location at the venue, so wait long
      // enough for an indoor fix rather than failing fast.
      {
        enableHighAccuracy: true,
        maximumAge: 2 * 60 * 1000,
        timeout: 10000,
      },
    );
  });
}

function collectClientSignals(): ClientSignals {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {};
  }
  const nav = navigator as Navigator & {
    webdriver?: boolean;
    userAgentData?: { mobile?: boolean };
  };
  const ua = navigator.userAgent || "";
  const uaLooksMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const touchLooksMobile =
    (navigator.maxTouchPoints || 0) > 0 && window.innerWidth <= 1024;

  return {
    webdriver: nav.webdriver === true,
    isLikelyMobile: uaLooksMobile || touchLooksMobile,
    userAgentDataMobile: nav.userAgentData?.mobile,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    language: navigator.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

/**
 * Send an appreciation to a team via the HTTP endpoint.
 * This uses the HTTP endpoint to capture accurate IP/UA metadata.
 */
export async function sendAppreciation(
  eventId: string,
  teamId: string,
  options: AppreciationOptions = {},
  authToken?: string | null,
): Promise<AppreciationResult> {
  // Get identity data
  const { attendeeId, fingerprintKey } = await getIdentity();
  const [location, clientSignals] = await Promise.all([
    collectLocation(options.requestLocation),
    Promise.resolve(collectClientSignals()),
  ]);

  const baseUrl = getConvexSiteUrl();
  const url = `${baseUrl}/demo-day/appreciations`;

  const postAppreciation = async (turnstileToken?: string) => {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      credentials: "include",
      body: JSON.stringify({
        eventId,
        teamId,
        attendeeId,
        fingerprintKey,
        ...(turnstileToken ? { turnstileToken } : {}),
        ...(location ? { location } : {}),
        clientSignals,
      }),
    });

    return (await response.json()) as AppreciationResult;
  };

  let result = await postAppreciation();
  if (result.requiresCaptcha) {
    const turnstileToken = await executeTurnstile();
    result = await postAppreciation(turnstileToken);
  }

  return result;
}

/**
 * React hook for sending appreciations with optimistic updates.
 */
export function useAppreciation() {
  const authToken = useAuthToken();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const appreciate = useCallback(
    async (
      eventId: string,
      teamId: string,
      onSuccess?: (result: AppreciationResult) => void,
      onError?: (error: string) => void,
      options: AppreciationOptions = {},
    ) => {
      setIsLoading(true);
      setError(null);

      try {
        const result = await sendAppreciation(
          eventId,
          teamId,
          options,
          authToken,
        );

        if (result.success) {
          onSuccess?.(result);
        } else {
          const errorMsg = result.error || "Failed to send appreciation";
          setError(errorMsg);
          onError?.(errorMsg);
        }

        return result;
      } catch (err) {
        // fetch rejects with a TypeError ("Failed to fetch") when offline.
        const errorMsg =
          err instanceof TypeError
            ? "Couldn't reach the server. Check your connection and try again."
            : err instanceof Error
              ? err.message
              : "Network error";
        setError(errorMsg);
        onError?.(errorMsg);
        return {
          success: false,
          error: errorMsg,
          remainingForTeam: 0,
          remainingTotal: 0,
        };
      } finally {
        setIsLoading(false);
      }
    },
    [authToken],
  );

  return {
    appreciate,
    isAuthenticated: Boolean(authToken),
    isLoading,
    error,
    clearError: () => setError(null),
  };
}
