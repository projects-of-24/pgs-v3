# #cvReadyPrograms — iPad pass (601–1366) — 2026-12-05

No owner iPad Figma for this page → formula: **hero = phone ×1.5 on the 85% rail (top 47.88)**; **body = desk layout scaled to fit**; fonts kept.
Lab: `/preview/cvreadyprogram` (data-cutover="preview"). Live `/cvreadyprogram` passes `live` → `data-cutover="LIVE"` → new rules stay lab-only.
CSS: `src/features/cvready-program/cvready-program-ipad.css` (imported after the bake) + generated `src/features/purple-events/face-card/face-ipad-desk.css`.
Recipe + audit checklist: `docs/IPAD-AUDIT-CHECKLIST.md`.

## Root gap found

The shared face cards (`program_compact` Pair 10 · `internship` Pair 4 · `calendar_session_photo` Pair 11) ship **desk (≥1367) + mob (≤600) only** — their CSS says "601–1366 iPad deferred". On iPad they rendered **nothing** (0-width cells): Discover, #purpleSelected and #By target were empty on iPad — **live too**.
Fix (lab-only): `scripts/gen-face-ipad-desk.mjs` copies each face file's `@media (min-width: 1367px)` rules into `face-ipad-desk.css`, wrapped in `601–1366` and scoped to a shell with `data-pgs-ipad-faces="desk"` + `data-cutover="preview"`. Re-run the script after any face-card CSS change. Any later page (Uni Tie-up, Feed…) opts in with the same attribute.

## Block status

| # | Block | Desk | iPad 801–1366 | 601–800 |
|---|---|---|---|---|
| 1 | Hero (video card + Filter/Sort) | full-bleed photo + filter overlay | phone ×1.5: card 405×564 · title Bebas 45 · filter card 496.5 (rails 216) · overlap −72 · top 47.88 | same |
| 2 | Title + intro copy | title 4 lines · copy 815 | title 42 (kept) · copy min(652, 85%) | same |
| 3 | "Select a pre selected group" + presets | panel 737 | hint Bebas 30 · panel min(736.8, 85%) | same |
| 4 | Partners | logo row | unchanged | wraps (pre-existing) |
| 5 | Discover | 4×2 faces 243×474 | page of 6 as **3×2**, face zoom 0.9 | **2×3**, zoom 1 |
| 6 | #purpleSelected | yellow panel 946, 3 faces | panel min(946, max(85%, 100% − 42)) · 3 faces 224 | 2 + 1 centred |
| 7 | Bento | 2×2 | unchanged (already desk ×0.72) | same |
| 8 | #By target | rail shows 4 faces 309 | rail window = 2 faces (626), arrows step 2 | 2 faces at zoom 0.8 (502) |
| 9 | How to | 860 column | min(774, 85%) | image drops under (pre-existing wrap) |
| 10 | Outro | — | unchanged | same |
| 11 | Support hub | one row | one row 683.7 (as Premium Home) | blurb under |

## Scrutiny notes / owner decisions

1. No iPad Figma — every size is formula (phone ×1.5 / desk ×0.8 / face desk size). Owner may want a Figma frame later.
2. Discover faces at **zoom 0.9** (801–1366): three 243-wide plates only fit the 85% rail at 801 when zoomed; whole face shrinks incl. type (precedent: phone uses zoom 0.82 on the same grid). Face pills/meta are already sub-16 on desk (face lock).
3. #By target 601–800 faces at **zoom 0.8** (two 309 plates > 511 rail). Alternative: one face per row (keeps type, but the arrows step 2).
4. #purpleSelected panel uses page margins (21 px each side at 834) instead of the 85% rail — the 3-up row needs 752. Same exception as Non-medical Aim.
5. Discover / By target are paged rails (arrows) on desk too — kept (not a new slider).
6. Discover "CLOSED" sticker covers the card title — same on desk (face lock), not iPad-specific.
7. Hero filter keeps phone stacked label-over-chips columns (×1.5), not the desk one-line overlay.
8. Title block keeps the Oct iPad type (title 42 / copy 18) — only width changed.
9. Bento bottom-left grey tile is empty on desk too (no image in content).
10. Seams 54 / 72 measured at 834 (video→title 72 · title→hint 54 · then 72).

## Regression

1500 and 390: block boxes identical before / after (13 / 12 blocks, same y + h, same page height).

## Audit — 2026-12-05 (Sonnet, `docs/IPAD-AUDIT-CHECKLIST.md`)

A1 1500 / 390 identical ✓ · A3 live has `data-cutover="LIVE"`, no `data-pgs-ipad-faces` ✓ · no overflow 1366→601 ✓ · faces stay inside their sections ✓ · by-target rail shows 2 whole cards at scroll 0 ✓ · seams 54/72 ✓ · arrows ≥24 with focus outline ✓ · new type within floors ✓.

- FIXED C5 #By target intro copy squeezed to ~135 px (6–7 lines) → `min(360px, 85vw)`.
- NOTE Discover "Closes On June 22" box touches the card bottom when three chips wrap — same on desk (fixed 474 plate); at zoom 0.9 it is the same plate.
- NOTE Outro eyebrow 11.2 / CTA 14 px are inherited desk locks (D3) — untouched.
