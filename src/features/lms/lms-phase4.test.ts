import { istInputToIso, isoToIstInput, stars, webinarState } from "@/features/lms/lms-community";
import { describe, expect, it } from "vitest";
import { completionSummary, type LmsCompletionRules } from "@/features/lms/lms-certificates";

const rules: LmsCompletionRules = {
  progress_counts: "required",
  complete_at: 100,
  certificate_enabled: true,
  certificate_prefix: "PGS",
  access_length: "lifetime",
  access_months: 12
};

describe("completion summary", () => {
  it("describes the defaults", () => {
    expect(completionSummary(rules)).toBe(
      "Progress counts required lessons only. The course is complete at 100%, and a certificate (PGS-…) is issued right away. Access: lifetime."
    );
  });

  it("follows every rule", () => {
    const text = completionSummary({ ...rules, progress_counts: "all", complete_at: 80, certificate_enabled: false, access_length: "fixed", access_months: 1 });
    expect(text).toContain("every lesson, optional ones too");
    expect(text).toContain("complete at 80%");
    expect(text).toContain("certificates are off");
    expect(text).toContain("1 month from when");
    expect(completionSummary({ ...rules, access_length: "teacher" })).toContain("set per course by the creator");
  });
});

describe("webinars and ratings helpers (4D/4E)", () => {
  it("reads the form's time as India time and back", () => {
    expect(istInputToIso("2026-12-05T15:30")).toBe("2026-12-05T15:30:00+05:30");
    expect(new Date(istInputToIso("2026-12-05T15:30")!).toISOString()).toBe("2026-12-05T10:00:00.000Z");
    expect(isoToIstInput("2026-12-05T10:00:00.000Z")).toBe("2026-12-05T15:30");
    expect(isoToIstInput("2026-12-31T20:00:00Z")).toBe("2027-01-01T01:30");
    expect(istInputToIso("")).toBeNull();
    expect(istInputToIso("2026-12-05 15:30")).toBeNull();
  });
  it("says what state a webinar is in, time included", () => {
    expect(webinarState({ status: "pending_approval", over: false }).label).toBe("Waiting for approval");
    expect(webinarState({ status: "scheduled", over: false }).label).toBe("Approved");
    expect(webinarState({ status: "scheduled", over: true }).label).toBe("Ended");
    expect(webinarState({ status: "rejected", over: false }).label).toBe("Not approved");
    expect(webinarState({ status: "cancelled", over: false }).label).toBe("Cancelled");
  });
  it("draws stars", () => {
    expect(stars(4)).toBe("★★★★☆");
    expect(stars(1)).toBe("★☆☆☆☆");
    expect(stars(9)).toBe("★★★★★");
  });
});
