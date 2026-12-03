# Zoom removal — `html { zoom: 0.9 }` off our owned CSS

Opened **2026-11-11**. Living doc: update after every ZOOM gate.
Companions: [`PGS-PUBLIC-DESIGN-SYSTEM.md`](./PGS-PUBLIC-DESIGN-SYSTEM.md) · [`HEADER-CHROME-PHASE.md`](./HEADER-CHROME-PHASE.md) (decision 27 → reopened by row 59) · scout source: Fable read-only report 2026-11-11 (summarised below).

## Why

The legacy developer set `html { zoom: 0.9 }` (Hostinger `style.css:33267`, copied 1:1 into `src/features/owned-css/split/pgs-owned-00-zoom.css`). Every px renders at 90%, so DevTools numbers never equal on-screen numbers and owner tuning is inaccurate. Goal of the project: fully off Hostinger onto our Next.js / React / Supabase stack — the zoom should not survive into it.

## Facts (verified in source + Fable engine test, Chromium / Firefox / WebKit)

| Fact | Consequence |
|---|---|
| Zoom lives in exactly 2 places: Hostinger `public/assets/css/style.css:33265-33268` and owned `pgs-owned-00-zoom.css:11-14` (imported by `pgs-owned-split.css:39`) | Removing the owned copy affects only `OWNED_SPLIT_ROUTES` (+ unknown-URL 404) |
| `src/app/layout.tsx` links **either** owned split **or** Hostinger CSS per route, chosen on first full load | Soft (client) navigation keeps the first page's sheets → mixed modes (see ZOOM-1) |
| Media queries / `matchMedia` / `innerWidth` are **not** shifted by root zoom | Breakpoints 600 / 800 / 1366 stay as they are |
| Layout canvas today = viewport ÷ 0.9 (1440 screen → 1600 CSS canvas) | Without a bake each band loses ~10% of its room |
| `px`, `rem`, `vw`, `vh`, `dvh`, every `clamp()` term paint at 90% | All of them need ×0.9 to keep layout identical. `em`, `%`, `fr`, `cq*`, unitless do **not** |
| 16px type paints 14.4 real · Bebas 30 → 27 · GAP 60/80 → 54/72 | This is the look that was QC-locked |
| Shared CSS (`globals.css`, `src/features/shell/`, `src/features/shared/`, `premium-panel`) is loaded by zoomed **and** owned routes | Can't simply bake them while both modes exist (ZOOM-3) |
| Counter-zooms `globals.css:1219,1261` (Premium dashboard) and `purple-events-face-lab.css:18` | On Hostinger routes today — untouched until those pages move |

## Owner decisions (2026-11-11)

| # | Decision | Value |
|---|---|---|
| D1 | Type when zoom goes | **Option 2** — bake layout ×0.9; type stays **real** `16px` floor / Bebas `≥30px` (text ~11% larger vs today; re-wrap QC per block) |
| D2 | Reopen decision 27 ("zoom stays, no ×0.9 bake") | **Reopened** — see `HEADER-CHROME-PHASE.md` row 59 |
| D3 | Fractional values after bake (14.4, 141.3 …) | **Keep exact** — no rounding |
| D4 | Measuring convention | **CSS px everywhere** (after removal CSS px = on-screen px) |
| D5 | Ops / Workspace / Studio | **Stay on zoom 0.9 for now** (Hostinger CSS, untouched) — owner OK |
| D6 (2026-12-02, ZOOM-7) | Full-screen-width blocks at 601–720 + phone can't keep the original line breaks (zoom gave ~11% more CSS viewport) | **Accept the extra lines, keep 16px.** Never bake type below the floor to chase original breaks on those bands. Applies to every page |

## OPEN (owner to answer before the gate that needs it)

| # | Question | Needed by |
|---|---|---|
| O1 | **ANSWERED 2026-11-11: 54/72.** Gaps are baked with the layout — zoom-free routes write hero→first **54px**, section→section **72px** (Scholarship hero→intro 36). Same look as today; no extra air | — |
| O3 | **ANSWERED 2026-11-11: keep 1px.** Borders/outlines ≤1px are never baked (generator default) | — |
| O4 | Owner-named exceptions under D1 (country desk Bebas 26, desk stat labels 15, hero titles 24/34/32 …): real px as named, or baked? | ZOOM-4 (countries) |

## Gates (one per GO AHEAD)

