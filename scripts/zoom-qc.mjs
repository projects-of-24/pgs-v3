#!/usr/bin/env node
/**
 * ZOOM QC — one repeatable before/after pass for a gate (owner rule: every change gets a
 * whole-page pre/post check for alignment and bleed, all bands).
 *
 *   node scripts/zoom-qc.mjs --job ZOOM-7-finance \
 *     --before http://localhost:7100/finance --after http://localhost:7100/preview/finance \
 *     --blocks "hero=.finance-hero,funding=.finance-funding,faq=.finance-faq" \
 *     --widths 1728,1500,1100,750,390
 *
 * Writes to `.zoom-qc/<job>/` (gitignored; NOT test-results/, which Playwright wipes):
 *   <block>-<width>-before.png / -after.png   element screenshots (first visible match)
 *   report.json                               page height, block boxes, overlaps, re-wraps
 *   report.md                                 the same as a short readable summary
 *
 * Checks per width:
 *   - page height and each block's top/height, before vs after (bleed = a block that moved
 *     or resized although the gate did not touch it)
 *   - text-on-text overlaps inside <main> (line boxes intersecting > 2px both ways)
 *   - re-wraps: text elements whose line count changed, per block
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), [])
);
if (!args.job || !args.before || !args.after) {
  console.error("usage: --job <id> --before <url> --after <url> [--blocks name=sel,...] [--widths 1728,1100,390]");
  process.exit(2);
}
const widths = (args.widths || "1728,1500,1367,1366,1100,1024,750,700,601,600,390").split(",").map(Number);
const blocks = (args.blocks || "")
  .split(",")
  .filter(Boolean)
  .map((pair) => {
    const i = pair.indexOf("=");
    return { name: pair.slice(0, i), sel: pair.slice(i + 1) };
  });
const out = join(process.cwd(), ".zoom-qc", args.job);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();

async function measure(url, width, side) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } });
  await page.goto(url, { waitUntil: "networkidle", timeout: 180000 });
  await page.evaluate(() => document.fonts?.ready);
  const data = await page.evaluate((blocks) => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top + scrollY), height: Math.round(r.height), width: Math.round(r.width) };
    };
    const firstVisible = (sel) => [...document.querySelectorAll(sel)].find((el) => el.getClientRects().length && el.getBoundingClientRect().height > 0);
    const lines = (root) => {
      const m = {};
      let i = 0;
      for (const el of root.querySelectorAll("h1,h2,h3,h4,h5,p,li,span,a,button,dt,dd,strong,summary")) {
        if (!el.getClientRects().length || [...el.children].some((c) => /^(P|LI|H\d|DIV|UL)$/.test(c.tagName))) continue;
        const t = el.textContent.replace(/\s+/g, " ").trim();
        if (!t) continue;
        const rg = document.createRange();
        rg.selectNodeContents(el);
        m[`${t.slice(0, 48)}#${i++}`] = new Set([...rg.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top))).size;
      }
      return m;
    };
    const overlaps = () => {
      const root = document.querySelector("main") || document.body;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const boxes = [];
      for (let n; (n = walker.nextNode()); ) {
        if (!n.textContent.trim()) continue;
        const el = n.parentElement;
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || cs.opacity === "0") continue;
        if (el.closest("[class*='sr-only'], [class$='-sr'], [class*='-sr '], .visually-hidden, [class*='marquee']")) continue;
        // fixed/sticky bars float over content by design — not an overlap defect
        let fixed = false;
        for (let a = el; a && a !== root; a = a.parentElement) if (/fixed|sticky/.test(getComputedStyle(a).position)) { fixed = true; break; }
        if (fixed) continue;
        const rg = document.createRange();
        rg.selectNodeContents(n);
        for (const rc of rg.getClientRects())
          if (rc.width > 1 && rc.height > 1) boxes.push({ el, t: n.textContent.trim().slice(0, 30), x: rc.left, y: rc.top + scrollY, r: rc.right, b: rc.bottom + scrollY });
      }
      const hits = new Set();
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const A = boxes[i];
          const B = boxes[j];
          if (A.el === B.el || A.el.contains(B.el) || B.el.contains(A.el)) continue;
          const ox = Math.min(A.r, B.r) - Math.max(A.x, B.x);
          const oy = Math.min(A.b, B.b) - Math.max(A.y, B.y);
          // keyed by text pair only, so a pair that merely moved is not reported as new
          if (ox > 2 && oy > 2) hits.add(`"${A.t}" x "${B.t}"`);
        }
      return [...hits];
    };
    const result = { pageHeight: document.documentElement.scrollHeight, overflowX: document.documentElement.scrollWidth > innerWidth, blocks: {}, overlaps: overlaps() };
    for (const { name, sel } of blocks) {
      const el = firstVisible(sel);
      result.blocks[name] = el ? { ...box(el), lines: lines(el) } : null;
    }
    return result;
  }, blocks);
  for (const { name, sel } of blocks) {
    if (!data.blocks[name]) continue;
    const loc = page.locator(`${sel} >> visible=true`).first();
    await loc.screenshot({ path: join(out, `${name}-${width}-${side}.png`), animations: "disabled" }).catch(() => {});
  }
  await page.close();
  return data;
}

const report = { job: args.job, before: args.before, after: args.after, blocks, widths: {} };
const md = [`# ${args.job}`, "", `before: ${args.before}`, `after:  ${args.after}`, ""];
for (const w of widths) {
  const B = await measure(args.before, w, "before");
  const A = await measure(args.after, w, "after");
  const row = { pageHeight: { before: B.pageHeight, after: A.pageHeight }, overflowX: { before: B.overflowX, after: A.overflowX }, overlaps: { before: B.overlaps, after: A.overlaps }, blocks: {} };
  md.push(`## ${w}px — page ${B.pageHeight} → ${A.pageHeight} (${A.pageHeight - B.pageHeight >= 0 ? "+" : ""}${A.pageHeight - B.pageHeight})${A.overflowX ? " · HORIZONTAL SCROLL" : ""}`);
  const newOverlaps = A.overlaps.filter((o) => !B.overlaps.includes(o));
  row.newOverlaps = newOverlaps;
  md.push(`- overlaps: before ${B.overlaps.length} · after ${A.overlaps.length} · NEW in after ${newOverlaps.length}${newOverlaps.length ? `\n  - ${newOverlaps.slice(0, 8).join("\n  - ")}` : ""}`);
  for (const { name } of blocks) {
    const b = B.blocks[name];
    const a = A.blocks[name];
    if (!b || !a) {
      md.push(`- ${name}: ${b ? "visible" : "absent"} → ${a ? "visible" : "absent"}`);
      row.blocks[name] = { before: b && { ...b, lines: undefined }, after: a && { ...a, lines: undefined } };
      continue;
    }
    const rewraps = Object.keys(a.lines)
      .filter((k) => b.lines[k] !== undefined && b.lines[k] !== a.lines[k])
      .map((k) => `${k.replace(/#\d+$/, "")} (${b.lines[k]}→${a.lines[k]} lines)`)
      .filter((v, i, all) => all.indexOf(v) === i);
    row.blocks[name] = { before: { top: b.top, height: b.height, width: b.width }, after: { top: a.top, height: a.height, width: a.width }, rewraps };
    md.push(`- ${name}: h ${b.height} → ${a.height} · w ${b.width} → ${a.width} · top ${b.top} → ${a.top} · re-wraps ${rewraps.length}${rewraps.length ? `\n  - ${rewraps.slice(0, 10).join("\n  - ")}` : ""}`);
  }
  report.widths[w] = row;
  md.push("");
  console.log(`${args.job} @${w} done`);
}
await browser.close();
writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
writeFileSync(join(out, "report.md"), md.join("\n"));
console.log(`wrote ${join(out, "report.md")}`);
