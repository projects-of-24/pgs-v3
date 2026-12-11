# #usmleRotation — iPad pass (601–1366) — 2026-12-05

Owner iPad Figma: file `hOGQsV81xqKuasRdpdLYdM` (ipad), frame **60:9227** (834 wide). Figma = layout; fonts ours (Roboto ≥16 / Bebas ≥30).
Lab: `/preview/usmlerotation-body`. Lab and live **both** pass `live` (lab uses it to hide the side-test banner), so the new rules are gated by a separate lab-only prop: `ipadLab` → `data-pgs-ipad-lab` (only `src/app/preview/usmlerotation-body/page.tsx` passes it). Live `/usmlerotation` keeps the Oct iPad rules.
CSS: `src/features/usmlerotation/usmle-rotation-ipad.css` (imported after the bake). Recipe + audit: `docs/IPAD-AUDIT-CHECKLIST.md`.

First pass (morning) used the no-Figma formula; reworked to the Figma the same day.

## Block status

| # | Block | Figma | iPad 801–1366 | 601–800 |
|---|---|---|---|---|
| 0 | Seams | — | hero → live ticker 54 · then 72 | same |
| 1 | Hero | 60:9242 · 60:9246 · 60:9257 · 60:9228 | column 456 · title block 226.5 (left-aligned) · white stats card, 1px black border · CTA 264 · guarantees under it (16) · stories 432 on a black frame (444) | same (85% rail) |
| 2 | Live ticker | 60:9301 | full-bleed band (unchanged) | same |
| 3 | Pitch 01–05 | 60:9309 | 5 in one row, min(770, 100% − 64) | wraps 2 + 2 + 1 |
| 4 | What is + visual | 60:9317 · 60:9320 | copy 537.6 left-aligned · visual 677.6 | 85% rail |
| 5 | Why pick us | 60:9355 | photo card + grid 561.3, 3 cols | 2 cols (Oct) |
| 6 | Explore | 60:9397 | 717.1 | 85% rail |
| 7 | Steps | 60:9478 | 3 cards on 696.7 | one card per row (max 420) |
| 8 | #PurplePremium | 60:9692 | **black band edge to edge**, content on min(1116.8, 85%) · fits one screen: display type clamped (title 44–54, eyebrow/slogan 30–32), graph ≤340/360 · ≥1024 desk 3-col grid, 801–1023 2-col · height 716 @1366 · 708 @1100 · 765 @1024 · 997 @834 | one column, phone order |
| 9 | Pricing | 60:9539 · 60:9575… | grey shell 704 · blocks 1–4 on 520.3 | 85% rail |
| 10 | Testimonials | 60:9776 | 3 cards on 85% rail · quote body hugs text | 2 + 1 |
| 11 | Docs | 60:9820 | whole module desk × 0.8: panel 403.8 · padding 40/57.6 · title 185.6 (Bebas 30.7) · CTA 188.8 · doctor 188×308 hangs 96 below · portrait 269.4 | same inner scale, portrait under the panel |
| 12 | Outro | 60:9891 | unchanged | same |
| 13 | Support hub | 60:9834 | 683.2 one row | same |
| 14 | #Pgs picks | 60:9857 | 85% (lab = CMS empty state) | same |

## Scrutiny notes / owner decisions

1. Hero title: Figma has "with #PGS" on the ROTATIONS line; at Bebas 36 it doesn't fit the 183 text column → wraps to its own line.
2. Hero story rows: Figma wraps the university under the arrow; ours keeps one line (it fits at 16).
3. What is: Figma title is Bebas uppercase; ours keeps the Roboto title (type = ours), only width + left alignment follow Figma.
4. Pitch row uses the Figma margins (770 on 834) — 85% would squeeze five 16px items. Same exception as the Non-medical Aim.
5. Premium: Figma band runs edge to edge → built that way (C1 exception, Figma shows it). Inside, the Figma pastes the desk stage ×0.72 with the slogan at x=5 and the graph cut off at the right edge — not copied; kept our 2-col grid (intro │ callout / slogan │ checks / online │ journey) on the rail.
6. Pricing: Figma shows a stray "THINGS YOU SHOULD KNOW ABOUT" label over block 1 — looks like a leftover layer, not built.
7. Testimonials: Figma cards run 49 → 819 (asymmetric, 15 px from the right edge) → kept the 85% rail.
8. Why-pick-us cards at 561 with 16px text are taller than the Figma (Figma text ~12).
9. Explore shows a "Section 1" pager in the Figma — that's the CMS list; lab shows the published courses.
10. Live ticker stays full-bleed (Figma too).

## Owner QC 2026-12-05

- Docs: module is modular → inner geometry scales with the panel (×0.8), not just the box. Desk-lock 14px copy kept (D3).
- Premium: clamp display sizes + cap graph so the band reads in one screen (was 1285 tall @1366 / 1094 @1100).

## Audit fixes (from the morning audit)

- BLOCKER premium intro column 66–156 px at 601–800 → grid becomes one column (phone order) ≤800.
- Steps cards 94–160 px at 601–800 → one per row.
- Testimonial quote 115–181 px at 601–800 → 2 + 1.
- Docs portrait past the rail at 750–834 → panel 403.8 + portrait 269.4 (801+), stacked ≤800.
- Hero guarantees 12 px and story text 15 / 12.8 px → 16 (story name 18).

## Regression

All rules sit inside 601–1366 media queries under `[data-pgs-ipad-lab]` → desk 1500 / phone 390 untouched. No horizontal overflow at 1366 · 1100 · 834 · 800 · 750 · 601. Live `/usmlerotation` at 834: no `data-pgs-ipad-lab`, premium white (unchanged).
