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
  // test hook: --after-css <file> injects extra CSS into the after page (prove a check catches a known-bad state)
  // --before-zoomed: "before" = the same zoom-free page with the switch removed (html zoom 0.9 back, bake off)
  if (side === "before" && args["before-zoomed"]) { await page.evaluate(() => document.documentElement.removeAttribute("data-pgs-zoom-free")); await page.waitForTimeout(300); }
  if (side === "after" && args["after-css"]) await page.addStyleTag({ content: (await import("node:fs")).readFileSync(args["after-css"], "utf8") });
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
        // count only text boxes: skip an element that holds block / flex / inline-block children (a button or
        // icon sitting a few px lower in a flex row is not an extra line of text)
        if (!el.getClientRects().length || [...el.children].some((c) => /^(P|LI|H\d|DIV|UL)$/.test(c.tagName) || getComputedStyle(c).display !== "inline")) continue;
        const t = el.textContent.replace(/\s+/g, " ").trim();
        if (!t) continue;
        // line-break signature: the first word of every line (same count but different breaks = a re-wrap too)
        const starts = [];
        let lastTop = null;
        const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n; (n = tw.nextNode()); ) {
          const re = /\S+/g;
          for (let mm; (mm = re.exec(n.textContent)); ) {
            const wr = document.createRange();
            wr.setStart(n, mm.index);
            wr.setEnd(n, mm.index + mm[0].length);
            const rc = wr.getClientRects()[0];
            if (!rc || rc.width < 1) continue;
            if (lastTop === null || rc.top - lastTop > rc.height / 2) starts.push(mm[0]);
            lastTop = lastTop === null || rc.top - lastTop > rc.height / 2 ? rc.top : lastTop;
          }
        }
        m[`${t.slice(0, 48)}#${i++}`] = `${starts.length}|${starts.join(" ")}`;
      }
      return m;
    };
    const cuts = new Set();
    const overlaps = () => {
      const root = document.querySelector("main") || document.body;
      // ZOOM-9: painted boxes (background / border) — text running into one it does not live in is a collision
      const painted = [];
      for (const e of root.querySelectorAll("*")) {
        const c4 = getComputedStyle(e);
        if (c4.visibility === "hidden" || c4.opacity === "0" || /fixed|sticky/.test(c4.position)) continue;
        const bg = c4.backgroundColor !== "rgba(0, 0, 0, 0)" && c4.backgroundColor !== "transparent";
        if (!bg && !(parseFloat(c4.borderTopWidth) > 0 && parseFloat(c4.borderLeftWidth) > 0)) continue;
        const r4 = e.getBoundingClientRect();
        if (r4.width < 4 || r4.height < 4 || r4.width > innerWidth * 0.9) continue; // page-wide bands are backdrops
        painted.push({ e, r: r4, name: String(e.className).split(" ")[0] || e.tagName.toLowerCase() });
      }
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
        // clip each line box by every overflow-clipping ancestor (closed accordions, scrollers): text clipped
        // away to nothing is not visible, so it cannot overlap anything
        const clips = [];
        for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
          const cs2 = getComputedStyle(a);
          if (cs2.overflowX !== "visible" || cs2.overflowY !== "visible") clips.push(a.getBoundingClientRect());
        }
        // nearest "card" = ancestor with a painted background or border (ZOOM-9: text must stay inside it)
        let card = null;
        for (let a = el; a && a !== root; a = a.parentElement) {
          const c3 = getComputedStyle(a);
          const bg = c3.backgroundColor !== "rgba(0, 0, 0, 0)" && c3.backgroundColor !== "transparent";
          if (bg || parseFloat(c3.borderTopWidth) > 0 || parseFloat(c3.borderBottomWidth) > 0) { card = a.getBoundingClientRect(); break; }
        }
        const rg = document.createRange();
        rg.selectNodeContents(n);
        const label = n.textContent.trim().slice(0, 30);
        for (const raw of rg.getClientRects()) {
          let x = raw.left, y = raw.top, r = raw.right, bt = raw.bottom;
          for (const c of clips) { x = Math.max(x, c.left); y = Math.max(y, c.top); r = Math.min(r, c.right); bt = Math.min(bt, c.bottom); }
          const rc = { left: x, top: y, right: r, bottom: bt, width: r - x, height: bt - y };
          // ZOOM-9: text partly hidden by a clipping parent (fully hidden = closed accordion / off-screen slide: fine)
          const visH = Math.max(0, rc.height), visW = Math.max(0, rc.width);
          if (visH > 1 && visW > 1 && (raw.height - visH > 3 || raw.width - visW > 3)) cuts.add(`cut: "${label}"`);
          if (visH > 1 && visW > 1) for (const P of painted) {
            if (P.e.contains(el) || el.contains(P.e)) continue;
            const ox2 = Math.min(rc.right, P.r.right) - Math.max(rc.left, P.r.left);
            const oy2 = Math.min(rc.bottom, P.r.bottom) - Math.max(rc.top, P.r.top);
            if (ox2 > 2 && oy2 > 2) cuts.add(`runs into box: "${label}" x .${P.name}`);
          }
          if (card && visH > 1 && visW > 1 && (raw.bottom - card.bottom > 2 || card.top - raw.top > 2 || raw.right - card.right > 2 || card.left - raw.left > 2)) cuts.add(`escapes its card: "${label}"`);
          if (rc.width > 1 && rc.height > 1) boxes.push({ el, t: n.textContent.trim().slice(0, 30), x: rc.left, y: rc.top + scrollY, r: rc.right, b: rc.bottom + scrollY });
        }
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
    result.cuts = [...cuts];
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
  const newCuts = (A.cuts ?? []).filter((o) => !(B.cuts ?? []).includes(o));
  row.cuts = { before: B.cuts ?? [], after: A.cuts ?? [], new: newCuts };
  row.newOverlaps = newOverlaps;
  md.push(`- cut / escapes card: before ${(B.cuts ?? []).length} · after ${(A.cuts ?? []).length} · NEW in after ${newCuts.length}${newCuts.length ? `\n  - ${newCuts.slice(0, 10).join("\n  - ")}` : ""}`);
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
      .map((k) => {
        const [bn] = String(b.lines[k]).split("|");
        const [an] = String(a.lines[k]).split("|");
        return `${k.replace(/#\d+$/, "")} (${bn}→${an} lines${bn === an ? ", breaks moved" : ""})`;
      })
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
