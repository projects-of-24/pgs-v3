# Loopboard — backend living map

Owner troubleshooting + QC log for the shared student Kanban (#PGS Loopboard). Update after each gate with WHAT · WHY · HOW.

**Interactive lab mockup (handover):** [`docs/loopboard-lab/index.html`](./loopboard-lab/index.html) — open in a browser. Switch Student / Mentor / Fellow mentor / Senior-admin / Parent, write cards in the composer (draft, create, suggest), build and publish templates, @mention a mentor and grant access, drag cards, open cards; every action shows the API call, server checks, DB writes and the error codes. Sample data only, no Supabase.

Companions: [`FEED-TRACK-PROGRESS-KANBAN.md`](./FEED-TRACK-PROGRESS-KANBAN.md) (B6 = this board) · [`owner-business-rules.md`](./owner-business-rules.md) § Shared student Kanban · skill `pgs-backend-phase-wire`.

---

## Owner decisions (2026-12-06)

| # | Decision | Status |
|---|---|---|
| 1 | Students can move cards themselves | **Locked.** Assumed: up to Draft phase only; Completed = mentor approval. Owner to confirm. |
| 2 | Templates for mentors | **Locked.** Assumed: fixed templates per country/course, editable after applying. Owner to confirm. |
| 3 | Parent view | **Locked.** Reuse existing guardian portal (`student_guardian_relationships`, `private.is_active_guardian_for`). |
| 4 | Students create cards **only if the mentor allows it**, enforced on the backend | **Locked.** `student_board_permissions.can_create`, checked in route **and** inside the RPC. |
| 5 | Explicit Save, Create card, Save as draft | **Proposed.** `student_tasks.status` live / draft / suggested. Drafts visible only to the author. Suggesting is a **third mentor switch** `can_suggest` (default on, so a student who can't create cards can still ask). Max 10 waiting; the mentor accepts or declines. Turning it off hides the box; suggestions already sent stay for the mentor to answer. |
| 6 | Templates are built in the backend, not hard-coded | **Proposed.** Staff save drafts and send them for review; only `templates.publish` holders (admin, SA, named senior mentors) publish. Publishing freezes an immutable version; applying uses that version. |
| 7 | Parents watch read-only | **Proposed.** The same rows through `guardian_student_board()`, live cards only. No copy is made. Summary strip plus a weekly digest switch. |
| 9 | Card opens on the writing box, email-style | **Proposed.** Message box sits right under the title: text, files, images and links sent together, quick replies, Student sees / Staff only, Send (Ctrl+Enter). Unsent text and files are kept as a draft. Editing the card itself moves into a folded "Edit card" section. |
| 10 | Repeated values are buttons, not typing | **Proposed.** Tags (replace the free-text badge), due date (Today, +3 days, +1 week, +2 weeks, End of month), plan when/where, decline reasons, helper reasons, quick replies. Lists live in `board_labels` and `board_snippets`; only admins and super admins with `board.settings.manage` edit them. |
| 8 | Mentor @mentions a senior or fellow mentor | **Proposed.** A mention never grants access. The assigned mentor requests view or edit access for 1–90 days; a `helpers.grant` holder approves (and can't approve themselves) or grants directly; access can be revoked. Without a grant: 404. |

---

## One truth

```text
profiles (student)
  ├── student_board_permissions (NEW)      can_move · can_create · can_suggest  ← mentor switches
  ├── student_board_columns                 journey_map · in_progress · draft_phase · completed
  │     └── student_tasks (EXTEND)          + kind · accent · badge · origin · prerequisite_task_id
  │           │                                · review_state · plan_when · plan_where · template_item_id
  │           ├── student_task_checklist_items (NEW)
  │           └── review_queue_items.source_task_id (EXTEND)  ← "Send for review"
  └── student_guardian_relationships        parent read-only via RPC
  │           + status (live|draft|suggested) · owner_id
  ├── student_helper_grants (NEW)          staff_id · scope view|edit · status · expires_at
  └── workspace_comments → comment_mentions (NEW, notified=false until access)
board_templates (+ status, current_version) → board_template_items · board_template_versions (NEW, immutable)
board_labels → student_task_labels (NEW, max 6 per card) · board_snippets (NEW)
student_task_attachments + comment_id (files sent with a message)
card_templates (+ status, version)          due = intake − offset_days_before_intake
```

No second board dataset for any role (owner rule).

---

## Call stack (every write)

```text
1 Browser component  →  2 Next.js route  →  3 Guard requirePremiumActor()  →  4 Supabase RPC/table + RLS  →  5 trigger notify + premium_audit_logs
```

Students keep **read-only RLS** on tables. Every student write is a `security definer` RPC that re-checks ownership, the mentor switch, the target stage and prerequisites — so a route bug cannot bypass the mentor's permission.

---

## Endpoints

| Method | Path | Who | Does | Status | Gate |
|---|---|---|---|---|---|
| GET | `/feed_track_progress` (server render, `loadProgressBoard`) | Student | Read board | new loader | B6a |
| POST/PATCH | `/api/staff/students/{id}/workspace/tasks` | Mentor, Admin | Create/edit card + new fields | extend | B6b/B6c |
| DELETE | `/api/staff/students/{id}/workspace/tasks` | Mentor, Admin | Delete card | exists | B6b |
| PATCH | `/api/staff/students/{id}/board/order` | Mentor, Admin | Bulk reorder after drag (one transaction) | new | B6b |
| PUT | `/api/staff/students/{id}/board/permissions` | Mentor, Admin | Set `can_move` / `can_create` | new | B6f |
| POST | `/api/staff/students/{id}/board/reviews/{taskId}/decision` | Mentor, Admin | Approve → Completed, or request changes | new | B6d |
| POST | `/api/staff/students/{id}/board/apply-template` | Mentor, Admin | Cards from template, idempotent | new | B6e |
| GET | `/workspace/loopboard` | Mentor, Admin | Cockpit: overdue · stuck > 14 days · waiting review (assigned only) | new | B6g |
| POST | `/api/student/board/tasks` | Student | Create own card if `can_create` (max 50) | new | B6f |
| PATCH | `/api/student/board/tasks/{taskId}/move` | Student | Move if `can_move`; never Completed; prerequisite done | new | B6f |
| PATCH | `/api/student/board/tasks/{taskId}/checklist/{itemId}` | Student | Tick item | new | B6c |
| POST/DELETE | `/api/student/board/tasks/{taskId}/checklist` | Student | Add/remove items on own cards | new | B6f |
| POST | `/api/student/board/tasks/{taskId}/comments` | Student | Comment (always student_visible) | new | B6c |
| POST | `/api/student/board/tasks/{taskId}/attachments/upload-url` | Student | Signed upload URL (image or document), any card on own board | new | B6i |
| POST | `/api/student/board/tasks/{taskId}/attachments` | Student | Confirm upload, or add an https link | new | B6i |
| DELETE | `/api/student/board/tasks/{taskId}/attachments/{id}` | Student | Remove own attachment + stored file | new | B6i |
| POST/DELETE | `/api/staff/students/{id}/workspace/attachments` | Mentor, Admin | Same, any card | new | B6i |
| GET | `/api/board/attachments/{id}/url` | Student, Mentor, Admin | 5-minute signed link, only when `scan_status='clean'` | new | B6i |
| GET | `/api/board/templates` | Mentor; student with `can_create` | Whole-journey + single-card templates | new | B6e |
| POST/PATCH/DELETE | `/api/staff/students/{id}/workspace/checklist` | Mentor, Admin | Checklist items on any card | new | B6c |
| POST | `/api/staff/students/{id}/workspace/comments` | Mentor, Admin | Card comment, `task_id` + visibility | extend | B6c |
| PATCH | `/api/student/board/tasks/{taskId}/plan` | Student | When / where plan | new | B6c |
| POST | `/api/student/board/tasks/{taskId}/submit-review` | Student | Draft-phase card → review queue | new | B6d |
| PATCH/DELETE | `/api/student/board/tasks/{taskId}` | Student | Own cards only (`origin='student'`) | new | B6f |
| RPC | `guardian_student_board(student_id)` | Parent | Titles, stages, due dates, progress only (live cards) | new | B6h |
| RPC | `invite_student_guardian` | Staff manage_all | Invite a parent | exists | B6h |
| PUT | `/api/staff/students/{id}/workspace/tasks/{taskId}/labels` · `/api/student/board/tasks/{taskId}/labels` | Mentor, helper (edit), Admin · Student own cards | One-tap tags | new | B6m |
| POST | `…/comments` with `attachments[]` | Anyone who can comment | Message plus files and links in one send | extend | B6m |
| GET | `/api/board/settings` | Board users | Active tags, quick replies, quick picks | new | B6m |
| PUT | `/api/admin/board-settings/labels` · `/snippets` | `board.settings.manage` (Admin, SA) | Edit tags and quick lists | new | B6n |
| POST | `/api/student/board/tasks/{taskId}/publish` | Draft author | Draft → live | new | B6j |
| POST | `/api/student/board/suggestions` | Student with `can_suggest` | Suggest a card | new | B6j |
| POST | `/api/staff/students/{id}/board/suggestions/{taskId}/decision` | Mentor, Admin | Accept or decline | new | B6j |
| POST/PATCH | `/api/staff/board-templates` · `/card-templates` (+ `/{id}/review`) | Staff | Draft, send for review | new | B6k |
| POST | `/api/staff/board-templates/{id}/publish` · `/archive` | `templates.publish` | New immutable version / hide | new | B6k |
| POST | `/api/staff/students/{id}/helpers/requests` | Assigned mentor | Ask for helper access | new | B6l |
| POST | `/api/staff/helpers/requests/{id}/decision` | `helpers.grant` | Approve / decline | new | B6l |
| POST/DELETE | `/api/staff/students/{id}/helpers` | `helpers.grant` / assigned mentor | Grant directly / revoke | new | B6l |

Student routes take **no student ID** in the URL; it comes from the session.

### Error codes

| Code | HTTP | When |
|---|---|---|
| `BOARD_MOVE_NOT_ALLOWED` | 403 | Mentor switch off |
| `BOARD_CREATE_NOT_ALLOWED` | 403 | Mentor switch off |
| `COMPLETED_REQUIRES_MENTOR` | 422 | Student targets Completed |
| `PREREQUISITE_OPEN` | 409 | Locked step |
| `IN_REVIEW` / `NOT_IN_DRAFT` | 409 | Review flow misuse |
| `CARD_LIMIT` | 422 | > 50 student cards |
| `COMPLETED_LOCKED` | 422 | Student moves a card out of Completed |
| `PREREQUISITE_CYCLE` | 422 | Two cards would wait for each other |
| `UNSUPPORTED_TYPE` | 415 | File type not on the allowlist |
| `FILE_TOO_LARGE` | 413 | Over 10 MB |
| `INVALID_URL` | 422 | Link not https |
| `ATTACHMENT_LIMIT` | 422 | 20 per card / 200 MB per student |
| `SUGGESTION_PENDING` | 409 | Student moves a suggestion not yet accepted |
| `SUGGEST_NOT_ALLOWED` | 403 | Mentor switch off |
| `SUGGESTION_LIMIT` | 422 | 10 suggestions already waiting |
| `MENTION_NOT_ALLOWED` | 422 | Student mentions someone outside their team |
| `FORBIDDEN` | 403 | Publish without `templates.publish`, approve without `helpers.grant` |
| `LABEL_INVALID` / `SNIPPET_INVALID` | 422 | Duplicate or over-long names, more than 16 tags, more than 12 items in a list |
| `NOT_FOUND` | 404 | Missing **or** not yours (same message, no oracle) |

SQL sketches for the migrations and `student_move_task` are in the lab page (§ Database changes).

---

## Day-1 security

| Risk | Measure |
|---|---|
| Cross-student read/write | Session-derived student ID; staff routes check `mentor_assignments`; RLS `can_access_premium_student` stays |
| Forged call with switch off | Route check + RPC check |
| Student edits mentor card via table | No student UPDATE policy; RPCs only touch allowed columns |
| Card spam | 50 cards/board, 20 writes/min/user |
| Parent sees private data | Guardian RPC returns safe columns only |
| Script via markdown | Stored as text; render with react-markdown + rehype-sanitize, raw HTML off; links https/mailto only; no remote images |
| Harmful upload | Private bucket `board-attachments`, server-built path, MIME + extension allowlist, 10 MB, download only after scan clean, images re-encoded (EXIF stripped) |
| Unsafe links | https only, domain shown, `rel="noopener noreferrer nofollow"` |
| Mention used as a backdoor | Mention stored with `notified=false`; no access, no notification until a grant is approved |
| Helper access forever | Scope + 1–90 day expiry checked in RLS on every request; revoke is instant; approver ≠ grantee |
| Drafts leak | Readable by `owner_id` only; never notified; guardian RPC returns live only |
| Template change rewrites boards | Published versions are immutable; existing cards never rewritten |
| Anyone invents tags | Writes need `board.settings.manage`; card tag ids must exist and be active |
| Audit | `premium_audit_logs` on every write and denial (`reason_code`) |

---

## Gates (one at a time, each needs GO AHEAD)

| Gate | Ships | DB |
|---|---|---|
| **B6a** | Figma board ← real cards, read-only, Premium | No |
| B6b | Ops board with dnd-kit, old staff form board removed | RPC |
| B6c | Colour · badge · checklist · plan fields | Yes |
| B6d | Send for review ↔ #reviewQueue; approve → Completed | Small |
| B6e | Templates gallery (whole journey + single cards), quick add with colour swatches | Yes |
| B6f | Mentor switches + student move/create/own edit | Yes |
| B6g | Global mentor cockpit `/workspace/loopboard` | No |
| B6h | Board in guardian portal | RPC |
| B6i | Attachments (images, documents, links) + markdown details | Yes |
| B6j | Card composer: Save draft · Create card · Suggest; unsaved-changes bar | Yes |
| B6k | Template builder: draft, review, publish, archive, versions | Yes |
| B6l | @mentions + helper grants (ties to SO-5 @helpers) | Yes |
| B6m | Card opens on the message box; tags, dates, plans and reasons as buttons | Yes |
| B6n | Admin settings page for tags, quick replies and quick picks | Yes |

## Open questions

1. Completed only via mentor approval — confirm.
2. Templates fixed + editable — confirm; which templates first?
3. Students delete own cards, or archive only?
4. Parents: details + checklists, or titles/stages/dates only?
5. Refresh on load vs Supabase Realtime?
6. File limits: 10 MB per file and 200 MB per student OK?
7. Markdown on students' own cards, or plain text only?
8. **Who is "senior"?** No senior-mentor role exists (DB roles: mentor, admin, super_admin, read_only_staff). Proposal: `helpers.grant` + `templates.publish` permissions for admins, SAs and named senior mentors.
9. Helper defaults: 30 days, max 90, view-only unless edit is asked for?
10. ~~Suggestions always on?~~ Now a mentor switch. Default **on** or **off** for new students?
11. Starting tags: Important, Urgent, Waiting on student, Waiting on university, Documents, Finance, Visa, Test prep, Needs a call. Add or drop any?
12. Should named senior mentors also get `board.settings.manage`, or admins and SAs only?
13. Students tag their own cards, or no tags for students?

---

## Phase log

| When | What |
|---|---|
| 2026-12-06 | **L-LAB** interactive handover mockup `docs/loopboard-lab/index.html` + this map. No product code. |
| 2026-12-06 | **L-LAB2** lab fully working: pointer drag (mouse + touch long-press) with reorder inside a stage, keyboard drag (Space · arrows · Esc), card editing (title, details, due, colour, badge, prerequisite), checklist add/remove, comments with staff-only visibility, filters + search, undo, reset, saved in browser. Added endpoints: staff checklist, comment `task_id`, student checklist/comments. Student move body uses `before_task_id`; server keeps gapped `sort_order`. |
| 2026-12-06 | **L-LAB3** templates gallery (5 whole-journey with live due dates from intake, 6 single-card), quick add with colour swatches + quote style, one-click colour change, quote cards, markdown details (toolbar, write/preview, safe renderer), images (thumbnail on card, lightbox), documents, https links, attachment allowlist/size refusals. New tables sketched: `student_task_attachments`, `card_templates`. |
| 2026-12-06 | **L-LAB4** card composer (write like a post: title, markdown toolbar + preview, stage, colour, quote, checklist, due, files, links) with **Save as draft / Create card / Suggest to mentor**; drawer unsaved-changes bar (Save / Discard, prompt on close, Ctrl+S); card status live/draft/suggested; mentor accepts/declines suggestions; **template builder** (journey + card templates, steps add/reorder/remove, draft → review → publish/archive, versions); parent summary strip + digest + mentor-side guardian invite (existing RPC); **@mentions** with autocomplete and **helper grants** (request, approve, grant, revoke, expiry); Fellow mentor and Senior/admin roles. 25 browser checks pass at 1400 px and 390 px; touch drag re-checked. |
| 2026-12-06 | **L-LAB5** card drawer reordered around an email-style message box (text + images + files + links in one send, quick replies, visibility switch, unsent draft kept); tags replace the free-text badge (one-tap buttons on cards, in the composer and as a board filter); due-date, plan, decline-reason and helper-reason buttons; admin-only **Tags and quick replies** panel (`board.settings.manage`; mentors read-only, forged write → 403); iPhone date field overflow fixed; drawer animation off under reduced motion. 48 browser checks pass on desktop and iPhone 13. |
| 2026-12-06 | **L-LAB5b** "Student can suggest cards" is a mentor switch (`can_suggest`, default on). With create and suggest both off the student sees no add box; a forged call gets 403 `SUGGEST_NOT_ALLOWED`. |
