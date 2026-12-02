---
name: pgs-zoom-bake
description: >-
  Playbook for removing the legacy html{zoom:0.9} from one owned page (ZOOM-n gates):
  scoped x0.9 bake, owner type/width exceptions, hug-like-Figma layout fixes, and the
  mandatory before/after QC pass with scripts/zoom-qc.mjs. Use on every ZOOM gate and
  any change on a zoom-free page. Companions: docs/ZOOM-REMOVAL-PLAN.md ·
  pgs-propose-before-code · pgs-no-touch-unapproved-ui · PGS Gate Tracker artifact.
---

# Zoom bake — page by page (learned on 404 · About · Explore · Finance, 2026-11/12)

Authority: `docs/ZOOM-REMOVAL-PLAN.md` (D1: type stays real, layout baked x0.9, approach A).
Gate status + owner QC live in the **PGS Gate Tracker** artifact
(https://claude.ai/artifact/GQKh6vMyoSAjqCoaYDN7Vw). The repo wins if they disagree.

## 1. The loop (one gate at a time)

```text
propose gate → GO AHEAD → QC "before" → change → QC "after" → fix (≤2 rounds)
→ upload pictures + numbers to tracker, status "Ready for your QC" → owner Passed → lock + learning
```

- QC is mechanical: a Sonnet QC agent may run it and report back. Judgment (what to change) stays
  with the planner. Owner QC on the tracker is the final gate; tests green ≠ product verified.

## 2. Before/after QC — always, whole page, all bands (owner rule)

```bash
node scripts/zoom-qc.mjs --job ZOOM-7-finance \
  --before http://localhost:7100/finance --after http://localhost:7100/preview/finance \
  --blocks "hero=.finance-hero,funding=.finance-funding,talk=.finance-talk,faq=.finance-faq" \
  --widths 1728,1500,1367,1366,1100,1024,750,700,601,600,390
```

- Output: `.zoom-qc/<job>/` (gitignored). **Never** `test-results/` — Playwright wipes it.
- Report per width: page height, each block's top/height/width (bleed = an untouched block moved
  or resized), NEW text overlaps (keyed by text pair; fixed/sticky bars, `-sr` labels and text clipped
  away by its container, e.g. closed accordions, skipped), re-wraps (line count OR the first word of
  any line changed — "breaks moved").
- After the script, a Sonnet QC agent reviews the before/after PNG pairs and reports differences; it
  caught "same count, different breaks" that the first script missed.
- "Before" for a shipped gate = an older commit: `git worktree add --detach <scratch>/before <sha>`,
  symlink `node_modules` + `.env.local`, `next dev -p 7200 --webpack`.
- An overlap the scan reports is a lead, not a verdict: check the picture (box overlap of 3px
  between chip rows is not visible; a title line on a button is).

## 3. Bake rules

| Situation | Do |
|---|---|
| Normal block | `node scripts/zoom-bake-block.mjs --route <lab> --block <shell> --out <feature>-zoom-baked.css` (never hand-edit the output) |
| Owner wants a text size kept exactly | `--bake-type "<the text element itself>"` — matching is per element; a container selector bakes nothing |
| One element shared by all bands | bake-type would change every band → owner picks one fixed value (Explore country title 74) |
| Support hub | always `--keep-width ".support-hub, .support-hub__blurb"` (Figma desk 880 · iPad 523.6 · phone 374) |
| **Default (owner rule: match the original)** | `--keep-width "<block>, <block> *"` on the whole block: the horizontal axis stays original (widths, grid columns, column gaps, left/right padding/margin/offsets), vertical spacing baked, type real → same line breaks as the zoom 0.9 page wherever boxes are narrower than the screen |
| Full-screen-width blocks (601–720, phone) | cannot match: zoom 0.9 gave ~11% more CSS room than the screen has; 16px text needs more lines there. Report it, owner decides |
| Hand rules that are zoom-free only (`html[data-pgs-zoom-free] …`) | the bake does not copy them and its copies are stronger (0,4,1): scope under the baked shell + doubled class (0,5,1) |
| Stat numerals | `white-space: nowrap` (₹50L+ split on Finance) |

## 4. Hug like Figma (absolute stages that overlap at real type)

Replace the fixed stage with a grid whose tracks are formulas, so content grows instead of colliding:

```css
grid-template-columns: <gutter> minmax(<Figma w>, max-content) <gap> minmax(<Figma w>, max-content) <gap> minmax(0, 1fr) …;
height: auto; overflow: visible;
```

- Cards go `position: relative; left/top: auto; width/height: auto` + `min-height: <Figma h>`.
- A list that must not widen its column: `width: 0; min-width: calc(100% + Npx)`.
- Desk-only unless the owner names other bands. Recipe: BENTO-HUG in
  `src/features/explore-countries/explore-countries-bento.css`.

## 5. Going live

- Add the live route to `ZOOM_FREE_ROUTES` (`src/lib/document-profile.ts`) + update
  `document-profile.test.ts`. Crossing zoomed ↔ zoom-free pages is a full document load.
- `pnpm typecheck` (+ `pnpm build`) before any push. Feature branch + PR; merge only when asked.
- Chrome click QC on live: `#toggleBtn` opens `#sidebar.active`; hamburger opens `#drawer` (≤1366).
