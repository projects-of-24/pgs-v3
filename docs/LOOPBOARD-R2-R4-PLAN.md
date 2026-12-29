# Loopboard R2–R4 — fellow mentors, @mentions, super admin approvals (PLAN, not built)

Status: **PLAN · waiting for owner decisions D1–D6 and `GO AHEAD R2a`** · written 2026-12-29 (Opus)
Branch: `feat/loopboard-2` (PR #84) · Tracker: `docs/LOOPBOARD-KANBAN.md` round 2

Owner decisions already locked (2026-12-29):
- "Senior" = the existing **super_admin** role. No new role.
- Fellow-mentor access: **30 days by default, 90 at most**, **view-only unless edit is asked for**.
- Parents: static read-only view (R1, done). Parents never @mention and are never mentioned.

---

## PREFLIGHT

| | Verdict |
|---|---|
| DB | **DB GAP**: we need to create `loopboard_access_grants` and `loopboard_comment_mentions`, two Loopboard-only access helpers, and one permission `loopboard.access.approve` (super_admin). Loopboard policies/RPCs switch to the new helpers. |
| API | Staff Loopboard route gets a Loopboard-only actor resolver (assigned mentor · manage_all · **active grant**). New: `POST /api/staff/loopboard/access` (request / approve / decline / revoke) and a mentionable-people read. |
| Pages | Workspace board (people-with-access panel, @ autocomplete) · Workspace overview ("Shared with you") · new `/workspace/loopboard/access` (super admin queue) · student board (who is helping, D4). |

## WHAT I FOUND

1. **Board access today = the whole Premium workspace's access.** `private.can_access_premium_student` and `private.is_active_mentor` gate Loopboard **and** documents, document requirements, alerts, the Premium profile, university picks, counselor notes and more (11 migrations use them).
   → **If we widened those helpers for fellow mentors, a "Loopboard view" grant would also open the student's documents, notes and profile.** So R2 must not touch them.
2. `mentor_assignments` allows **one active mentor per student** (unique index). Fellow mentors cannot be modelled as extra assignments without breaking that rule and everything built on it.
3. There is a proven grant pattern already: **`document_shares` (Phase 4E)**: recipient is staff, `expires_at` capped (30 days there), `revoked_at/by`, checked at read time. R2 copies this shape (not the table).
4. Staff notifications: `private.enqueue_staff_notification(...)` exists (used by LB-5, B3). No queue/cron is needed: expiry is checked at read time.
5. Workspace board page only opens `?student=` if the viewer is the assigned mentor or has `manage_all`; the staff Loopboard API uses `requirePremiumActor(studentId, "manage")`. Both need a Loopboard-only path for grantees.
6. Side finding for the B2 intake question: `premium_workspace_profiles.intake_label` exists, but it is **free text** (e.g. "Sept 2027"), not a date. Due-from-intake still needs your answer.

## PLAN

### Gate R2a — grants in the database (no UI)

```text
loopboard_access_grants
  id · student_id → profiles · grantee_id → staff_profiles
  level        'view' | 'edit'
  status       'requested' | 'active' | 'declined' | 'revoked'
  days         1–90 (default 30)          reason (≤ 500, required)
  requested_by · requested_at
  decided_by · decided_at · expires_at  (= decided_at + days, ≤ 90 days)
  revoked_by · revoked_at
  one open (requested|active) grant per student+grantee
  "active" really means: status = 'active' and expires_at > now()   ← checked on every read
```

Loopboard-only helpers (the Premium-wide ones stay exactly as they are):

```text
private.loopboard_can_read(student)  = can_access_premium_student(student) OR active grant (view|edit)
private.loopboard_can_write(student) = can_manage_premium_student(student) OR active 'edit' grant
private.loopboard_sees_drafts(student) += active grant (view|edit)   (fellows are staff)
```

Swapped in **only** on Loopboard objects:
- `student_tasks`, `student_board_columns` (read), `student_task_checklist_items`, card comments (`workspace_comments` rows **with `task_id`** only — a new additive policy; the general thread keeps today's policy)
- RPCs: move, toggle, set live / decline / delete draft, apply template, board version, move history

What an **edit** grant does **not** get (D1 default): column rules, document review (approve / request changes), and opening card files (D2).

RPCs (all `security definer`, actor from `auth.uid()`, same "not found" answer for missing vs forbidden):
- `loopboard_request_access(student, grantee, level, days, reason)` — caller must be the assigned mentor or `manage_all` staff for that student. Grantee must be active staff with `student_workspace.read` and not already the assigned mentor (D5). Notifies every super admin.
- `loopboard_decide_access(grant, approve, level?, days?)` — `loopboard.access.approve` only (super_admin). May lower level/days, never raise above 90. Notifies requester + grantee.
- `loopboard_revoke_access(grant)` — super admin, the requester, or the student's assigned mentor. Effective at once.
- Every step writes `audit_events` (`loopboard.access.requested|approved|declined|revoked`).

### Gate R2b — the screens for R2 + R4

- **Board header (mentor):** "People with access" → assigned mentor, active fellows (level · until date · Revoke), pending requests; "Ask for a colleague's help" form (person · view/edit · days · reason).
- **Super admin queue** `/workspace/loopboard/access`: requests oldest first (student · requester · grantee · level · days · reason) → Approve (can lower level/days) / Decline; plus all active grants with Revoke.
- **Fellow's Workspace overview:** new "Shared with you" table (student · level · until), opens the board with `canWrite` = edit grant.
- **Student board (D4):** one line "Also helping: Priya D. (view) until 28 Jan".

### Gate R3 — @mentions

```text
loopboard_comment_mentions
  comment_id → workspace_comments · student_id · mentioned_user_id → auth.users
  state 'notified' | 'waiting_access'          created_at · notified_at
```

- The browser sends **the picked person ids** with the comment; the server re-checks each one. Free-text "@name" is never trusted.
- `loopboard_mentionable(student)` returns names only:
  - student → their assigned mentor + active fellows
  - staff → active staff with `student_workspace.read` (no emails, no roles)
  - parents → nobody
- Mentioned person **can** see the board → staff notification at once ("Rahul mentioned you on Aisha K.'s card …").
- Mentioned person **cannot** → mention saved as `waiting_access`, author sees "Priya can't see this board yet. Ask super admin to give access?" → pre-filled R2 request (view · 30 days). On approval, waiting mentions are notified; on decline they stay silent.
- **A mention never gives access by itself.**
- Staff-only notes can mention staff only; the student never learns about them.

## BEFORE → AFTER

| | Before | After |
|---|---|---|
| Who sees a student's board | the student, assigned mentor, read_all / manage_all staff | + a fellow mentor with an approved, unexpired grant (board only) |
| Fellow sees documents / notes / profile | — | still **no** (helpers untouched) |
| Ask a colleague in | not possible | @mention → access request → super admin approves |
| Super admin | can see everything already | + approves / declines / revokes fellow access |
| Access ends | — | automatically at expiry, or at once on revoke |

## FILES (planned)

- `supabase/migrations/2026…_lb12_access_grants.sql` + `supabase/tests/036_lb12_access_grants.sql` (R2a)
- `supabase/migrations/2026…_lb13_mentions.sql` + `supabase/tests/037_lb13_mentions.sql` (R3)
- `src/features/loopboard/access-server.ts`, `src/app/api/staff/loopboard/access/route.ts`
- `src/app/api/staff/students/[studentId]/loopboard/route.ts` (actor resolver)
- `src/app/workspace/(shell)/loopboard/page.tsx`, new `…/loopboard/access/page.tsx`
- `src/features/loopboard/loopboard-lab.tsx` (+ css): access panel, @ autocomplete, mention chips
- `src/lib/staff-auth.ts`, `src/lib/operations-staff-access.ts` (new permission key)

## Security tests (pgTAP, written before UI)

Grant state × actor × action matrix, at least:
- requested / declined / revoked / **expired** grant → board invisible (same "not found")
- view grant → read cards + card thread; cannot move, comment, tick, publish, apply template
- edit grant → can do card work; cannot change column rules or review documents
- **any grant → still cannot read** `student_documents`, `student_document_requirements`, `counselor_notes`, `premium_workspace_profiles`, the general (non-card) thread
- only `loopboard.access.approve` decides; admin and mentor cannot; nobody approves above 90 days
- student and parent views unchanged; mentions: forged ids refused, waiting mentions silent until approval

## ELI5

Today the student's board has one key ring: the student, their mentor and the bosses. R2 adds a **visitor badge** for one board only, signed by a super admin, with an end date printed on it. The badge opens the Loopboard room, never the filing cabinet (documents, notes, profile). An @mention is a knock on the door: if the person has a badge they're called in; if not, it asks a super admin for one.

## NOT IN THIS CHANGE

Parents (unchanged) · email notifications (go-live item) · fellows on Ops `/ops/students/[id]` desk tabs · B10 markdown · B5–B9 · due dates from intake · motion.

## DECISIONS NEEDED (owner)

| # | Question | My recommendation |
|---|---|---|
| D1 | What can an **edit** fellow do? | Cards, checklist, card comments, moves, drafts, apply templates. **Not** column rules, **not** approving/rejecting documents. |
| D2 | Can a fellow **open card files** (SOP, passport scan…)? | **No** in v1 (they see "v2 uploaded" only). Opening files means widening document access — separate decision. |
| D3 | A super admin asks for access for someone: approve automatically? | Yes, auto-approved and audited (they are the approver anyway). |
| D4 | Does the **student see** who else is helping? | Yes, one line "Also helping: Priya D. (view) until 28 Jan". |
| D5 | Who can be a fellow? | Mentors and admins. Not read-only staff. |
| D6 | Who may **ask** for access? | The assigned mentor and manage_all staff for that student; @mention by any staff member who can manage that student creates the same request. |

Gate order after your answers: **R2a** (DB + tests) → **R2b** (screens, includes R4 queue) → **R3** (mentions). One GO AHEAD each.
