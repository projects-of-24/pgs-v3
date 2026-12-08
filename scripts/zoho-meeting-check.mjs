#!/usr/bin/env node
/**
 * Zoho Meeting one-time setup and check (India data centre by default). Never commit its output.
 *
 *   node scripts/zoho-meeting-check.mjs token <grant-code>
 *       Self Client code → refresh token. Needs ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET (shared with Zoho CRM).
 *
 *   node --env-file=.env.local scripts/zoho-meeting-check.mjs whoami
 *       The organiser account: zsoid (org id), zuid, email, admin or not, edition.
 *
 *   node --env-file=.env.local scripts/zoho-meeting-check.mjs test [--presenter <zuid>] [--keep]
 *       Creates "PGS handoff test (delete me)" two days out, reads it back (embed URL), finds it in
 *       the upcoming list, then deletes it (unless --keep). --presenter tries a teacher's zuid as host.
 *       Tries a JSON body, then the JSONString form, and says which one Zoho took.
 *
 * Env: ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_WEBINAR_REFRESH_TOKEN,
 *      ZOHO_MEETING_ACCOUNTS_URL (default https://accounts.zoho.in),
 *      ZOHO_MEETING_API_URL (default https://meeting.zoho.in/api/v2), ZOHO_MEETING_ZSOURCE (default PGS),
 *      ZOHO_MEETING_TIMEZONE (default Asia/Kolkata).
 */

const accountsUrl = (process.env.ZOHO_MEETING_ACCOUNTS_URL || "https://accounts.zoho.in").replace(/\/$/, "");
const apiUrl = (process.env.ZOHO_MEETING_API_URL || "https://meeting.zoho.in/api/v2").replace(/\/$/, "");
const zsource = process.env.ZOHO_MEETING_ZSOURCE || "PGS";
const timeZone = process.env.ZOHO_MEETING_TIMEZONE || "Asia/Kolkata";
const clientId = process.env.ZOHO_CLIENT_ID?.trim();
const clientSecret = process.env.ZOHO_CLIENT_SECRET?.trim();

function need(value, name) {
  if (!value) {
    console.error(`Missing ${name}.`);
    process.exit(1);
  }
  return value;
}

