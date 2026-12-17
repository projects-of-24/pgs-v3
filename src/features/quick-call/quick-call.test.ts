import { describe, expect, it } from "vitest";
import { callTimeLabel, parseBookingTime, parseBookingWebhook, statusOf } from "@/lib/quick-call-webhook";
import { AUDIENCE_KEYS } from "@/features/popups/popup-text";
import { CALL_LEAD_SOURCES, callPopupOf, checkQuickCallText, isQuickCall, quickCallColumns, quickCallDefaults, quickCallParts, quickCallWords } from "@/features/popups/quick-call-text";
import { validateQuickCall } from "./quick-call-fields";

const REF = "8f14e45f-ceea-4e7a-9c3b-2b1d6a0e5f10";

describe("quick call details", () => {
  it("needs name, email and phone", () => {
    const result = validateQuickCall({ name: "", email: "", phone: "" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["email", "name", "phone"]);
  });

  it("keeps a typed phone's own problem", () => {
    const result = validateQuickCall({ name: "Asha Rao", email: "asha@example.com", phone: "12" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.phone).toMatch(/valid/);
  });

  it("accepts good details", () => {
    const result = validateQuickCall({ name: "Asha Rao", email: "Asha@Example.com", phone: "98765 43210", sourcePage: "/purpleusmle" });
    expect(result).toEqual({ ok: true, value: { name: "Asha Rao", email: "asha@example.com", phone: "98765 43210", sourcePage: "/purpleusmle" } });
  });
});

describe("quick call words", () => {
  it("each audience sees only its screens", () => {
    expect(new Set(quickCallParts("anonymous").map((part) => part.group))).toEqual(new Set(["left", "form", "ready", "calendar", "done"]));
    expect(new Set(quickCallParts("standard").map((part) => part.group))).toEqual(new Set(["ready", "calendar", "done"]));
    expect(new Set(quickCallParts("premium").map((part) => part.group))).toEqual(new Set(["left", "premium"]));
  });

  it("the first words pass their own checks", () => {
    for (const audience of AUDIENCE_KEYS) expect(checkQuickCallText(audience, quickCallDefaults(audience)).errors).toEqual({});
  });

  it("a hidden line is empty, a broken one falls back to the first words", () => {
    const defaults = quickCallDefaults("anonymous");
    const words = quickCallWords("anonymous", {
      text: { ...defaults.text, ready_title: "x".repeat(60) },
      shown: { ...defaults.shown, slots_line: false }
    });
    expect(words.slots_line).toBe("");
    expect(words.ready_title).toBe(defaults.text.ready_title);
  });

  it("titles and buttons cannot be hidden", () => {
    const { errors } = checkQuickCallText("premium", { text: { ...quickCallDefaults("premium").text, premium_cta: "" }, shown: { premium_cta: false } });
    expect(errors.premium_cta).toBeTruthy();
  });

  it("reads and writes only its audience's columns", () => {
    expect(quickCallColumns("standard")).not.toContain("cta");
    expect(quickCallColumns("premium")).toEqual(expect.arrayContaining(["premium_title", "show_premium_text", "title"]));
  });
});

describe("scholarship call", () => {
  it("is a call popup with its own lead source", () => {
    expect(isQuickCall("scholarship-call")).toBe(true);
    expect(isQuickCall("scholarship")).toBe(false);
    expect(CALL_LEAD_SOURCES["scholarship-call"]).toBe("SCHOLARSHIP CALL");
    expect(callPopupOf("SCHOLARSHIP CALL")).toBe("scholarship-call");
    expect(callPopupOf(null)).toBe("quick-call");
  });

  it("has its own left side, valid for every audience; Premium keeps the Premium words", () => {
    for (const audience of AUDIENCE_KEYS) expect(checkQuickCallText(audience, quickCallDefaults(audience, "scholarship-call")).errors).toEqual({});
    expect(quickCallWords("anonymous", null, "scholarship-call").tag).toBe("scholarship call");
    expect(quickCallWords("anonymous", null, "quick-call").tag).toBe("quick call");
    expect(quickCallWords("premium", null, "scholarship-call").tag).toBe("#purplepremium");
  });
});

describe("premium journey call", () => {
  it("is a call popup with its own lead source", () => {
    expect(isQuickCall("premium-journey-call")).toBe(true);
    expect(CALL_LEAD_SOURCES["premium-journey-call"]).toBe("PREMIUM JOURNEY QUICK CALL");
    expect(callPopupOf("PREMIUM JOURNEY QUICK CALL")).toBe("premium-journey-call");
  });

  it("has its own left side, valid for every audience; Premium keeps the Premium words", () => {
    for (const audience of AUDIENCE_KEYS) expect(checkQuickCallText(audience, quickCallDefaults(audience, "premium-journey-call")).errors).toEqual({});
    expect(quickCallWords("anonymous", null, "premium-journey-call").tag).toBe("premium journey call");
    expect(quickCallWords("premium", null, "premium-journey-call").tag).toBe("#purplepremium");
  });
});

describe("feed book appointment", () => {
  it("is a call popup with its own lead source", () => {
    expect(isQuickCall("feed-book-appointment")).toBe(true);
    expect(CALL_LEAD_SOURCES["feed-book-appointment"]).toBe("FEED BOOK APPOINTMENT");
    expect(callPopupOf("FEED BOOK APPOINTMENT")).toBe("feed-book-appointment");
  });

  it("has its own left side, valid for every audience; Premium keeps the Premium words", () => {
    for (const audience of AUDIENCE_KEYS) expect(checkQuickCallText(audience, quickCallDefaults(audience, "feed-book-appointment")).errors).toEqual({});
    expect(quickCallWords("anonymous", null, "feed-book-appointment").tag).toBe("#pgs #helpHub");
    expect(quickCallWords("premium", null, "feed-book-appointment").tag).toBe("#purplepremium");
  });
});

describe("schedule now call", () => {
  it("is a call popup with its own lead source", () => {
    expect(isQuickCall("schedule-now-call")).toBe(true);
    expect(CALL_LEAD_SOURCES["schedule-now-call"]).toBe("SCHEDULE NOW CALL");
    expect(callPopupOf("SCHEDULE NOW CALL")).toBe("schedule-now-call");
  });

  it("has its own left side, valid for every audience; Premium keeps the Premium words", () => {
    for (const audience of AUDIENCE_KEYS) expect(checkQuickCallText(audience, quickCallDefaults(audience, "schedule-now-call")).errors).toEqual({});
    expect(quickCallWords("anonymous", null, "schedule-now-call").tag).toBe("meet + greet");
    expect(quickCallWords("premium", null, "schedule-now-call").tag).toBe("#purplepremium");
  });
});

describe("Zoho Bookings webhook", () => {
  const bookingInfo = {
    booking_id: "LE-00010",
    service_name: "Quick Call",
    customer_name: "Asha Rao",
    customer_email: "Asha@Example.com",
    customer_contact_no: "+91 98765 43210",
    staff_name: "Sandhiya",
    staff_email: "admin@example.com",
    start_time: "17-Dec-2026 11:30:00",
    end_time: "17-Dec-2026 11:45:00",
    time_zone: "Asia/Kolkata",
    duration: "15",
    meeting_info: { join_link: "https://meet.zoho.in/abc", start_link: "https://meeting.zoho.in/host/abc" },
    customer_more_info: { pgs_ref: REF.toUpperCase(), "Anything else?": "PLAB timeline" }
  };

  it("reads a booking", () => {
    const result = parseBookingWebhook({ event: "booked", bookingInfo });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.booking).toMatchObject({
      bookingId: "LE-00010",
      status: "scheduled",
      studentEmail: "asha@example.com",
      studentPhone: "+91 98765 43210",
      hostEmail: "admin@example.com",
      startTime: "2026-12-17T06:00:00.000Z",
      endTime: "2026-12-17T06:15:00.000Z",
      durationMinutes: 15,
      meetingProvider: "zoho_meeting",
      meetingUrl: "https://meet.zoho.in/abc",
      hostStartUrl: "https://meeting.zoho.in/host/abc",
      ref: REF
    });
    expect(result.booking.customAnswers["Anything else?"]).toBe("PLAB timeline");
  });

  it("finds pgs_ref at the top level too, and ignores one that is not an id", () => {
    const top = parseBookingWebhook({ ...bookingInfo, customer_more_info: {}, pgs_ref: REF });
    expect(top.ok && top.booking.ref).toBe(REF);
    const bad = parseBookingWebhook({ ...bookingInfo, customer_more_info: { pgs_ref: "'; drop table" } });
    expect(bad.ok && bad.booking.ref).toBeNull();
  });

  it("drops links that are not https", () => {
    const result = parseBookingWebhook({ ...bookingInfo, meeting_info: { join_link: "javascript:alert(1)" } });
    expect(result.ok && result.booking.meetingUrl).toBeNull();
  });

  it("refuses a booking without id, email or time", () => {
    expect(parseBookingWebhook({ ...bookingInfo, booking_id: "" }).ok).toBe(false);
    expect(parseBookingWebhook({ ...bookingInfo, customer_email: "nope" }).ok).toBe(false);
    expect(parseBookingWebhook({ ...bookingInfo, start_time: "soon" }).ok).toBe(false);
  });

  it("knows the events", () => {
    expect(statusOf("Cancelled")).toBe("cancelled");
    expect(statusOf("rescheduled")).toBe("rescheduled");
    expect(statusOf("no-show")).toBe("no_show");
    expect(statusOf("completed")).toBe("completed");
    expect(statusOf("booked")).toBe("scheduled");
    expect(statusOf("")).toBeNull();
  });

  it("reads Zoho's time formats in the booking's zone", () => {
    expect(parseBookingTime("2026-12-17 11:30:00", "Asia/Kolkata")).toBe("2026-12-17T06:00:00.000Z");
    expect(parseBookingTime("17-Dec-2026 02:00 pm", "Asia/Kolkata")).toBe("2026-12-17T08:30:00.000Z");
    expect(parseBookingTime("2026-12-17T11:30:00+05:30", "Europe/London")).toBe("2026-12-17T06:00:00.000Z");
    expect(parseBookingTime("2026-07-01 10:00:00", "Europe/London")).toBe("2026-07-01T09:00:00.000Z");
    expect(parseBookingTime("31-Foo-2026 10:00:00", "Asia/Kolkata")).toBeNull();
  });

  it("writes the time for people", () => {
    // ICU versions differ on commas, so only the parts are checked.
    expect(callTimeLabel("2026-12-17T06:00:00.000Z")).toMatch(/^Thu, 17 Dec,? 2026 · 11:30 am IST$/);
  });
});

describe("Zoho Bookings API appointment", () => {
  // The shape getappointment returns (values made up).
  const appointment = {
    booking_id: "#LE-00042",
    status: "yet_to_mark",
    customer_name: "Asha",
    customer_email: "Asha@Example.com",
    customer_contact_no: "+91 98765 43210",
    service_name: "Quick Call",
    staff_name: "Host",
    staff_email: "host@example.com",
    start_time: "15-Dec-2026 15:30:00",
    iso_start_time: "2026-12-15T15:30:00+05:30",
    iso_end_time: "2026-12-15T15:45:00+05:30",
    duration: "15 mins",
    time_zone: "Asia/Calcutta",
    booked_on: "2026-12-15 15:08:39",
    meeting_info: { join_link: "https://meet.example.com/j/1", start_link: "https://meet.example.com/s/1" },
    customer_more_info: { pgs_ref: "F9BDDF59-8371-4479-9EB1-BA1818093C33" }
  };

  it("reads the id without #, the ISO times, booked_on and the reference", () => {
    const parsed = parseBookingWebhook(appointment);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.booking).toMatchObject({
      bookingId: "LE-00042",
      status: "scheduled",
      studentEmail: "asha@example.com",
      startTime: "2026-12-15T10:00:00.000Z",
      endTime: "2026-12-15T10:15:00.000Z",
      bookedOn: "2026-12-15T09:38:39.000Z",
      durationMinutes: 15,
      meetingUrl: "https://meet.example.com/j/1",
      hostStartUrl: "https://meet.example.com/s/1",
      ref: "f9bddf59-8371-4479-9eb1-ba1818093c33"
    });
  });

  it("reads a cancelled appointment", () => {
    const parsed = parseBookingWebhook({ ...appointment, status: "cancel" });
    expect(parsed.ok && parsed.booking.status).toBe("cancelled");
  });
});
