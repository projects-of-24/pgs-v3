# #uniTieup — iPad pass (601–1366) — 2026-12-06

No iPad Figma (owner: "unitieup is simple use formula"). Formula: body = desk layout on `min(desk × 0.8, 85%)` · body start 47.88 zoom-free · fonts ours (Roboto ≥16 / Bebas ≥30) · nothing edge to edge.
Lab: `/preview/unitieup` (`data-cutover="preview"`). Live `/unitieup` untouched.
CSS: `src/features/uni-tieup/uni-tieup-ipad.css`. Desk faces via generated `face-card/face-ipad-desk.css` (`data-pgs-ipad-faces="desk"` on the shell). Recipe + audit: `docs/IPAD-AUDIT-CHECKLIST.md`.

## Block status

| # | Block | iPad 801–1366 | 601–800 |
|---|---|---|---|
| 0 | Seams | intro → panel 54 · panel → initiatives 72 · pager → #Highlights 72 (shared highlights top margin zeroed inside Uni Tie-up only) | same |
| 1 | Intro | starts at the default body start (title ≈160 @834, level with the sidebar toggle) · lead `min(512.8, 100% − 260)` so it clears the fixed toggle | same |
| 2 | Partnership panel | `min(1013.6, 85%)` → 1014 @1366 · 709 @834 | 85% (680 @800 · 511 @601) |
| 3 | Co-developed initiatives | desk faces 304, 2 × 2 (page of 4), gap 24 | faces zoom 0.8 (243), gap 16 |
| 4 | #Highlights | unchanged shared module | same |

## Scrutiny notes / owner decisions

1. Course cards are **mock** until the LMS is connected — owner will rebuild and replace them. So the face cards keep their desk type (blurb / pills / CTA 14, "Last N Spots" 11) — below the 16 floor, logged, not changed.
2. #Highlights photo rail runs off the right edge — same as desk (scroller by design), not an overflow.
3. Page has no hero card (opens with a text intro) → no phone ×1.5 hero; intro uses body start 47.88.
4. ≤750 the partnership panel stacks the impact card under the text (276 → 463 tall) — intended, clean.

## Audit 2026-12-06 (Sonnet) — no blockers

Passed: A3 scope · C3 no overflow (all widths) · E1 seams 54/72/72 · D1 no new font-size · C4/E2 no overlaps or clipping · G2 arrows 48×43 · F1 page of 4 visible.
Notes for the owner (not changed):
- UT-1 pager arrow focus ring is 1px (same as desk) — visible, but thin on the dark circle; 2px + offset would be stronger. Desk-wide change → owner call.
- UT-2 mock face cards carry desk face height (≈100–130 empty above the tags on short titles) — goes away with the LMS rebuild.
- UT-3 footer "(For Universiti/es)" breaks mid-word at 601 — shared chrome (locked), not this page.
- UT-4 phone 390: intro lead is 130 wide / 381 tall from the baked phone CSS — not touched by this pass (pre-existing); confirm it's the locked phone look.

## Regression

All rules sit inside 601–1366 media queries under the preview prefix → desk 1500 / phone 390 untouched (verified: hero margin + intro padding unchanged, no overflow). No horizontal overflow at 1366 · 1100 · 834 · 800 · 750 · 601.
