# Loopboard (Kanban): living map

Status 2026-12-27: **LB-LAB** preview built (awaiting owner QC) · **LB-3** migration + **LB-4** live wiring tested on local Supabase only (not applied to any shared project).

LB-4 APIs: `/api/premium/loopboard` (signed-in student; staff View-as-Student is read-only) · `/api/staff/students/[studentId]/loopboard` (assigned mentor / manage_all). Card files are streamed same-origin, clean scans only. Local seed: `scripts/seed-loopboard-local.mjs` (refuses non-localhost).
Owner decisions: 2026-12-26 chat (also in Claude memory `loopboard-decisions-2026-12`).

## What it is

A tiny, student-friendly Jira board: one board per Premium student, run by the mentor; the student can move cards only where the mentor allows.
No sprints: "This week / this month" is a due-date view (`student_tasks.due_at`), not a sprints table.

## One truth (no second systems)

| Thing | Table |
|---|---|
| Columns | `student_board_columns` (+ `student_can_drop`) |
| Cards | `student_tasks` (+ `document_requirement_id`, `accent`) |
| Card document slot | `student_document_requirements` with `requirement_kind = 'task'` |
| Card files / versions | `student_documents` (Phase 4D upload → finalize → scan → review) |
| Card thread | `workspace_comments.task_id` |
| History | `audit_events` (existing workspace audit trigger) |

## Columns (existing defaults, `private.ensure_default_board_columns`)

| Column | Student can drop | Auto move |
|---|---|---|
| Journey Map | yes | — |
| In Progress | yes | — |
| Draft Phase | yes | student upload lands here |
| Completed | **mentor only** | mentor approval lands here |

The mentor can switch any column on/off (`student_can_drop`), and it takes effect immediately. A student needs **both** the source and the target column switched on.

## Document flow

```text
mentor marks card "needs a document"  → task slot created (name = card title)
student uploads (Phase 4D)            → card moves to Draft Phase; next upload blocked while waiting
mentor rejects (note required)        → card STAYS in Draft Phase; note posted to the card thread
student replies + uploads v2          → same slot, version 2
mentor approves                       → card moves to Completed
```

- Only mentor-marked cards take documents. Two cards with the same name get separate slots.
- Renaming a card renames its slot. Deleting a card deletes the slot only if it holds no documents.
- Upload Your Docs: the existing `#defaultDocs` view stays `required` only. The new `#docsFromLoopboard` tab = `requirement_kind = 'task'` (UYD-TABS gate, locked page).

## Server functions (LB-3)

| Function | Who | Notes |
|---|---|---|
| `public.loopboard_move_task(task, column, index?)` | student (own board, column rules) · assigned mentor / manage_all staff | same `loopboard_not_found` for missing vs forbidden; `loopboard_column_locked` for rule blocks |
| `public.loopboard_set_task_document(task, bool)` | staff only | unmark refused once documents exist (`loopboard_document_exists`) |
| trigger on `document_upload_sessions` | — | `loopboard_waiting_for_review` |
| trigger on `student_documents` | — | auto moves + rejection note → thread; `loopboard_reject_needs_note` |

Students still have no direct write on `student_tasks` (RLS unchanged).

## Gates

