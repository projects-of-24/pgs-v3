# #feed Track Your Progress (Premium) — iPad pass (601–1366) — 2026-12-06

Owner iPad Figma: file `hOGQsV81xqKuasRdpdLYdM` (ipad), frame **67:8175** "#feed track your progress" (834 wide). Figma = layout; fonts ours (Roboto ≥16 / Bebas ≥30).
Lab: `/preview/feed-track-progress-premium`. The Premium shell is shared with live `/feed_track_progress` (doorman), so the rules are gated by a lab-only prop: `ipadLab` → `data-pgs-ipad-lab` (only `src/app/preview/feed-track-progress-premium/page.tsx` passes it). Live keeps its current iPad look.

CSS (both imported after the bake in `feed-track-progress-premium-shell.tsx`):
- `feed-track-progress-ipad-desk.css` — **GENERATED** by `scripts/gen-ftp-ipad-desk.mjs` (never hand-edit; re-run after any Track Progress CSS change). = every desk `@media (min-width: 1367px)` block of the modules, lengths × 0.8, fonts kept, lab prefix. Meters/notes/intro/tips/drop 601–1366; board + pathway 801–1366.
- `feed-track-progress-premium-ipad.css` — hand rules (hero, seams, board band, Figma fixes, compact band).

Recipe + audit: `docs/IPAD-AUDIT-CHECKLIST.md`.

## Block status

| # | Block | Figma | iPad 801–1366 | 601–800 |
|---|---|---|---|---|
| 0 | Seams | — | intro → meters 54 · meters → #PGS Loopboard 72 · board → tips 72 · tips → Resource drop 72 (Loopboard intro + arrow + board = one section) | same |
| 1 | Hero | 67:8176 · 67:8177 · 67:8192 | phone stack (title · alerts · intro) · top 47.88 (≈160 @834) · alerts note = phone ×1.5 (`zoom: 1.5`, 245.75 → 368.6) · intro 339, 16px (phone 14) | same |
| 2 | Meters (#draftMeter · #reviewQueue · #counselorNotes) | 67:8195 | desk arrangement ×0.8 → panels 624 (Figma 625.3) · row labels 16 (desk 19.2) so rows hold ~one line | 85% rail (511 @601) · "+N completed" under the list (right) · notes: one column, arrows in flow |
| 3 | #PGS Loopboard intro + arrow | 67:8414 · 67:8439 | desk ×0.8 | same |
| 4 | Board | 67:8194 · 67:8264 | black band **85%** (owner QC; Figma 804) · 4 columns (165 @834 · 222 @1100 · 278 @1366) · tickets fill the column · "STEM PATHWAY" block bottom-right (desk ×0.8) | 85% band · 2 × 2 columns (four 135 columns too narrow; no side-scroll) |
| 5 | Useful tips | 67:8421 | desk ×0.8 | same |
| 6 | Resource drop | 67:8451 | 85% rail, left (x 63 @834) · title Bebas 48 (desk 76.8, clamped) | same |

## Scrutiny notes / owner decisions

1. Board on compact iPad (601–800) = 2 × 2 grid — not in the Figma (834 only). Alternative was the phone side-scroller (slider) — rejected by the "no sliders" rule. Owner call.
2. Board tickets keep the desk ticket type (~13–14) inside 189 columns (desk lock, board is the Loopboard stand-in until the owner's Loopboard swap).
3. "Important" badge overlapped the first ticket title → badge floats top-right, title wraps round it (no mid-word break at 165).
4. Lab data: alerts, tips and resource drop are **wired** and the lab DB has none → empty states ("No alerts right now…", "No tips yet…", "No resources yet…"). Figma shows filled ones; layout of the filled tips carousel (card 570 + edge arrows) can only be QC'd with data.
5. Review rows at 16px wrap two lines where the Figma copy (~12) holds one ("Scholarship Essay Reviewed").
6. Resource drop title clamped to 48 (Figma ~49 tall) — display type rule, still Bebas ≥30.

## Audit 2026-12-06 (Sonnet) — no blockers, fixed

- Generator carried desk sub-16 copy into iPad → counselor-notes body (13.1), tips label (14.08), pathway chip (15.36) raised to 16.
- Resource-drop empty text sat centred (x 268) under a left title (x 63) → left-aligned with the title.
- Compact meters: desk row min-height dropped once "+N" moves under the list.
Notes, not changed: board ticket / task / note / badge text stays desk 11.2–14.4 (Loopboard stand-in, scrutiny note 2) · compact meter panels keep some air under "+N" (Bebas count line height) · STEM PATHWAY block sits left under the 2 × 2 board at 601–800 (bottom-right at 801+) · notes arrows' focus ring needs a manual Tab check (up arrow is disabled at start).

## Regression

Every rule sits inside 601–1366 / 801–1366 / 601–800 media queries under `[data-pgs-ipad-lab]` → desk 1500 / phone 390 untouched; live `/feed_track_progress` never gets the attribute. No horizontal overflow at 1366 · 1100 · 834 · 800 · 750 · 601. `pnpm typecheck` clean.

## Owner QC 2026-12-06

- "kanban cover 85% width" → board band `min(804, 100% − 30)` → **85%** at 601–1366 (709 @834 · 1161 @1366 · 511 @601). Columns 165 @834.
- Narrower columns split "Twilio integra-tion" next to the Important badge → badge floats top-right, title `word-break / overflow-wrap: normal` (lab only) → "Twilio / integration".
- No overflow at 1366 · 1100 · 834 · 800 · 750 · 601; desk 1500 / phone 390 unchanged.

## Family A (anonymous / standard) — 2026-12-11
`FeedTrackProgressPreviewShell` sets `data-pgs-ipad-lab` (lab + live) and imports both iPad files — same blocks as Premium, lock overlays sit on top. 1440 / 390 identical to prod; overlap pairs identical to the QC-passed Premium lab.
