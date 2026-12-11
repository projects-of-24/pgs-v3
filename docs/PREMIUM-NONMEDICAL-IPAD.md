# #premiumNonMedical — iPad pass (601–1366) — 2026-12-05

Owner Figma: `ipad` file `hOGQsV81xqKuasRdpdLYdM`, frame **54:6513** (834 wide).
Lab: `/preview/purplenonmedical-2` (data-cutover="preview"). Live `/purplenonmedical` now renders `data-cutover="LIVE"` (`live` prop) so the new rules stay lab-only.
CSS: `src/features/premium-nonmedical-2/premium-nonmedical-2-ipad.css` (imported after the bake). Oct iPad recipe (`premium-nonmedical-2-shell.css`, Figma cas-v6 1390:9172) still applies underneath and is what live shows.
Recipe + audit checklist: `docs/IPAD-AUDIT-CHECKLIST.md`.

## Block status

| # | Block | Figma | iPad (801–1366) | 601–800 |
|---|---|---|---|---|
| 1 | Hero | 54:6514 / 54:6524 | phone ×1.5: headline 226.5 · card 435×675 · 85% rail · top 47.88 | same |
| 2 | Why | 54:6538 | column 457.6 · title 391.7 | same |
| 3 | Comes | 54:6547 / 54:6550 | video 201.6×275.8 beside arrow + chip (desk copy) | same (chip narrower) |
| 4 | Path | 54:6566… | copy 352 beside card 205.4×357.8 · cue right | card 180 |
| 5 | Intro + needs + student | 54:6690 | desk grid ×0.8: short 119 · calendar 242 · fast 184 / note · alerts · student stack 258×386 hangs col 3 · quote left | Oct stacked mosaic |
| 6 | Explain | 54:6606 | 2-col grid (absolute desk stage would collide at 16px) | single column |
| 7 | Guide | 54:6913 | card 690 · badge · desk copy with “ ” (Bebas 30) | same |
| 8 | Dashboard | 54:6857 | photo 664×287 · 5 points one row | 3 + 2 |
| 9 | Aim | 54:6871 | desk 2-row grid: copy │ seats / cta │ visual (green flush right-bottom) · Figma width 792 (21 margins) | Oct stacked panel |
| 10 | Highlights | 54:6895 | copy 160 left · photos 257.9×493.4 run off right | Oct stacked + scroller |
| 11 | Enroll | 54:6921 | panel 719.2 on rail | same |
| 12 | Questions | 54:6984 | copy 338.7 │ meet card 359.7 | Oct stacked |
| 13 | FAQ | 54:7009 | title left · rows 716.8 | same |
| 14 | Outro | — (not in Figma) | untouched (Oct) | untouched |
| 15 | Support hub | 54:7019 | one row 684 (as Premium Home) | blurb drops under |
| 16 | #Pgs picks | 54:7042 | desk rail ×0.8 (as Premium Home) | card = remaining width |

## Scrutiny notes / owner decisions

1. Hero title kept at owner-QC 26 (Oct) vs Figma ~45 — same open question as Premium Home.
2. Explain: end-to-end card spans both columns (Figma: right column 361) — at 16px the card's icon/JOIN need ≥230 + text.
3. Explain "FOR NON MEDICAL" sits under the title (Figma: same line) — Bebas 30 floor doesn't fit beside a 41px title.
4. Enroll: Figma shows a **price card** (₹65,0000 · 35% off · Enroll Now) under a white title card — our desk/iPad render the black "Learn More" card. Content change = owner decision; not built.
5. Outro ("Ready to get started?") is not in the iPad Figma — kept as is; owner decide keep/remove.
6. Highlights + picks: Figma shows sliders (cards off the right edge) vs owner "no sliders" rule — followed Figma.
7. Highlights copy column 160 at 16px → ~600 tall (Figma ~320 at its small size).
8. FAQ Figma has a scroll bar beside the list — not built (desk has none).
9. Dashboard photo differs from Figma frame (module shows the selected point's image).
10. Intro 601–800 and Aim/Questions/Highlights 601–800 keep the Oct stacked layouts (desk geometry doesn't fit ~500 rail).
11. Gaps: all seams 54 / 72 measured at 834 and 601.

## Audit — 2026-12-05 (Sonnet, `docs/IPAD-AUDIT-CHECKLIST.md`)

A1 desk 1500 / phone 390 identical lab vs live (17 blocks, 0 diffs) ✓ · no overflow 601–1366 ✓ · seams 54/72 ✓ · no chrome selectors ✓ · every rule `[data-cutover="preview"]` ✓ · no new Roboto <16 / Bebas <30 ✓.

- FIXED N1 intro had ~267px dead space under the student card → pad 222 (quote → explain 74).
- FIXED N2 student name/role touched "#UK" → name lifted, #UK Bebas 32.
- NOTE N3 hub blurb 123×348 beside channels (Figma has it beside; Premium Home same) — owner: keep beside or drop under the row.
- NOTE N4 Figma dotted arrow by "Your path" — the path arrow is hidden on desk too (`display:none` in module CSS) → not built.
- NOTE N5 lavender box left of the hero title = chrome toggle, not body.
- NOTE N6 inherited desk Bebas <30: intro family 19.2 · explain JOIN 16 · launchpad 19.2.
- NOTE N7 highlights phone photos stretch ~11% at 601–800 (pre-existing, live identical) → object-fit: cover at cutover.