```text
LB-LAB  /preview/loopboard: in-memory lab, student/mentor toggle        BUILT, owner QC pending
LB-0    this doc                                                         DONE
LB-3    migration 20261227120000_lb3_loopboard_rules.sql + pgTAP 028    LOCAL PASS, not applied to preview/live
LB-4    /preview/loopboard-live on real tables: student + staff APIs      LOCAL PASS (browser flow), not on preview/live
LB-4b   card moves in the thread: audit_events trigger + loopboard_task_moves  LOCAL PASS (pgTAP 029 11/11, browser flow)
         migration 20261227130000_lb4b_loopboard_move_log.sql; card-panel look still waits on owner Figma
WS-LOOP v1 /workspace/loopboard shows the assigned student's board            LOCAL PASS
LB-5    smart refresh (owner pick over Supabase Realtime) + notifications   LOCAL PASS (pgTAP 030 13/13, 2-browser flow)
         migration 20261227140000_lb5_loopboard_notify_refresh.sql: re-order no longer spams the student,
         student drag → assigned mentor Ops notification, loopboard_board_version() fingerprint polled every 8s
         while the tab is visible (paused mid-drag). Workspace bell stays a locked "coming soon" stub.
UYD-TABS #defaultDocs / #docsFromLoopboard (locked page, own gate)
LB-6    Workspace overview table (owner pick 2026-12-27)                 LOCAL PASS (browser flow, 4 widths)
         /workspace/loopboard = one row per assigned student: cards per column, documents to review,
         last activity; review-first sort; row → that student's board (← All students). Look = temporary until Figma.
LB-UP   direct upload (2026-12-27)                                         LOCAL PASS (6 MB file, browser flow)
         card file → /api/premium/documents/upload-session → signed Storage upload → finalize (same Phase 4D
         path as Upload Your Docs); file bytes never touch our routes, so Vercel's 4.5 MB body cap doesn't apply.
         The Loopboard route no longer accepts files. Local dev only: the after-upload call marks the file clean.
LB-PREV separate preview database (2026-12-27, owner GO)                    APPLIED
         Supabase project "pgs-v3-preview" (ap-southeast-2): all 65 repo migrations, lab student + mentor seeded.
         Vercel pgs-v3-eternity: 5 Preview env vars scoped to branch feat/loopboard only (Supabase URL/keys +
         PGS_LOOPBOARD_PREVIEW_REF). Production and other previews unchanged. "oas av app" paused to free the slot.
         canSimulateScan(): lab stand-in marks card files clean only on local dev or that named preview project.
LB-VIEW signed-link file view (2026-12-27, owner "fix the large file view with signed link")  LOCAL PASS
         GET ?file=<id> → RLS read + scan_status clean → 302 to a 5-minute signed Storage link (same rule and
         lifetime as Upload Your Docs), logged as document.accessed. Bytes go Storage → browser, so Vercel's
         4.5 MB response cap no longer applies to viewing. CSP frame-src now also allows our own Supabase origin
         (needed for the in-drawer PDF preview). Local: 6 MB PDF opened in full; unknown id → 404.
MOTION  polish after visual lock
```

## Round 2 (branch feat/loopboard-2, from the owner's earlier "Loopboard Lab" mockup, 2026-12-29)

Owner decisions 2026-12-29: "senior" powers = existing **super_admin** (no new role) · card text = **markdown**
(rendered safely: no raw HTML, https links only, no remote images) · parents = static read-only view (titles,
stages, due dates, progress; no comments/files/drafts) · fellow-mentor access = 30 days default, 90 max,
view-only unless edit asked. Order = Claude's suggestion ("use yours").

