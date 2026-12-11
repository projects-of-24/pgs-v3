# Upload Your Docs (Premium) — iPad pass (601–1366) — 2026-12-06

No iPad Figma (owner: "try with formula, it's pretty straightforward"). Formula: hero = phone × 1.5 · body = desk × 0.8 on `min(desk × 0.8, 85%)` · body start 47.88 zoom-free · fonts ours (Roboto ≥16 / Bebas ≥30) · seams 54 / 72 · height:auto · no sliders.
Lab: `/preview/upload-your-docs-premium`. The Premium shell is shared with live `/upload_your_doc` (doorman Family B), so the rules are gated by a lab-only prop: `ipadLab` → `data-pgs-ipad-lab` (only `src/app/preview/upload-your-docs-premium/page.tsx` passes it). Live keeps its current iPad look.
CSS: `src/features/upload-your-docs/upload-your-docs-premium-ipad.css` (imported after the bake in `upload-your-docs-premium-shell.tsx`). Recipe + audit: `docs/IPAD-AUDIT-CHECKLIST.md`.
Before this pass iPad got the desk layout stretched near edge to edge (table 786 @834, media full width, title at ≈240).

## Block status

| # | Block | Desk / phone source | iPad 601–1366 |
|---|---|---|---|
| 0 | Seams | — | hero → table 54 · table → Additional documents 72 · Additional → media 72 |
| 1 | Hero (title · Important Alerts · helper) | phone 217:2622 | phone stack × 1.5 · top 47.88 (title 160 @834) · title Bebas 54 centred · alerts = phone card `zoom: 1.5` (246 → 369, same as Track Progress alerts) · helper 459 (phone 306 × 1.5), left like the phone, type ours (lead 19 / body 16) |
| 2 | Resource drop table | desk 17041:15265 | desk table on `min(758.4, 85%)` (758 @1100–1366 · 709 @834 · 511 @601) · desk type (18 / Bebas heads 30) · cell inset 8 |
| 3 | Additional documents | desk 17041:15742 | same rail · field 498 × 0.8 = 398 · input + button 15 / 14 → 16 |
| 4 | Media still | desk 17041:15938 | `min(975.2, 85%)` (desk frame 1219 × 0.8) |

## Scrutiny notes / owner decisions

1. Alerts card text scales with the card (phone 14 → 21) — modular unit, like the Track Progress alerts note.
2. 601–~700: "UPLOADED ON" header wraps two lines and long document names wrap ("UG Consolidated / Marksheet") — table keeps desk type at 85%. Rows grow (`height:auto`); no overflow.
3. Media still is wider than the table (975 vs 758) — same relationship as desk (1219 vs 948).
4. Only the Premium shell (Family B) is in this pass. Family A (`/preview/upload-your-docs`, anonymous/standard, frost) is a separate shell — not changed.
5. Lab renders signed-out → fixture rows and fixture alerts (as before).

## Audit 2026-12-06 (Sonnet) — no layout blockers, fixed

- Additional "upload" button 89 × 23 (WCAG 2.5.8 < 24) → 32 tall; input min-height 24.
- Additional button focus = browser default 1px → 2px ring, offset 2.
- 601: four desk columns ran 1px past the 511 table edge (rounding) → cell inset 6 at 601–800 (no clipping; badges inside).
Notes, not changed: table "view / re-upload / upload" are `<span>`s (100 × 29, not focusable) — desk-wide, wiring stage (Phase 4D) · table taps 29 tall (≥24, < 44) · at 1100–1366 the table rail is 758 (×0.8) so ≈300 side margins — formula.

## Regression

All rules sit inside 601–1366 media queries under `[data-pgs-ipad-lab]` → desk 1500 / phone 390 unchanged (measured: same block x/y/w/h as before). No horizontal overflow at 1366 · 1100 · 834 · 800 · 750 · 601. `pnpm typecheck` clean.

## Family A (anonymous / standard) — 2026-12-11
`UploadYourDocsPreviewShell` sets `data-pgs-ipad-lab` (lab + live) and imports `upload-your-docs-premium-ipad.css` — same blocks as Premium + lock overlay. 0 overlaps 601–1366; 1440 / 390 identical to prod. (Family A "owner locked" note = desk/phone; iPad opened by owner 2026-12-11.)
