# Loopboard — backend living map

Owner troubleshooting + QC log for the shared student Kanban (#PGS Loopboard). Update after each gate with WHAT · WHY · HOW.

**Interactive lab mockup (handover):** [`docs/loopboard-lab/index.html`](./loopboard-lab/index.html) — open in a browser. Switch Student / Mentor / Parent, drag cards, open cards; every action shows the API call, server checks, DB writes and the error codes. Sample data only, no Supabase.

Companions: [`FEED-TRACK-PROGRESS-KANBAN.md`](./FEED-TRACK-PROGRESS-KANBAN.md) (B6 = this board) · [`owner-business-rules.md`](./owner-business-rules.md) § Shared student Kanban · skill `pgs-backend-phase-wire`.

---

## Owner decisions (2026-12-06)

| # | Decision | Status |
|---|---|---|
| 1 | Students can move cards themselves | **Locked.** Assumed: up to Draft phase only; Completed = mentor approval. Owner to confirm. |
| 2 | Templates for mentors | **Locked.** Assumed: fixed templates per country/course, editable after applying. Owner to confirm. |
| 3 | Parent view | **Locked.** Reuse existing guardian portal (`student_guardian_relationships`, `private.is_active_guardian_for`). |
| 4 | Students create cards **only if the mentor allows it**, enforced on the backend | **Locked.** `student_board_permissions.can_create`, checked in route **and** inside the RPC. |

---

## One truth

```text
profiles (student)
  ├── student_board_permissions (NEW)      can_move · can_create  ← mentor switches
  ├── student_board_columns                 journey_map · in_progress · draft_phase · completed
  │     └── student_tasks (EXTEND)          + kind · accent · badge · origin · prerequisite_task_id
  │           │                                · review_state · plan_when · plan_where · template_item_id
  │           ├── student_task_checklist_items (NEW)
  │           └── review_queue_items.source_task_id (EXTEND)  ← "Send for review"
  └── student_guardian_relationships        parent read-only via RPC
board_templates → board_template_items (NEW)   due = intake − offset_days_before_intake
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
| RPC | `guardian_student_board(student_id)` | Parent | Titles, stages, due dates, progress only | new | B6h |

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

## Open questions

1. Completed only via mentor approval — confirm.
2. Templates fixed + editable — confirm; which templates first?
3. Students delete own cards, or archive only?
4. Parents: details + checklists, or titles/stages/dates only?
5. Refresh on load vs Supabase Realtime?
6. File limits: 10 MB per file and 200 MB per student OK?
7. Markdown on students' own cards, or plain text only?

---

## Phase log

| When | What |
|---|---|
| 2026-12-06 | **L-LAB** interactive handover mockup `docs/loopboard-lab/index.html` + this map. No product code. |
| 2026-12-06 | **L-LAB2** lab fully working: pointer drag (mouse + touch long-press) with reorder inside a stage, keyboard drag (Space · arrows · Esc), card editing (title, details, due, colour, badge, prerequisite), checklist add/remove, comments with staff-only visibility, filters + search, undo, reset, saved in browser. Added endpoints: staff checklist, comment `task_id`, student checklist/comments. Student move body uses `before_task_id`; server keeps gapped `sort_order`. |
| 2026-12-06 | **L-LAB3** templates gallery (5 whole-journey with live due dates from intake, 6 single-card), quick add with colour swatches + quote style, one-click colour change, quote cards, markdown details (toolbar, write/preview, safe renderer), images (thumbnail on card, lightbox), documents, https links, attachment allowlist/size refusals. New tables sketched: `student_task_attachments`, `card_templates`. |