async function tokenFromCode(code) {
  const response = await fetch(`${accountsUrl}/oauth/v2/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: need(clientId, "ZOHO_CLIENT_ID"),
      client_secret: need(clientSecret, "ZOHO_CLIENT_SECRET"),
      code
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!result.refresh_token) {
    console.error("No refresh token:", result.error ?? `HTTP ${response.status}`);
    console.error("Grant codes last only a few minutes and work once. Make a new one and run this straight away.");
    process.exit(1);
  }
  console.log("Scopes granted:", result.scope ?? "(not listed)");
  console.log("\nPut this in .env.local and in Vercel (server-only), never in git:\n");
  console.log(`ZOHO_WEBINAR_REFRESH_TOKEN=${result.refresh_token}`);
}

async function accessToken() {
  const response = await fetch(`${accountsUrl}/oauth/v2/token`, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: need(clientId, "ZOHO_CLIENT_ID"),
      client_secret: need(clientSecret, "ZOHO_CLIENT_SECRET"),
      refresh_token: need(process.env.ZOHO_WEBINAR_REFRESH_TOKEN?.trim(), "ZOHO_WEBINAR_REFRESH_TOKEN")
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!result.access_token) {
    console.error("Token refresh failed:", result.error ?? `HTTP ${response.status}`, `(${accountsUrl})`);
    process.exit(1);
  }
  return result.access_token;
}

async function call(token, method, path, json, form = false) {
  const headers = { Authorization: `Zoho-oauthtoken ${token}`, "X-ZSOURCE": zsource };
  let body;
  if (json !== undefined) {
    if (form) body = new URLSearchParams({ JSONString: JSON.stringify(json) });
    else {
      headers["content-type"] = "application/json;charset=UTF-8";
      body = JSON.stringify(json);
    }
  }
  const response = await fetch(`${apiUrl}${path}`, { method, headers, body });
  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text.slice(0, 300);
  }
  return { status: response.status, body: parsed };
}

async function whoami(token) {
  const { status, body } = await call(token, "GET", "/user.json");
  const user = body?.userDetails;
  if (status !== 200 || !user) {
    console.error(`user.json failed (HTTP ${status}) at ${apiUrl}:`, JSON.stringify(body));
    console.error("Check ZOHO_MEETING_API_URL matches your data centre and the token has ZohoMeeting.manageOrg.READ.");
    process.exit(1);
  }
  console.log("Organiser account");
  console.log("  email:          ", user.primaryEmail ?? "(not given)");
  console.log("  zsoid (org id): ", user.zsoid);
  console.log("  zuid (user id): ", user.zuid);
  console.log("  org admin:      ", user.isAdmin ?? "(not given)");
  console.log("  edition:        ", user.edition ?? "(not given)");
  console.log("  server:         ", user.redirectionServer ?? "(not given)");
  console.log(`\nOptional, saves one call per cold start: ZOHO_MEETING_ZSOID=${user.zsoid}`);
  return { zsoid: String(user.zsoid), zuid: String(user.zuid) };
}

function startTime(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, month: "short", day: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true
  }).formatToParts(date);
  const part = (type) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("month")} ${part("day")}, ${part("year")} ${part("hour")}:${part("minute")} ${part("dayPeriod").toUpperCase()}`;
}

async function test(token, keep, presenter) {
  const org = await whoami(token);
  const at = new Date(Date.now() + 2 * 24 * 3600_000);
  at.setUTCMinutes(30, 0, 0);
  const session = {
    session: {
      topic: "PGS handoff test (delete me)",
      agenda: "Created by scripts/zoho-meeting-check.mjs to check the PGS → Zoho Meeting handoff.",
      presenter: presenter || org.zuid,
      startTime: startTime(at),
      duration: 30 * 60_000,
      timezone: timeZone
    }
  };
  console.log(`\nCreating a test meeting for ${session.session.startTime} (${timeZone}), host ${session.session.presenter}${presenter ? " (teacher)" : " (organiser)"}…`);
  let made = null;
  let mode = null;
  for (const form of [false, true]) {
    const { status, body } = await call(token, "POST", `/${org.zsoid}/sessions.json`, session, form);
    const key = body?.session?.meetingKey;
    console.log(`  ${form ? "JSONString form" : "JSON body"}: HTTP ${status}${key ? "" : ` ${JSON.stringify(body)}`}`);
    if ((status === 200 || status === 201) && key) {
      made = body.session;
      mode = form ? "form" : "json";
      break;
    }
  }
  if (!made) {
    console.error(presenter
      ? "\nZoho did not create it with that presenter. Run it without --presenter: if that works, the teacher cannot be host through the API, so add them as co-host in Zoho instead."
      : "\nZoho did not create it either way. The answers above say why.");
    process.exit(1);
  }
  const key = String(made.meetingKey);
  console.log("\nCreated");
  console.log("  meeting key:   ", key);
  console.log("  join link:     ", made.joinLink ?? "(none)");
  console.log("  start link:    ", made.startLink ? "(present; host only, not printed)" : "(none)");
  console.log("  start time back:", made.startTime ?? "(none)");
  console.log(`\nBody format Zoho took: ${mode}.${mode === "form" ? " Set ZOHO_MEETING_BODY=form." : " (the default; nothing to set)"}`);

  const read = await call(token, "GET", `/${org.zsoid}/sessions/${encodeURIComponent(key)}.json`);
  console.log(`Read it back: HTTP ${read.status}; embed URL: ${read.body?.session?.meetingEmbedUrl ?? "(none: the page will fall back to the join link)"}`);

  const list = await call(token, "GET", `/${org.zsoid}/sessions.json?listtype=upcoming&index=1&count=100`);
  const listed = Array.isArray(list.body?.session) && list.body.session.some((s) => String(s.meetingKey) === key);
  console.log(`Listing upcoming meetings (used to avoid duplicates on retry): HTTP ${list.status}, ${listed ? "found it" : "did NOT find it"}.`);

  if (keep) {
    console.log("\nKept it (--keep). Open the embed URL in a test page, check the whiteboard and host controls, then delete it in Zoho.");
    return;
  }
  const removed = await call(token, "DELETE", `/${org.zsoid}/sessions/${encodeURIComponent(key)}.json`);
  console.log(`Deleted it: HTTP ${removed.status}${removed.status === 204 || removed.status === 200 ? "" : ` ${JSON.stringify(removed.body)}`}`);
}

const args = process.argv.slice(2);
const [command, arg] = args;
const presenterIndex = args.indexOf("--presenter");
const presenter = presenterIndex >= 0 ? args[presenterIndex + 1] : null;
if (command === "token") {
  await tokenFromCode(need(arg, "the grant code (node scripts/zoho-meeting-check.mjs token <code>)"));
} else if (command === "whoami") {
  await whoami(await accessToken());
} else if (command === "test") {
  await test(await accessToken(), args.includes("--keep"), presenter);
} else {
  console.log("Usage: node scripts/zoho-meeting-check.mjs token <grant-code> | whoami | test [--presenter <zuid>] [--keep]");
  process.exit(1);
}
