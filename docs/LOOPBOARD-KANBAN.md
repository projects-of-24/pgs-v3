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

## Open owner decisions

1. `in_draft` document status: does it reopen upload like `rejected` (it does today), or block like `pending`?
2. Video on cards: the database allows PDF/JPG/PNG/DOC/DOCX up to 50 MB; video needs a new rule + size.
3. Student's own moves currently also send the student a "board updated" notification (existing trigger). Keep or silence for self-moves?
4. Figma for card drawer, thread, status pills, blocked-column look (lab uses temporary UI).
