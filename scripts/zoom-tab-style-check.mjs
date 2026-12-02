#!/usr/bin/env node
/**
 * ZOOM-10 tab style check — for a zoom-free page with tabs: click every tab and compare each visible text
 * element's font-size / weight / colour / background zoom-free vs the same page zoomed (attribute removed,
 * which restores html{zoom:0.9} and drops the bake). A missing bake rule shows up as a style mismatch.
 *   node scripts/zoom-tab-style-check.mjs --url http://localhost:7100/countriesusa \
 *     --tabs-desk "<sel>" --tabs-mod "<sel>" --scope ".countries-destination-preview-shell" [--widths 1728,1100,750,390]
 */
import { chromium } from "@playwright/test";
const a = Object.fromEntries(process.argv.slice(2).reduce((p, t, i, all) => (t.startsWith("--") && p.push([t.slice(2), all[i + 1]]), p), []));
const widths = (a.widths ?? "1728,1100,750,390").split(",").map(Number);
const b = await chromium.launch();
let total = 0;
for (const w of widths) {
  const p = await b.newPage({ viewport: { width: w, height: 1000 } });
  await p.goto(a.url, { waitUntil: "networkidle" });
  const tabSel = w > 1366 ? a["tabs-desk"] : a["tabs-mod"];
  const n = await p.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).length, tabSel);
  for (let i = 0; i < n; i++) {
    const snap = () => p.evaluate(({ s, scope }) => {
      const out = [];
      for (const e of document.querySelectorAll(`${scope} *`)) {
        if (!e.getClientRects().length) continue;
        const own = [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
        if (!own) continue;
        const c = getComputedStyle(e);
        out.push([e.textContent.trim().slice(0, 40), c.fontSize, c.fontWeight, c.color, c.backgroundColor].join(" | "));
      }
      return out;
    }, { s: tabSel, scope: a.scope });
    await p.evaluate(({ s, i }) => { document.documentElement.setAttribute("data-pgs-zoom-free", ""); [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length)[i].click(); }, { s: tabSel, i });
    await p.waitForTimeout(500);
    const after = await snap();
    await p.evaluate(() => document.documentElement.removeAttribute("data-pgs-zoom-free"));
    await p.waitForTimeout(300);
    const before = await snap();
    const diffs = after.filter((x, k) => x !== before[k]).map((x, k) => x);
    const bad = [];
    for (let k = 0; k < Math.max(after.length, before.length); k++) if (after[k] !== before[k]) bad.push(`   before: ${before[k]}\n   after:  ${after[k]}`);
    total += bad.length;
    console.log(`${w}px tab ${i + 1}/${n}: ${after.length} text els · ${bad.length} style mismatches`);
    bad.slice(0, 4).forEach((x) => console.log(x));
  }
  await p.close();
}
await b.close();
console.log(`TOTAL mismatches: ${total}`);