```text
GATE   WHAT                                                              WHO      STATUS
R5     staff-only comments ("Student sees" / "Staff only")              Claude   LOCAL PASS · owner QC
         DB already had visibility + RLS (student can't read or write staff_only). New migration
         20261229120000_lb7_staff_only_comments.sql: refresh fingerprint counts only comments the caller may read,
         so a staff note doesn't refresh the student's board. pgTAP 031 8/8. Browser 6/6 (forged student
         staff_only → saved as visible). Mentor sees "Staff only" pill. In-memory lab (/preview/loopboard) unchanged.
B1     checklist inside a card + progress bar                            Claude   LOCAL PASS · owner QC
         migration 20261229130000_lb8_card_checklist.sql: student_task_checklist_items (RLS read = board readers,
         write = managing staff only), loopboard_toggle_check() for ticks (student or staff; same not-found),
         student_id copied from the card, max 30 per card, fingerprint covers items. pgTAP 032 12/12.
         Browser 11/11 (mentor adds/removes, student ticks, forged student add/remove → 403, mentor board
         catches up by itself, phone 390 no overflow). Tick shows at once, undone if the save is refused.
R1     parent read-only board (guardian portal DB exists, no page yet)   Claude   LOCAL PASS · owner QC
       guardian_student_board RPC (active guardian only; titles, column, due date, checklist count,
       doc stage; never card text/comments/files) · static section on /portal/students/[id] ·
       pgTAP 033 10/10 · browser 9/9 incl. phone 390 · lab parent loopboard-lab-parent@pgs.lab
B3+B4  student suggests a card (mentor accepts/declines) + private drafts Claude   LOCAL PASS · owner QC
       student_tasks.status live|draft|suggested · drafts hidden from student (RLS), parent, move log,
       refresh stamp, notifications; comments on drafts forced staff-only · no doc slot until live ·
       max 5 waiting suggestions · decline notifies the student · overview counts suggestions ·
       pgTAP 034 20/20 (028-033 still pass; 030 local-only leftover-notification noise) · browser 13/13
B2     templates: whole-journey (due from intake) + single card; super_admin publishes  Claude  LOCAL PASS · owner QC
       new permission loopboard.templates.manage (super_admin only) · loopboard_templates + _cards
       (40 cards, 30-line checklist each) · /workspace/loopboard/templates (manage = super admin;
       mentors read-only) · mentor applies from the board: every card arrives as a DRAFT ·
       document_on_publish makes the Upload Your Docs slot only on publish (also for hand-made drafts) ·
       mentor can delete a draft · audited · pgTAP 035 16/16 · browser 18/18
       NOT BUILT: due dates counted from the student's intake (needs owner answer: which date field)
R2-R4  fellow-mentor access + @mentions + super_admin approvals          D1-D6 = all recommended (2026-12-29)
       docs/LOOPBOARD-R2-R4-PLAN.md · R2a (DB+tests) → R2b (screens + R4 queue) → R3 (mentions)
R2a    loopboard_access_grants + Loopboard-only helpers + grant RPCs     Claude   LOCAL PASS · owner QC (no screens yet)
       permission loopboard.access.approve (super_admin) · Premium-wide helpers untouched ·
       pgTAP 036 33/33 (fellow never reads documents, requirements, notes, profile, general thread) ·
       full DB sweep: only known local/pre-existing failures (004, 017, 030 local lab data; 009, 019 NAV1 audit.read)
R2b    screens: board access panel · R4 queue /workspace/loopboard/access ·   Claude   LOCAL PASS · owner QC
       "Shared with you" · fellow view-only / edit board · student "Also helping" line (D4)
       loopboard_access_candidates (names only) · fellow docs = version + state only (D2) ·
       pgTAP 037 9/9 · browser 43/43 (fellow 404 on student desk; edit fellow refused rules/review/asking) ·
       lab fellow loopboard-lab-fellow@pgs.lab (mentor, not assigned) · TEMPORARY look until owner Figma
R3     @mentions in card threads                                         Claude   LOCAL PASS · owner QC
       loopboard_comment_mentions · loopboard_mentionable (names only) · loopboard_post_comment
       (comment + mentions in one save; picked ids re-checked; forged ids dropped; max 10) ·
       no access → 'waiting_access' + one-click view·30d request (managers, D6) → told after approval ·
       declined → silent · staff notes mention staff only · notifications open /workspace/loopboard?student=
       (safe-link list +2 paths; also fixes R2a approval link that 404'd for fellows) ·
       pgTAP 038 22/22 · browser 22/22 · R2b re-run 41/41 · TEMPORARY look until owner Figma
B10    markdown in card text (safe renderer)                             Claude   LOCAL PASS 2026-12-29 · own renderer (no package) · unit 11/11 · browser 10/10 · owner QC
B5     tags on cards (one-tap buttons, shared list)                      Claude   LOCAL PASS 2026-12-29 · owner QC
       loopboard_tags (name 1-24 unique, 6 mockup colours, max 16 active, archive never delete) ·
       loopboard_task_tags (max 6 per card) · loopboard_set_card_tags / loopboard_save_tags (audited) ·
       new permission loopboard.tags.manage = admin + super admin · page /workspace/loopboard/tags ·
       who taps: managing staff + edit fellows any card; student own suggestions only; parent sees names ·
       9 starting tags from the owner mockup's proposed list · pgTAP 039 25/25 · browser 21/21 ·
       also fixed: parent "Progress overview" counted drafts + waiting suggestions (lb16, live only)
B6     quick replies (one tap adds a ready-made line to the reply box)   Claude   LOCAL PASS 2026-12-29 · owner QC
       loopboard_snippets: reply_staff · reply_student · helper (reasons in "ask a colleague") ·
       starting lines from the owner mockup · max 12 per list, 160 chars, one line each ·
       admins + super admins edit them on /workspace/loopboard/tags (loopboard.tags.manage) ·
       student reads only the student list (RLS) · nothing is sent until Reply · pgTAP 040 13/13 · browser 15/15
       not here: mockup's decline reasons (needs a decline-reason field) · when/where picks (B8)
B7     "finish X first": mentor links a card to one it waits on (lb18)    Claude   LOCAL PASS 2026-12-29 (pgTAP 041 16/16, browser 17/17 + drag 2/2)
B8     student's when/where plan on a card + picks lists (lb19)          Claude   LOCAL PASS 2026-12-29 (pgTAP 042 17/17, 040 updated 13/13, browser 15/15)
B9     search and filters                                                 Claude   next
QC     each gate: owner Preview QC → LOCK                                 You
```

## Open owner decisions

1. `in_draft` document status: does it reopen upload like `rejected` (it does today), or block like `pending`?
2. Video on cards: the database allows PDF/JPG/PNG/DOC/DOCX up to 50 MB; video needs a new rule + size.
3. Student's own moves currently also send the student a "board updated" notification (existing trigger). Keep or silence for self-moves?
4. Figma for card drawer, thread, status pills, blocked-column look (lab uses temporary UI).
