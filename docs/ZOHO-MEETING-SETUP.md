# Zoho Meeting setup (Zoho One, India data centre)

PGS webinars run on **Zoho Meeting**. It's included in Zoho One. The teacher hosts, and controls the whiteboard, who can speak and their co-hosts. Learners join through a PGS page that embeds the meeting, with the Zoho join link as a fallback.

## The flow

**Phase 1 (PGS):**
1. A teacher schedules the webinar.
2. An admin approves it or turns it down.
3. Either of them can cancel it.

**Phase 2 (Zoho and the PGS worker), all automatic after approval:**

| When | What happens | Who does it |
|---|---|---|
| Admin approves | Meeting created on Zoho, with the teacher as host | PGS → Zoho Meeting API |
| Meeting created | Email to the **teacher** (start link) and the **admins** | PGS |
| A learner signs up | Email to that **learner** (PGS join link) | PGS |
| 24 h, 1 h and 5 min before | Reminder to the **teacher** and every signed-up **learner** | PGS cron |
| An approved webinar is cancelled | Meeting deleted on Zoho; reminders stop; email to **teacher, admins and learners** | PGS → Zoho, then PGS |

**Why PGS sends the emails, not Zoho:** Zoho Meeting's API can create, read, edit and delete a meeting. It can't schedule reminders, and it doesn't say whether people added later are emailed. PGS sends every email once per person and logs who got it. A retry only goes to the people who didn't.

Every step is a job in `private.integration_outbox`:
- A failed job is tried again after 1 min, 5 min, 30 min, 2 h and 2 h, then marked failed.
- A failed create or cancel shows **Not sent to Zoho** on the admin card, with **Retry Zoho**.

## 1. The organiser account

Pick the Zoho One user that owns the API connection, for example `webinars@<your domain>`. It must be a **Zoho Meeting org admin**: some Zoho Meeting API calls only work for admins.

## 2. API client (Self Client)

Sign in **as the organiser account**:

1. Use the **same Self Client as Zoho CRM** (`ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`) at <https://api-console.zoho.in>. Meeting only gets its own refresh token. Meetings are created by the Zoho user who owns that Self Client, so that user must be the organiser and a Zoho Meeting org admin.
2. On the **Generate Code** tab, use these scopes. Set the time to 10 minutes.

   ```
   ZohoMeeting.meeting.CREATE,ZohoMeeting.meeting.READ,ZohoMeeting.meeting.UPDATE,ZohoMeeting.meeting.DELETE,ZohoMeeting.manageOrg.READ
   ```

3. Within those 10 minutes, swap the code for a refresh token:

   ```sh
   node --env-file=.env.local scripts/zoho-meeting-check.mjs token <code>
   ```

## 3. Environment (server-only; `.env.local` and Vercel, never git)

```
ZOHO_CLIENT_ID=                     # shared with Zoho CRM
ZOHO_CLIENT_SECRET=                 # shared with Zoho CRM
ZOHO_WEBINAR_REFRESH_TOKEN=         # Meeting's own token (CRM uses ZOHO_CRM_REFRESH_TOKEN)
ZOHO_MEETING_ZSOURCE=PGS            # the X-ZSOURCE header Zoho requires: your company name
ZOHO_MEETING_ZSOID=                 # optional; from `whoami`
ZOHO_MEETING_ENABLED=false          # set true once `test` passes
LMS_MAIL_FROM="Purple Guide <webinars@your-verified-domain>"   # or RESEND_FROM
NEXT_PUBLIC_SITE_URL=https://...    # links in the emails
CRON_SECRET=                        # any long random string
# Defaults, only if yours differ:
# ZOHO_MEETING_ACCOUNTS_URL=https://accounts.zoho.in
# ZOHO_MEETING_API_URL=https://meeting.zoho.in/api/v2
# ZOHO_MEETING_TIMEZONE=Asia/Kolkata
# ZOHO_MEETING_BODY=json            # `test` says if Zoho wants "form"
```

## 4. Check it

