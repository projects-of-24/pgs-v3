# #feed (Premium) — iPad pass (601–1366) — 2026-12-06

Owner iPad Figma: file `hOGQsV81xqKuasRdpdLYdM` (ipad), frame **66:6865** "#userdashboard when logged in + premium" (834 wide). Supersedes the older frame 2:1622 (single narrow column). Figma = layout; fonts ours (Roboto ≥16 / Bebas ≥30).
Lab: `/preview/student-feed-premium`. The Premium shell is shared with live `/student/dashboard` (`data-cutover="LIVE"`), so the rules are gated by a lab-only prop: `ipadLab` → `data-pgs-ipad-lab` (only `src/app/preview/student-feed-premium/page.tsx` passes it). Live keeps its current iPad look.
CSS: `src/features/student-feed/premium/student-feed-premium-ipad.css` (imported after the bake). Recipe + audit: `docs/IPAD-AUDIT-CHECKLIST.md`.
Old Oct iPad A/B labs (`/preview/student-feed-ipad-figma`, `-ipad-paper`, `ipad-lab/`) left untouched — 15px floor, separate shell; owner may delete later.

## Block status

| # | Block | Figma | iPad 801–1366 | 601–800 |
|---|---|---|---|---|
| 0 | Seams | — | identity → Top picks 54 · Notes → Where you stand 72 · tasks → comments 72 · comments → events 72 (bottom paddings zeroed) | same |
| 1 | Identity | 66:6866 | phone card ×1.5 (180×270 → 270×405, `zoom: 1.5`), desk card hidden · top 47.88 (card ≈160 @834) | same |
| 2 | Top picks | 66:6867 | **collapsed bar** `min(454.5, 85%)`, tap → opens to 442 (list scrolls), tap → closes. Same behaviour as phone; `collapseQuery` prop = ≤1366 in the lab only | same |
| 3 | Aspirant tags + Track / #purpleBoard + arrow notes | 66:6876 · 66:6916 | unchanged (already matches the Figma stack) | same |
| 4 | Quick dashboard | 66:7084 | 4 tiles on `min(617, 85%)` (owner QC: Figma 499.6 → uneven tiles at 16px), one row height, foot pinned to the bottom | same |
| 5 | Notes | 66:7395 | 248.8 wide | same |
| 6 | Where you stand | 66:7168 | title block 499.6 · grey panels `min(618.8, 85% − 62.9)` · black uni band `min(681.7, 85%)` (wider than grey, like the Figma) · unis 3 × 150.5 · card pairs side by side (Onboarding │ June, Documents │ Uni shortlist, gap 16) | grey panels 85% · card pairs wrap (older behaviour) · unis 2 per row (≤150.5) |
| 7 | Status + Comments | 66:7308 | `min(616.2, 85%)` | same |
| 8 | Upcoming events | 66:7107 | `min(602, 85%)` · calendar 276 │ cards (7 day columns share the width) | calendar over cards, centred |

## Scrutiny notes / owner decisions

1. Top picks collapsed on iPad follows the Figma bar; it reuses the phone collapse/expand behaviour (no new behaviour). Desk (>1366) stays open.
2. Card pairs in Where you stand at 16px wrap more lines than the Figma (Figma copy ~12) — cards grow, `height: auto`.
3. 601–800 can't hold the side-by-side pairs or calendar │ cards (one word per line) → older stacked wrap there.
4. Comments list keeps its internal scroll (max-height 252) — same as desk.
5. Only the Premium state has an iPad Figma. Anonymous / standard labs (`/preview/student-feed`, `-anonymous`) are not changed in this pass.
6. Identity card ×1.5 makes the small "#PURPLEPREMIUM" label Bebas 18 (phone 12 × 1.5) — phone-card scale, not raised to 30.

## Audit 2026-12-06 (Sonnet) — no blockers, fixed

- F1 Top picks toggle was 72×19 → now spans the bar, 44 tall (bar 71 ≈ Figma 72). WCAG 2.5.8.
- F3 601: "Future task preview" heading sat 9px under the first panel → +24 (gap 33).
- F4 601: stacked Where-you-stand cards 250/256/263 → one shared width.
Notes, not changed: Top picks focus ring 1px (inherited from desk — owner call, same as Uni Tie-up UT-1) · comments avatars lazy-load in full-page shots.

## Owner QC 2026-12-06

- Top picks open: rows were the phone 257 column centred in the 454 card → rows fill the card (inset 30), copy flows full width.
- Calendar: day chips shrank to the number → chips fill their column (gap 3).
- Dashboard: Tuition tile taller than the rest, toggles misaligned → frame 617, equal row height, foot at the bottom. "Tuition Receipt Uploaded" stays 3 lines (same as desk).

- Top picks "jump": header box was different collapsed vs open (30/12 vs 20/16–12) → one header 12/30 in both; server markup renders open → list held collapsed until the width query runs (`data-collapse-ready`, no load jump).
- Top picks type: owner minimum **14** for this block (desk 12.8 / 12 / 11.2 / 9.6) → title 16, row title / status / tag 14; status chip hugs its label.

## Regression

All rules sit inside 601–1366 media queries under `[data-pgs-ipad-lab]` → desk 1500 / phone 390 untouched; Top picks query change only affects the lab (≤600 behaviour identical). No horizontal overflow at 1366 · 1100 · 834 · 800 · 750 · 601. `pnpm typecheck` clean.

## Family A (anonymous / standard) — 2026-12-11
Owner: Family A = Premium + lock overlay + extra blocks. `StudentFeedPreviewShell` sets `data-pgs-ipad-lab` (lab + live) and imports the Premium iPad pass; Top picks collapses ≤1366 like Premium.
Extra blocks: **Help hub** — desk box already fits, no rules. **Unlock pitch** — `student-feed-ipad.css`: desk row at ×1 (1041–1366) and zoom ×0.8 (801–1040; copy 30.7 / labels 61 Bebas, NO copy held 16). **601–800 unchanged (stack) — owner decision** (desk row would need ×0.6, Bebas < 30). Desk "YE/S" label break is desk-inherited.
Overlaps on iPad: prod 10–13 → 0 (601: one highlighted-line touch in the unchanged stack). 1440 / 390 identical to prod.
