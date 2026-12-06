# iPad page audit checklist (601–1366)

Owner rules learned on Premium Home (2026-12-05). Run after the last block of every iPad page port, before owner QC.
Auditor = independent agent (Sonnet). Report findings only; the porting agent fixes; owner QCs.

Bands: `>1366` desk · `801–1366` wide iPad · `601–800` compact iPad · `≤600` phone.
Measure at **1500 · 1366 · 1100 · 834 · 800 · 750 · 601 · 390**.

## Porting recipe — learned on Premium Home + Non-medical (2026-12-05)

1. **One lab-only CSS file per page** (`<page>-ipad.css`), imported after the bake. Prefix = zoom-free html attr + shell + `[data-pgs-zoom-baked]` + one extra attribute + `[data-cutover="preview"]` (beats the bake on specificity). If live and lab share the shell, give the shell a `live` prop → `data-cutover="LIVE"`.
2. **Read the Figma frame once** (metadata + full-size screenshot sliced per section). Every number in the CSS comes from a Figma node; comment the node id per block.
3. **Hero** = phone ×1.5 on the 85% rail, padding-top 47.88. **Body** = desk layout at the Figma size (often desk ×0.8 / ×0.72 / ×0.64 — measure it, don't assume).
4. **Width** = `min(<figma px>, 85%)`; use the Figma's own margins only when 85% would squeeze a 2-column panel (Aim: `calc(100% − 42px)`).
5. **Fonts stay ours** (Roboto ≥16, Bebas ≥30, QC'd sizes kept). So desk **absolute stages** (% or px slots) can't just be scaled — rebuild them as a **grid with named areas** following the Figma arrangement; text flows, boxes grow.
6. **601–800**: if the desk arrangement needs > ~640 inner width, scope the new rules to `801–1366` and let the older stacked recipe (or a simple wrap) handle compact iPad.
7. **Check every block at 1366 · 1100 · 834 · 800 · 601 + 1500/390 unchanged**, screenshot, then fix: overlaps (text on cards/photos), mid-word breaks (`word-break: normal`), cards wider than the remaining space (`min(<px>, calc(100vw − …))`), DOM-order surprises (use `order` / grid areas, check which wrapper is the real flex parent).
8. **Never invent content**: when the Figma shows different copy/components than desk (price card, missing outro), keep ours and list it for the owner.
9. **Sliders in the Figma** (picks, highlights rails) → follow the Figma and flag against the "no sliders" rule.
10. Log every deviation as a numbered scrutiny note in the page doc; then audit (this checklist) → fix → owner QC.

## A. Don't break what is locked
- A1 Desktop (1500) and phone (390) render identical to before the iPad pass (layout boxes + screenshots).
- A2 Chrome (header, strip, toggle, sidebar, footer) untouched — no iPad rule targets chrome selectors.
- A3 iPad rules are scoped to the page shell (lab: `[data-cutover="preview"]`) and live only inside 601–1366 media queries.
- A4 Generated bake files (`*-zoom-baked.css`) not hand-edited.

## B. Formula
- B1 Hero = phone layout zoomed out (page's named factor, e.g. ×1.5); body = desk layout zoomed in/scaled to the page Figma.
- B2 Hero on an **85% rail**; body-start top = 47.88px zoom-free (medical 53.2 × 0.9) — title top aligns with medical iPad.
- B3 Every block traceable to its Figma node; sizes = Figma × stated factor. Deviations listed in the page's scrutiny notes.

## C. Rail and fit
- C1 Nothing edge to edge: each block on the 85% rail or hugging its Figma width (`min(<figma>px, 85%)`). Intentional desk bleeds (e.g. picks rail running off right) only when the Figma shows it.
- C2 Panels hug content like the Figma (grey/colour backgrounds not stretched full width).
- C3 No horizontal page overflow at any width (`scrollWidth > innerWidth` = false).
- C4 No overlapping text/boxes inside a block (title vs CTA, link vs blurb, art vs copy) at any width.
- C5 601–800: rows that can't fit stack or wrap cleanly; no clipped words, no squeezed columns < ~200px of body copy.

## D. Type (DS)
- D1 Roboto ≥ 16 (`--pgs-type-floor`) on all new iPad declarations; Bebas ≥ 30.
- D2 "Scale down, keep font": geometry shrinks, fonts stay → text flows in-card (no absolute-% text that collides).
- D3 Sub-floor sizes kept from desk locks are listed in scrutiny notes, not silently changed.

## E. Rhythm
- E1 Hero → first section 54 (zoom-free); section → section 72; no double padding at seams.
- E2 `height:auto` on segments; no fixed heights that clip text.

## F. Content behaviour
- F1 Carousels/sliders → all cards visible in one look, scaled; no scroll — unless the owner Figma shows a slider (then flag the conflict).
- F2 Images keep aspect (no stretch); object-fit used where cropped.

## G. Accessibility (WCAG 2.2 AA)
- G1 Focus outlines visible on links/buttons/arrows inside iPad blocks.
- G2 Tap targets ≥ 24×24 (prefer 44).
- G3 Text contrast unchanged from desk tokens.
- G4 `FIGMA ACCESSIBILITY ADAPTATION` note present for floor raises.

## Report format
`ID · width(s) · selector · measured vs expected · severity (blocker / fix / note) · suggested fix` — plus a list of items already recorded in the page's scrutiny notes (don't re-report as new).

## Parked for the UI polish pass (with motion) — owner 2026-12-05

Not part of the iPad port passes; one ultimate target, done in small steps.

- **POLISH-TYPE**: one uniform type + size scale across all three bands (desk · iPad · phone), from real-world recommendations (e.g. Material / Apple HIG / WCAG reading sizes), applied to every public page. Measured spread on 2026-12-05 at 834: section titles Bebas 30–42 / Roboto 19–41, body 15–20, block widths 360–777.
- **POLISH-WIDTH**: width tiers (text column vs panel) per band instead of per-Figma widths.
- **POLISH-GAP-IN**: spacing inside sections (title → content, item → item); seams are already 54/72.
