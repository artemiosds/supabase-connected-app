import { describe, expect, it } from "vitest";
import { getDefaultTrialWindow, getTenantAccessState } from "./commercial-access";

describe("commercial trial window", () => {
  it("starts a full 15-day period and expires at the exact boundary", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    const window = getDefaultTrialWindow(now);
    expect(window.trial_ends_at).toBe("2027-01-04T12:00:00.000Z");
    const tenant = {
      ...window,
      status: "active",
      commercial_status: "trial",
      monthly_fee: 990,
      enabled_modules: {},
    };
    expect(getTenantAccessState(tenant, now)).toBe("allowed");
    expect(getTenantAccessState(tenant, new Date(window.trial_ends_at))).toBe("trial_expired");
  });
});