| Gate | Scope | Status |
|---|---|---|
| **ZOOM-0** | Decisions doc (this file) + DS note + measuring harness `scripts/zoom-measure.mjs` + baseline capture. No CSS | **DONE — owner QC** |
| **ZOOM-1** | Boundary fix: crossing between Hostinger-CSS and owned routes = full document load (fixes mixed zoom + today's "jacket problem") | **DONE — owner QC** |
| **ZOOM-2** | Per-route switch `ZOOM_FREE_ROUTES` so one route can go zoom-free alone | **DONE — owner QC** (ships empty) |
| **ZOOM-3** | Pilot `/preview/header`: html zoom 1, shared chrome keeps `zoom:0.9` on its own wrapper → prove identical with harness; fallback = baked copy of shared sheets | **DONE — owner QC** (wrapper approach proven; fallback not needed) |
| **ZOOM-4** | Pilot `/preview/error-404`: approach A — scoped bake of the 404 body (`scripts/zoom-bake-block.mjs` → `src/features/error-404/error-404-zoom-baked.css`), type real (D1), option a text columns, numeral kept 432 | **DONE — owner QC passed 2026-11-11** |
| **ZOOM-5** | Lab `/preview/about`: body baked ×0.9 (approach A), type real (D1), Q1 a = sub-floor type kept as written; generator fix for `var()` shorthands | **DONE — owner QC passed 2026-12-02** (option 1: re-wraps accepted) |
| ZOOM-6… | Explore / Finance / Scholarship → `purpleusmle-2` (+ PLAB, AMC) → USA country → other 9 → live family by family (owner order A, 2026-12-02: done pages on their labs first, then remaining pages, then H-R / iPad checklist) | proposed |

## Harness — `scripts/zoom-measure.mjs`

Measures **on-screen px**, so zoomed "before" and un-zoomed "after" compare directly.

```bash
pnpm dev -- -p 7100
node scripts/zoom-measure.mjs capture --label before --routes /preview/error-404,/preview/header
# … apply gate …
node scripts/zoom-measure.mjs capture --label after  --routes /preview/error-404,/preview/header
node scripts/zoom-measure.mjs compare --before before --after after
```

- Widths: 1500 · 1440 · 1367 · 1366 · 1100 · 1024 · 750 · 700 · 601 · 600 · 390 (band edges included).
- Per case: full-page screenshot, every visible element's box (x/y/w/h), real font size (`computed × currentCSSZoom`), doc height, horizontal overflow, root zoom.
- Compare: pixel diff image + %, elements moved > 0.5px, font changes > 0.05px, overflow. Output `test-results/zoom-qc/` (gitignored) — `REPORT.md` + `report.json` + diff PNGs.
- Pass rule (layout gates): elements moved ≈ 0 except text blocks re-wrapping from D1 type; no new horizontal overflow; owner checks DevTools px = screen px.
- Under D1 the **expected** diff is type growth (14.4 → 16) and the re-wraps it causes — those are reviewed by the owner, not auto-failed.

## Phase log

| Date | Gate | Note |
|---|---|---|
| 2026-11-11 | Scout | Fable read-only scout + addendum (zoom locations, engine test, counts ≈28k values, shared-CSS + soft-nav problems) |
| 2026-11-11 | ZOOM-0 | Decisions D1–D5 recorded; O1–O4 open; harness built; baseline captured (see below) |
| 2026-11-11 | ZOOM-4 | 404 body baked (approach A). O1 = 54/72, O3 = 1px answered. Owner: **option a** + **numeral 432** (see below) |
| 2026-12-02 | ZOOM-5 | About lab baked. Generator bug fixed (var() shorthands). Owner accepted D1 re-wraps on About (see below) |

### ZOOM-0 baseline (2026-11-11, local `next dev -p 7100`)

- Label `baseline-zoom09` — `/preview/error-404` + `/preview/header` × 11 widths, root zoom 0.9 confirmed on all 22 cases.
- **Noise check** (same build captured twice): 0 elements moved, 0 font changes, pixel diff ≤ 0.003% → harness is deterministic; any real change will stand out.
- Real on-screen type today (most common): **14.4px** (16 CSS) · 18 · 16.2 · plus chrome text at 12.6 / 10.8 / 9.9 real. Under D1 the 14.4 body text goes to a real 16; chrome text below the floor is a separate owner call (chrome is LOCKED).
- Local note: `pnpm dev -- -p 7100` fails on pnpm 11 (passes `--` to Next). Use `pnpm exec next dev -p 7100` (skips the `predev` asset check; run `node scripts/verify-legacy-assets.mjs` first if needed).

### ZOOM-1 boundary fix (2026-11-11) — O2 answered: in scope

- **Bug proven before the fix (live today):** full load `/purplepremiumhome` → client click to `/about` kept Hostinger `style.css` + `main.js` on About; reverse kept owned split with no `main.js` on the legacy page.
- **Fix:** `src/lib/document-profile.ts` (route list moved from `layout.tsx` unchanged — 37 routes, same order, diff-checked) + `documentProfile()` key `owned|hostinger` × `scripts|noscripts` → `<html data-pgs-doc>`; `src/components/document-profile-guard.tsx` (capture-phase link guard → full load when key differs; route-change safety net reloads once, loop-proof); `global-not-found.tsx` carries `owned|noscripts`.
- **Skips:** `/logout` (own sign-out handler), `/api/`, `/_next/`, `/assets/`, file links, new-tab / modifier clicks, other origins.
- **Proof:** browser run — hostinger→owned click = full load, correct sheets ✔ · owned→owned stays client-side ✔ · owned→hostinger = full load, `main.js` back ✔ · Back button → correct sheets ✔. Vitest 506 pass · typecheck + lint clean.
- **Known limit:** a cross-profile navigation done in code (`router.push`) renders once on the wrong sheets, then the safety net reloads (brief flash). Link clicks never flash.

### ZOOM-2 per-route switch (2026-11-11)

- `ZOOM_FREE_ROUTES` (empty) in `src/lib/document-profile.ts`; only counts for routes also in `OWNED_SPLIT_ROUTES` (Hostinger `style.css` keeps its zoom).
- Listed route → `<html data-pgs-zoom-free>` + profile key `owned-nozoom|…` (ZOOM-1 guard forces a full load between zoomed and zoom-free owned pages).
- CSS: new PGS-owned `src/features/owned-css/split/pgs-owned-50-zoom-free.css` → `html[data-pgs-zoom-free] { zoom: 1 }`, imported after the 1:1 zoom file. `pgs-owned-00-zoom.css` untouched — split verifier P1 still **PASS**.
- **Proof:** harness `baseline-zoom09` → `after-zoom2` on `/preview/error-404` + `/preview/header` × 11 widths: 0 elements moved, 0 font changes, pixels ≤ 0.003% (= noise). Browser: attribute on → `currentCSSZoom` 1, off → 0.9. Vitest 510 pass · typecheck + lint clean.
- **Adding a route** = ZOOM-3/4 work: put its path in `ZOOM_FREE_ROUTES` only together with its ×0.9 bake, then harness compare.

### ZOOM-3 pilot — block wrappers (2026-11-11)

**Experiments first** (injected via new harness flags `--attr` / `--css`, no product code), vs zoomed baselines, 11 widths each:

| Exp | What | `/preview/header` | `/about` (locked page) |
|---|---|---|---|
| E0 | zoom simply off | 100–228 elements moved, page ~10% taller, 25–38% pixels | — |
| E1 | html 1 + `body{zoom:.9}` | 0 moved · 0 font | 0 moved · 0 font |
| E2 | html 1 + `main > *, body > div {zoom:.9}` (per block) | 0 moved · 0 font | 0 moved · 0 font |
| E2 interactions | hamburger drawer · overlay · `#toggleBtn` sidebar · sticky header after scroll, at 1500/1100/700/390 | identical | identical |

Only remaining pixel deltas = the Next.js dev-tools badge (dev-only). Harness fix: pixel diff now counts the **visible area only** (root zoom makes full-page screenshots include off-screen canvas, e.g. 1650px wide at 1500).

**Shipped (lab only):** `/preview/header` in `ZOOM_FREE_ROUTES`; `pgs-owned-50-zoom-free.css` wraps `main > *` and `body > div` at 0.9 unless marked `data-pgs-zoom-baked`. Real-code harness vs ZOOM-0 baseline: root zoom **1**, 0 moved, 0 font, pixels ≤ 0.036% (badge); drawer / sidebar / sticky numbers identical to the zoomed run. Live routes untouched.

**What this unlocks (ZOOM-4):** bake one block ×0.9 (layout) with real type (D1), mark it `data-pgs-zoom-baked` → only that block leaves the wrapper and shows DevTools px = screen px. Shared chrome never needs a duplicate sheet: it stays wrapped until its own bake gate.

### ZOOM-4 — 404 pilot, approach A (2026-11-11)

**Generator** `scripts/zoom-bake-block.mjs --route <r> --block <sel> --out <file> [--keep-width sel] [--bake-type sel]`
copies every rule that hits the block (all bands, hover/focus) scoped to `html[data-pgs-zoom-free] … [data-pgs-zoom-baked]`, lengths ×0.9,
type real, ≤1px borders kept, breakpoint vars kept, ancestor `:root` tokens re-declared on the block. Live routes ignore the file.

**Owner rules set here (apply to every later page):**
- **Option a — text columns keep their pre-bake width** (`--keep-width`). Type grew ×1/0.9, so the column grows ×1/0.9 too → lines wrap exactly as today.
  Without it (first run) desk "That didn't load!" wrapped to 2 lines and phone "[Back to #PGS home]" split.
- **Decorative display numerals keep today's on-screen size** (`--bake-type`): 404 = 432 desk / 172.8 phone (Bebas, still ≥30).
- **Shared `support-hub` always bakes with `--keep-width ".support-hub, .support-hub__blurb"`** (owner 2026-12-02, Explore ZOOM-6). Baked 792 + real type pushed the email link into the blurb. Keep-width = its Figma widths (desk 880 · iPad 523.6 · phone 374), capped, not stretched. Carry to every page that mounts it (USMLE/PLAB/AMC, Premium Home, CV Ready, countries…).
- **ZOOM-6 LIVE (2026-12-02):** `/explorecountries` added to `ZOOM_FREE_ROUTES` — first live zoom-free route (owner: "make this page live so we can do test pages"). Harness: live = lab at 11 widths (section y/h + doc height identical, no H-overflow). Chrome QC: `#toggleBtn` opens at 1500/1100/390, hamburger drawer opens at 1100/390; click Explore → `/about` = full load, zoom 0.9 again.
- **Explore desk fixes in this gate (source CSS, all bands checked):** switcher desk chips 70.4/55.8 (written ÷0.9 + `--bake-type`); country title 74; desk country never word-breaks; **BENTO-HUG** desk grid with formula columns `minmax(Figma, max-content)` · copy `1fr` · ticks don't widen their column · shortlist chip inset 6.4.
- **Owner rule 2026-12-02 (ZOOM-6a): the zoom-free page must match the original (zoom 0.9) layout as closely as possible — same line breaks.** Zoom 0.9 shrank text too; the bake keeps text real, so every text box must keep its original width. Method (option A, owner pick): `--keep-width "<block>, <block> *"` on the whole block (widths, grid columns and column gaps stay original; vertical spacing still baked ×0.9; type real). Explore result: 0 re-wraps at 8 widths, 0 new overlaps; pages taller only by the real-size text (desk +211 · iPad +219 · phone +288). `--keep-width` now also covers `grid-template-columns`, `grid-auto-columns`, `column-gap`.
- **Hug grids keep Figma widths with % formulas:** an item that overhangs its column gets `width: 0; min-width: calc(100% + <overhang>px)` (Explore bento ticks +127.4 → 357.8, copy +36.6 → 253.6). A % min-width does not size the grid column, so neighbours are not squeezed. Where the original let text collide (bento ticks into copy), the hug gives the item its own row — owner asked for that overlap fixed.
- **Explore ZOOM-6 bake flags (superseded by ZOOM-6a whole-block keep-width):** `--bake-type ".explore-countries-switcher__chips--desk .explore-countries-switcher__chip"` (desk chips 70.4 / 55.8 on screen in both modes) + the support-hub keep-width above.

**Proof runs** (harness vs `baseline-zoom09`, 11 widths):
| Run | Result |
|---|---|
| type baked too (`--include-type`) | 0 moved · 0 font changes · identical — maths proven |
| type real, no switches | desk/phone 9 moved, re-wraps (rejected) |
| **final: type real + `--keep-width .error-404-body__copy` + `--bake-type .error-404-body__bg-404`** | only the copy block's own text boxes grow (×1/0.9); same line count every width; doc height identical at desk + phone; 601–800 +13.5px (in-flow copy, taller type); numeral, dino, chrome 0 moved |

Live `/error_404` + unknown URLs unchanged (html zoom 0.9). Typecheck clean · Vitest 510 pass / 2 skipped.


### ZOOM-5 — About lab (2026-12-02)

**Generator fix (affects every later page):** a shorthand written with `var()` (e.g. `padding: var(--pgs-premium-mob-hero-pad-top) 0 28px`, `background: var(…)`, `border: … var(…)`, `border-radius: var(…)`) expands to longhands that read back **empty** in CSSOM. The first About run emitted 129 `prop: ;` lines (phone hero lost 34px top padding). The generator now emits the original shorthand once in the same position (16 on About, 0 unresolved; header line reports both). 404 had 0 such lines — unaffected.

**Owner Q1 = a:** About's pre-DS sub-floor type (14 / 13 / 12.8 / 12 / 11.2 …) kept as written → real on screen (smallest 11.2, was 10.08). Lift to 16 = later floor sweep.

**Runs** (harness vs `about-before`, 11 widths; noise run 0 / 0 / 0.000%):
| Run | Result |
|---|---|
| proof (`--include-type`) | doc height identical desk + iPad; only `.about-founder__connect` +3px (inherits `body` type from outside the block = D1-expected); phone +3px from that line down — maths proven |
| real type, no switches | ~45 text elements re-wrap across 15 sections, all bands; doc +489 desk · +639 iPad · +684 phone |
| real type + `--keep-width` on 26 text classes | barely helps (re-wrap rows 49 → 44): About's text width comes from parent cards / grids / rails, so option a would mean widening containers ×1/0.9 (layout change) |

**Owner decision 2026-12-02: option 1** — accept the re-wraps on About (type real, page 6–9% taller), shipped with the keep-width list from the last run. Options not taken: widen containers (≈15 design sub-gates) · bake About type until its floor pass.
**Heads-up for ZOOM-6+:** text-heavy pages (Explore, Finance, Scholarship, countries) will likely re-wrap the same way — show the harness numbers per page and ask before baking.

**Checks:** FAQ tabs + accordion click OK at 1500 / 1100 / 700 / 390 · no horizontal overflow · root zoom 1 on lab · live `/about` unchanged (zoom 0.9, no `data-pgs-zoom-free`). Typecheck clean · Vitest 510 pass / 2 skipped (zoom-free list guard updated).

### ZOOM-LIVE-A — live switch for 7 pages (2026-12-02, owner QC passed)

- Live `/about` `/finance` `/scholarship` `/error_404` `/purpleusmle` `/purpleplab` `/purpleamc` added to `ZOOM_FREE_ROUTES` (`src/lib/document-profile.ts`). Same shells as their QC-passed labs.
- Unknown URLs (`global-not-found.tsx`) now use `owned-nozoom|noscripts` + `data-pgs-zoom-free`, same as `/error_404`.
- Harness live vs lab at 1728 · 1366 · 1100 · 800 · 750 · 601 · 390: page height +0 on all 7. About carousel "cut" flags = slide timing, not layout.
- Owner QC fix: 404 iPad (601–1366) now = desk composition scaled by `--e404-u` (`404-IPAD-DESK` in `error-404-body.css`); text floor 16px kept.

### ZOOM-10 — Countries ×10 zoom-free, lab + live together (2026-12-02, USA owner QC passed)

- Bake per fork: `scripts/zoom-bake-block.mjs --route /countries<slug> --block '.countries-destination-preview-shell[data-country="<slug>"]' --keep-width '.countries-destination-preview-shell, .countries-destination-preview-shell *' --bake-media '(max-width: 600px) | .countries-destination-choose, .countries-destination-choose *'` → `src/features/countries-destination-<slug>/countries-destination-zoom-baked.css` (499 rules each). Block carries `data-country` so every rule stays inside its own fork; `scripts/lib/css-fork-scope.mjs` audit accepts that bake prefix.
- Phone fix: "Why Students Choose" cards stacked to one column and the "+" left the card under keep-width → that block alone is baked ×0.9 at ≤600 (`--bake-media`). Matches the original layout; extra lines accepted (D6).
- USA (zoomed UK as before): desk + iPad 1728–750 **0 re-wraps**, page +188 (desk) / +237 (iPad) from real-size text only; 601 +304 / 390 +623 with D6 extra lines; 0 new cuts or overlaps. Hidden tabs not machine-checked (owner click QC).
- Other 9 vs QC-passed USA: page height **+0** at 1728 · 1366 · 1100 · 750 · 601 · 390; 0 new cuts/overlaps.
- Routes: `/preview/countries-2` + all 10 `/countries*` in `ZOOM_FREE_ROUTES`. `/preview/countries` (narrow lab) stays zoomed.
- Same branch: 404 iPad = 80% of desk (`--e404-u: min(0.8px, …)`), centred — owner QC passed.
- **ZOOM-10 QC fix (owner: Visa tab broken on desk):** the generator only scanned the tab open on load and skipped CSS-nested rules (`& .btn-custom`), so hidden-tab rules and nested rules were missing (Visa tiles 45px, green CTA lost its fill). `zoom-bake-block.mjs` now takes `--tab-states "<tabSel>@<cloneSel>;…"` (clicks every tab, scans a hidden copy of each panel) and resolves nested rules. Bakes 499 → 894 rules per country. New `scripts/zoom-tab-style-check.mjs` compares font-size / weight / colour / background per text element on every tab, zoom-free vs zoomed: **0 mismatches** on all 10 countries at 1728 · 1100 · 750 · 390 (old bake: 79 at 1728 alone).

### ZOOM-11 / HR-premiumhome-1+2 — Premium Home lab: React chrome + owned CSS + zoom-free (2026-12-02, owner GO)

- Lab `/preview/purplepremiumhome`: string chrome (DSIH) → `<PublicHeader/> · <PublicStrip/> · body · <PublicFooter/>`; route in `OWNED_SPLIT_ROUTES`. Body vs live (Hostinger CSS): **0 re-wraps, same height at all 7 widths**; page delta only in chrome (601–767 decision 28; phone header 13px shorter = locked React chrome).
- Zoom-free bake: `--keep-width` whole shell · `--bake-type .premium-expense__title` (title at its original on-screen 34.2px — Bebas ≥30 — so the absolute CTA never covers line 4) · `--bake-media '(min-width: 601px) and (max-width: 879px)'` on Why + Univ (their fixed rows only fit with zoom's ~11% extra room; shrinking keeps the original shape, lines move — D6-style, needs owner OK).
- Generator fix: inherited width tokens (e.g. `--pgs-premium-mob-opening-w` from `premium-panel-lock.css`) now follow keep-width — they were baked ×0.9 and broke "Structured" mid-word on phone.
- Result: desk + wide iPad (900–1728) 0 re-wraps in every block (+356…+476 from real-size text); phone hero 0 re-wraps; remaining flags checked by eye = by design (YES label over card, tight "Masters, STEM" lines).
- **Open → Phase 3 (iPad):** compact iPad 601–800 hero title/subtitle now run into the sidebar tab (subtitle was 14.4px on screen under zoom; floor 16 makes it wider). Live `/purplepremiumhome` untouched (Hostinger + zoom) until Phase 3 + owner QC.

### ZOOM-12 — Non-medical lab-2 zoom-free (2026-12-02, owner GO "go ahead non-medical")

- Lab `/preview/purplenonmedical-2` (already React chrome + owned split) added to `ZOOM_FREE_ROUTES`; live `/purplenonmedical` untouched.
- Bake: `--keep-width` whole shell · `--keep-all '.premium-questions__meet, …'` (photo is positioned against the meet card; scaled it covered "Schedule Now") · `--keep-all-media '(min-width: 1367px) | .premium-nonmedical-explain, …'` (desk Explain is an absolute stage; baked, card 3 text ran out of its grey card) · `--bake-type .premium-nonmedical-aim__seats-label` (fixed-height black "WE OPEN LIMITED SLOTS" box; text at its original on-screen size, 34.6 desk / 36.3 iPad — Bebas ≥30).
- QC tool: `zoom-qc.mjs --before-zoomed 1` compares the same URL zoomed vs zoom-free.
- Result: desk 1728 + iPad 900–1366 0 new defects (remaining flags = same as OG: Questions title tight, guide badge over card). Phone 390 / 601 extra lines (D6). 721–879 Why body: up to 1 extra line per paragraph from real-size 16px text. The Premium Home box shrink was tried and does not help here (text box already near full width); owner QC passed as is — resolves with the later global type-floor gate.

## ZOOM-13 — USMLE Rotation lab (2026-12-03)

Route `/preview/usmlerotation-body` → React chrome (HR-usmlerotation-1), owned split (HR-usmlerotation-2), zoom-free.
Bake: `node scripts/zoom-bake-block.mjs --route /preview/usmlerotation-body --block .usmle-preview-shell --out src/features/usmlerotation/usmle-rotation-zoom-baked.css --keep-width '.usmle-preview-shell, .usmle-preview-shell *'`

QC (`zoom-qc --before-zoomed`, same URL zoomed vs zoom-free):
- 1728: 0 re-wraps, 0 new cuts.
- 1366 / 1100: Premium intro +1 line each in 2 paragraphs (box is 94% of the screen, text is real 16px / 14px).
- 800 / 750: Steps, Premium, Pricing, Testimonials re-wrap (+1 line per paragraph); cards are height:auto, nothing breaks.
- 601 / 390: extra lines (D6 accepts).
- Testimonial card 1 at 750–800 and the Explore card date rail at 390 were already cut in the zoomed original (fixed-height cards); zoom-free cuts a few px more. Pre-existing, not fixed here.
Root cause of every re-wrap = same as ZOOM-12: fluid-width boxes + real-size type. Resolves with the global type-floor gate.
Live `/usmlerotation` unchanged (Hostinger chrome + zoom) until its live switch.

## ZOOM-14 — CV Ready lab (2026-12-03)

Route `/preview/cvreadyprogram` (React chrome + owned split already done at HR-1/2) → zoom-free.
Bake: `node scripts/zoom-bake-block.mjs --route /preview/cvreadyprogram --block .cvready-program-preview-shell --out src/features/cvready-program/cvready-program-zoom-baked.css --keep-width '.cvready-program-preview-shell, .cvready-program-preview-shell *' --keep-all '.program-compact-face, .program-compact-face *, .internship-face, .internship-face *, .calendar-session-photo-face, .calendar-session-photo-face *' --bake-media '(min-width: 601px) and (max-width: 1366px) | .cvready-program-howto, .cvready-program-howto *'`
- `--keep-all` face cards: fixed-height shared face cards cut "Learn More" / "Closes On" / dates at desk when their heights were baked; unbaked they keep the zoomed proportions (11% bigger, nothing cut).
- `--bake-media` How-to at 601–1366: at 750–800 the tips + photo row (720px) no longer fit and the photo dropped below; baked widths keep the row. Cost: text column 10% narrower → 1 extra line in 3 tips at 1100/1366.
QC: 1728 clean (0 re-wraps, 0 cuts). Open, not fixed here:
- Support Hub (shared module) at 750–800: contact column is nowrap; at real size the phone/email run into the blurb. Needs ~840px, screen gives 752. Tried baking it → worse at 1366. Owner decision.
- "Our Programs" badge flagged 1–2px over its box at ≤1366; not visible in screenshots.
- 601 / 390: extra lines (D6).

## ZOOM-15 — Uni Tie-up lab (2026-12-03)

Route `/preview/unitieup` → React chrome (HR-unitieup-1), owned split (HR-unitieup-2), zoom-free.
Bake: `node scripts/zoom-bake-block.mjs --route /preview/unitieup --block .uni-tieup-preview-shell --out src/features/uni-tieup/uni-tieup-zoom-baked.css --keep-width '.uni-tieup-preview-shell, .uni-tieup-preview-shell *' --bake-media '(min-width: 601px) and (max-width: 1366px) | .uni-tieup-hero, .uni-tieup-hero *, .uni-tieup-intro, .uni-tieup-intro *'`
- `--bake-media` Hero + Intro at 601–1366: without it, at 750–800 the hero impact card dropped below the text (row needs 624px, had 609) and the intro column (40rem) slid under the fixed #toggleBtn tab.
QC: 1728 clean. 601–1366: same line counts everywhere (hero body + intro breaks move, no extra lines). 0 new cuts. 390 clean.
Live `/unitieup` unchanged until its live switch.

## ZOOM-16 — Student feed labs (2026-12-03)

Routes `/preview/student-feed` · `/preview/student-feed-anonymous` · `/preview/student-feed-premium` → React chrome (HR-feed-1), owned split (HR-feed-2), zoom-free.
Two bakes, each scoped to its own body (both bodies share the class `.student-feed-preview-shell`, so the block is the module attribute):
- `--block '[data-pgs-module="student-feed-preview"]'` → `src/features/student-feed/student-feed-zoom-baked.css` (standard + anonymous)
- `--block '[data-pgs-module="student-feed-premium-preview"]'` → `src/features/student-feed/premium/student-feed-premium-zoom-baked.css`
Both: `--keep-width '<M>, <M> *:not(.student-feed-identity__desktop):not(.student-feed-identity__desktop *)' --clone-class '.student-feed-top-picks|is-open|is-collapsed'`
- New script option `--clone-class`: phone-only state classes (Top picks collapsed) never occur at the 1500px scan, so the bake's stronger copy of the list rule kept the list open on phone. A hidden copy with the class swapped gets its rules baked.
- Desk identity card (fixed 729×215 composition) keeps the zoomed width: at real width its corner ran under #univMeet.
- Premium lab without a session keeps the signed-in look (`labFakeAuth` + default Hello Aspirant avatar), as before. Its lab Logout goes to /preview/header?loggedOut=1 (lab fixture behaviour).
QC: 1728 0 re-wraps, 0 new cuts on all 3 labs. 750: +1 line in one Upcoming event; Comments breaks move. 601/390: extra lines (D6); Where You Stand has fewer lines at 601. Top picks "runs into box" at 601–1366 = rows scrolled out of view inside the list (invisible, same in zoomed).
Live `/student/dashboard` unchanged.

## ZOOM-17 — Track Progress labs (2026-12-03)

Routes `/preview/feed-track-progress` (Family A) · `/preview/feed-track-progress-premium` (Family B) → React chrome (HR-ftp-1), owned split (HR-ftp-2), zoom-free.
Both bodies share `.ftp-preview-shell`, so each bake uses its module attribute as the block. Flags (both):
`--keep-width '<M>, <M> *' --bake-type '.ftp-meter__plus, .ftp-meter__n' --bake-media '(min-width: 1367px) | .ftp-hero__alerts-wrap, .ftp-hero__alerts-wrap *; (max-width: 1366px) | .ftp-board, .ftp-board *' --clone-class '.ftp-tips__card||ftp-tips__card--in-next;.ftp-tips__card||ftp-tips__card--in-prev'`
Premium also: `--clone-from '/preview/feed-track-progress|[data-pgs-module="feed-track-progress-tips"];/preview/feed-track-progress|[data-pgs-module="feed-track-progress-resource-drop"]'`
- `--bake-type` meter "+3": the real-size Bebas counter squeezed the desk label column ("Mentor checking Visa Checklist for You" 1→2 lines).
- `--bake-media` desk Alerts box: at real width its corner ran under the #univMeet "Aug 26" chip.
- `--bake-media` Board ≤1366: fixed-width sideways-scroll Kanban; at real width the 3rd column left the screen at 750–800. Cost: 2 board cards +1 line on iPad/phone.
- New script options: `--clone-from` (Tips / Resource Drop render empty on this env — no rows — so their rules are scanned from Family A's fixtures) and `--bake-media` now takes several `media|sel` specs separated by `;` (regression: Uni Tie-up bake regenerates byte-identical).
QC: 1728 desk: 0 extra lines, 0 new cuts (Alerts line breaks move). 601–1366: Board +1 line in 2 cards, rest clean. 390: Loopboard intro / notes +1 line (D6); Board "cut" = 2nd column at the scroll edge, same as zoomed.
Live `/feed_track_progress` unchanged.

## ZOOM-18 — Upload Your Docs labs (2026-12-03)

Routes `/preview/upload-your-docs` (Family A) · `/preview/upload-your-docs-premium` (Family B) → React chrome (HR-uyd-1), owned split (HR-uyd-2), zoom-free.
Two bakes (shared `.uyd-preview-shell`, block = module attribute): `--keep-width '<M>, <M> *' --bake-type-media '(min-width: 601px) and (max-width: 800px) | .uyd-table-stub, .uyd-table-stub *'`.
Table fix (owner pick "shrink table text 601–800"): the docs table has no iPad band, so at 601–800 zoom-free it ran desk type at real size ("UPLOADED ON" split mid-word at 601, dates under the badges, names +1 line at 750–800). New generator flag `--bake-type-media "media|sel"` emits the ×0.9 type for the table only inside that band — same as the zoomed OG (Bebas heads 32.4, names/dates 21.6, badge/btn 16.2; nothing live under 16). Phone-only <16 rules land inside `max-width:600` and never fire. 801–1366 left as is (fits).
QC: 1728 · 1366 · 1100 · 800 · 750 · 601 · 390 — table height equal, 0 re-wraps, 0 overlaps on both labs. Family A 601 "runs into .uyd-table-stub__forlocked" = QC false positive (overlay `inset:0` edge moves ~5px because the zoomed OG table spilled sideways 543→603; zoom-free fits); screenshots identical line for line.
Live `/upload_your_doc` unchanged.

### UYD-TYPE-1 — docs table type (2026-12-03, owner GO AHEAD option A)
Owner: table text 24px looked big → Roboto names/dates **18px**; Bebas heads 36 → **30px** (DS Bebas floor; a straight ×0.75 = 27 would break it). Line heights are ratios (1.35 / 1) so they shrink with the text. Badges/buttons already 18 — unchanged. Phone (≤600, own 14px band) unchanged (390: same sizes, same table height).
601–800 table shrink dropped (18/30 fits by itself); kept for `.uyd-table-stub__btn` only — Premium "re-upload" spilled 4px at 601–649 at 18px. Bakes: `--keep-width '<M>, <M> *' --bake-type-media '(min-width: 601px) and (max-width: 800px) | .uyd-table-stub__btn'`.
Check 601 · 800 · 1100 · 1728, both labs: no sideways spill, no mid-word head breaks, no dates under badges.

## ZOOM-19 — Purple Events labs (2026-12-03)

Routes `/preview/purpleevents-lite` · `/preview/purpleevents-face` → React chrome (HR-events-1), owned split (HR-events-2), zoom-free. Test example for "lab still on Hostinger" moved to `/preview/programs-courses`.
- Lite bake: `node scripts/zoom-bake-block.mjs --route /preview/purpleevents-lite --block '[data-pgs-module="purple-events-lite-preview"]' --out src/features/purple-events/purple-events-zoom-baked.css --keep-width '<M>, <M> *' --keep-all '.pe-face, .pe-face *, .pe-invite, .pe-invite *'`.
  - `--keep-all` face cards + invite card (same as CV Ready): baked, the fixed date boxes collided ("31" over "Dec 25") and badges/speaker clipped; unbaked they keep zoomed proportions, 11% bigger, nothing collides.
  - QC 1728 → 390: 0 new overlaps; 0 re-wraps above 800. Remaining "cut" items = Upcoming row edge (bigger cards → a different card clipped at the scroller edge; screenshots checked). FAQ +1 line at 601–750 and Facilitators/FAQ at 390 (D6 range).
- Face lab: no bake. Its CSS undoes the legacy zoom (`zoom: calc(1/0.9)`) to paint true Figma px; zoom-free now resets it to `zoom: 1`, and the root carries `data-pgs-zoom-baked` so the ZOOM-3 wrapper (`main > *:not([data-pgs-zoom-baked])` zoom 0.9) skips it. QC 1728 · 1100 · 750 · 390: identical (same page height, card 383×593 both).
Live `/purpleevents` unchanged (cutover later).

## ZOOM-20 — Courses lab (2026-12-03)

Route `/preview/programs-courses` → React chrome (HR-courses-1), owned split (HR-courses-2), zoom-free. Test example for "lab still on Hostinger" moved to `/preview/purpleevents-session` (redirect-only path).
Bake: `node scripts/zoom-bake-block.mjs --route /preview/programs-courses --block '[data-pgs-module="programs-courses-preview"]' --out src/features/programs-courses/programs-courses-zoom-baked.css --keep-width '<M>, <M> *' --keep-all '.pc-hero__dates, .pc-hero__dates *, .pc-award__frame, .pc-award__frame *, .pc-desc__band--desk .pc-desc__chip, .pc-desc__band--desk .pc-desc__chip *'`.
- `--keep-all` (unscaled, zoomed proportions, 11% bigger): hero date boxes ("31" ran over "Dec 25" when baked) · award frame (rankings text ran into the photo) · desk description chips (text escaped the fixed chip; `--bake-type` was tried and dropped — chip width kept + type ×0.9 gave 5→4 lines).
- QC 1728 → 390: 0 new overlaps, 0 re-wraps 750–1728. Desk chips flagged "escapes its card" = bigger chip vs column box; screenshots line-for-line same. 601: learner-words row-edge clip (`__track` overflow auto) + learners/words +1 line; 390: +1 line in prog-desc / FAQ (D6 range).
- Note (pre-existing, zoomed too): at 601–1366 the lab renders only part of the body (desk-only blocks absent) — iPad body deferred.
Live `/programsfull/program/:id` unchanged (COURSE2g cutover later).

## LIVE-8 — 8 live pages on React chrome + zoom-free (2026-12-03, owner: "do above to main")

Live routes `/purplepremiumhome` · `/purplenonmedical` · `/usmlerotation` · `/cvreadyprogram` · `/unitieup` · `/student/dashboard` · `/feed_track_progress` · `/upload_your_doc` → added to `OWNED_SPLIT_ROUTES` + `ZOOM_FREE_ROUTES` (57 owned routes).
- Chrome: string chrome (getPublicHeaderHtml · strip · sidebar · hello-aspirant · applyAuthenticatedShell · applyPremiumBusinessRule) removed. New `src/features/shell/live-public-chrome-top.tsx` = `<PublicHeader/>` + `<PublicStrip/>` from the student state (null = anonymous); `<PublicFooter/>` at the end. Same locked chrome as the 18 already-live pages (no Premium CTA in the React sidebar — locked design).
- Bodies + data loaders untouched (doormen anonymous / standard / Premium, staff View-as-Student banner, `readOnly` docs). `/purplenonmedical` body → lab-2 `PremiumNonmedical2Shell` (QC #57); old `premium-nonmedical` shell no longer served live.
- Aliases (`/dashboard`, `/home/user_dashboard`, …) 308-redirect to these paths, so only canonical paths are listed.
- Known: Premium Home compact iPad (601–800) hero overlap = Phase 3 (owner Figma) — owner chose live now.