```sh
node --env-file=.env.local scripts/zoho-meeting-check.mjs whoami
node --env-file=.env.local scripts/zoho-meeting-check.mjs test --keep
node --env-file=.env.local scripts/zoho-meeting-check.mjs test --presenter <a teacher's zuid>
```

`whoami` shows the organiser's email, org ID, user ID (zuid), whether it's an org admin, and the edition.

`test` creates **"PGS handoff test (delete me)"** two days out, then reports:
- which body format Zoho accepted;
- the **embed URL** (`meetingEmbedUrl`);
- whether the upcoming list finds the meeting (that check prevents duplicates on retry);
- whether delete works.

With `--keep`, open the embed URL in a test page and check the whiteboard and host controls before deleting the meeting in Zoho.

`--presenter` checks whether Zoho accepts **a teacher as host** through the API.

Confirm the API host. `https://meeting.zoho.in/api/v2` is the default, but Zoho's docs only show `.com`. If `whoami` fails, use the `server` that `whoami` reports, or your address-bar host, followed by `/api/v2`.

## 5. Teacher as host

Each teacher is a Zoho One user. For the teacher to host, PGS needs their Zoho user ID (zuid):

```sql
insert into private.lms_zoho_presenters (staff_user_id, zoho_zuid)
values ('<teacher''s PGS user id>', '<their Zoho zuid>')
on conflict (staff_user_id) do update set zoho_zuid = excluded.zoho_zuid, updated_at = now();
```

Find a teacher's zuid in Zoho One admin, or run `whoami` signed in as them.

- **Without a mapping, or if Zoho refuses that presenter:** the organiser account hosts, and the teacher is made **co-host** in Zoho (Participants → ⋮ → Make co-host).
- **Later:** a PGS admin screen for this mapping.

## 6. Set up once in Zoho Meeting (Settings, as an org admin), reused by every meeting

- **Meeting defaults:**
  - automatic lock (Settings → Manage Organization);
  - join before host off;
  - recording settings.
- **Branding:** logo and colours.
- **Turn off Zoho's own invite and reminder emails** if Zoho sends them for API-created meetings, so learners don't get two of each. Check after the first real meeting.

## 7. Turn it on

1. Apply the migrations `20261224100000_lms_webinar_zoho_handoff.sql`, `20261225100000_lms_webinar_zoho_meeting.sql`, `20261226100000_lms_webinar_instant_and_open.sql` and `20261227100000_lms_webinar_approval_mail.sql`.
2. Set `ZOHO_MEETING_ENABLED=true`.
3. The sweep runs **every minute** through **Vercel Cron** (Vercel Pro). It is already in `vercel.json`:

   ```json
   "crons": [{ "path": "/api/cron/lms-webinar-handoff", "schedule": "* * * * *" }]
   ```

   - Vercel calls `GET /api/cron/lms-webinar-handoff` on the **production** deployment only (never previews), and sends `Authorization: Bearer $CRON_SECRET` itself.
   - Set `CRON_SECRET` in Vercel → Settings → Environment Variables (Production): a new long random string, not the local one. Without it every call answers 401.
   - Check it in Vercel → Settings → **Cron Jobs** → View Logs. Each run answers `{"ok":true,"processed":N,"enabled":true}`.
   - Locally nothing calls it. Call it by hand (or in a loop) to test reminders:

     ```powershell
     $s = (Select-String -Path .env.local -Pattern '^CRON_SECRET=(.*)').Matches[0].Groups[1].Value
     curl.exe -H "Authorization: Bearer $s" http://localhost:7001/api/cron/lms-webinar-handoff
     ```

## Still to build

- **The learner pages:**
  - sign-up (the trigger already queues the confirmation email);
  - the `/webinars/[id]` join page, which embeds `embed_url` or falls back to the join link, and needs Zoho added to the page's security headers (CSP `frame-src`, and microphone and camera in `Permissions-Policy`);
  - attendance from Zoho's participant report.
- **An admin screen** for the teacher → Zoho user mapping.
