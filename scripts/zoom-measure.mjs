// ZOOM-0 — before/after measuring harness for the html{zoom:0.9} removal.
// Plan + decisions: docs/ZOOM-REMOVAL-PLAN.md
//
// Everything is measured in ON-SCREEN px (what the user sees), so a zoomed "before"
// and an un-zoomed "after" are directly comparable.
//
// Capture (dev server must already be running, e.g. `pnpm dev -- -p 7100`):
//   node scripts/zoom-measure.mjs capture --label before --routes /preview/error-404,/preview/header
// Compare two captures:
//   node scripts/zoom-measure.mjs compare --before before --after after
//
// Experiments (ZOOM-3+): --attr data-pgs-zoom-free   (set on <html> before any script runs)
//                       --css "body{zoom:0.9}"        (injected before first paint)
// Options: --base http://localhost:7100 · --widths 1500,1440,1367,1366,1100,1024,750,700,601,600,390
//          --out test-results/zoom-qc (gitignored)
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { chromium } from "@playwright/test";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

const DEFAULT_WIDTHS = [1500, 1440, 1367, 1366, 1100, 1024, 750, 700, 601, 600, 390];
const VIEWPORT_HEIGHT = 900;
const RECT_TOLERANCE_PX = 0.5;
const FONT_TOLERANCE_PX = 0.05;
const MAX_ELEMENTS = 6000;

function parseArgs(argv) {
  const [mode, ...rest] = argv;
  const options = {};
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i]?.replace(/^--/, "");
    if (!key) continue;
    options[key] = rest[i + 1];
  }
  return { mode, options };
}

const slug = (route) => route.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "_") || "root";

// Runs in the page. Returns on-screen geometry + real font size for every visible element,
// keyed by a DOM path that is stable as long as only CSS changes.
function collectMetrics(maxElements) {
  const pathOf = (el) => {
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      const tag = node.tagName.toLowerCase();
      let index = 1;
      let sibling = node.previousElementSibling;
      while (sibling) {
        if (sibling.tagName === node.tagName) index += 1;
        sibling = sibling.previousElementSibling;
      }
      parts.unshift(`${tag}:${index}`);
      node = node.parentElement;
    }
    return parts.join(">");
  };
  const elements = [];
  const all = document.body.querySelectorAll("*");
  for (const el of all) {
    if (elements.length >= maxElements) break;
    if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
    if (["script", "style", "link", "meta", "noscript", "template"].includes(el.tagName.toLowerCase())) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const zoom = typeof el.currentCSSZoom === "number" ? el.currentCSSZoom : 1;
    const hasOwnText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    elements.push({
      key: pathOf(el),
      cls: typeof el.className === "string" ? el.className.slice(0, 80) : "",
      x: +(rect.left + window.scrollX).toFixed(2),
      y: +(rect.top + window.scrollY).toFixed(2),
      w: +rect.width.toFixed(2),
      h: +rect.height.toFixed(2),
      font: hasOwnText ? +(parseFloat(cs.fontSize) * zoom).toFixed(3) : null,
    });
  }
  const rootZoom = typeof document.documentElement.currentCSSZoom === "number" ? document.documentElement.currentCSSZoom : null;
  return {
    rootZoom,
    viewport: { w: window.innerWidth, h: window.innerHeight },
    scrollWidth: document.documentElement.scrollWidth,
    docHeightOnScreen: +(document.documentElement.getBoundingClientRect().height).toFixed(2),
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    elementCount: elements.length,
    elements,
  };
}

async function capture(options) {
  const base = options.base ?? "http://localhost:7100";
  const label = options.label;
  if (!label) throw new Error("capture needs --label");
  const routes = (options.routes ?? "").split(",").map((r) => r.trim()).filter(Boolean);
  if (!routes.length) throw new Error("capture needs --routes /a,/b");
  const widths = options.widths ? options.widths.split(",").map(Number) : DEFAULT_WIDTHS;
  const outDir = resolve(options.out ?? "test-results/zoom-qc", label);
  await mkdir(outDir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const index = { label, base, capturedAt: new Date().toISOString(), routes, widths, experiment: { attr: options.attr ?? null, css: options.css ?? null }, cases: [] };
  try {
    for (const route of routes) {
      for (const width of widths) {
        const context = await browser.newContext({
          viewport: { width, height: VIEWPORT_HEIGHT },
          deviceScaleFactor: 1,
          reducedMotion: "reduce",
        });
        if (options.attr || options.css) {
          await context.addInitScript(({ attr, css }) => {
            // The init script runs before the parser creates the real <html>, so apply on DOMContentLoaded.
            const apply = () => {
              if (attr) document.documentElement.setAttribute(attr, "");
              if (css) {
                const style = document.createElement("style");
                style.setAttribute("data-zoom-measure-experiment", "");
                style.textContent = css;
                document.head.appendChild(style);
              }
            };
            document.addEventListener("DOMContentLoaded", apply, { once: true });
          }, { attr: options.attr ?? null, css: options.css ?? null });
        }
        const page = await context.newPage();
        const name = `${slug(route)}__${width}`;
        try {
          const response = await page.goto(base + route, { waitUntil: "networkidle", timeout: 60_000 });
          await page.addStyleTag({
            content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}",
          });
          await page.evaluate(() => document.fonts?.ready);
          // Trigger lazy images / reveal-on-scroll, then return to top.
          await page.evaluate(async () => {
            const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
            for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
              window.scrollTo(0, y);
              await new Promise((r) => setTimeout(r, 60));
            }
            window.scrollTo(0, 0);
          });
          await page.waitForTimeout(400);
          const metrics = await page.evaluate(collectMetrics, MAX_ELEMENTS);
          await page.screenshot({ path: join(outDir, `${name}.png`), fullPage: true });
          await writeFile(join(outDir, `${name}.json`), JSON.stringify({ route, width, status: response?.status() ?? null, ...metrics }));
          index.cases.push({ route, width, name, status: response?.status() ?? null, rootZoom: metrics.rootZoom, elements: metrics.elementCount, horizontalOverflow: metrics.horizontalOverflow });
          console.log(`captured ${route} @${width} — zoom ${metrics.rootZoom} · ${metrics.elementCount} elements${metrics.horizontalOverflow ? " · H-OVERFLOW" : ""}`);
        } catch (error) {
          index.cases.push({ route, width, name, error: String(error?.message ?? error) });
          console.error(`FAILED ${route} @${width}: ${error?.message ?? error}`);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  await writeFile(join(outDir, "index.json"), JSON.stringify(index, null, 2));
  console.log(`\n→ ${outDir}`);
}

// Compares only what a user can see: the viewport width × the shorter page height.
// (Root zoom makes full-page screenshots include off-screen canvas, e.g. 1650px wide at a 1500 viewport;
// that area is not visible and must not count as a difference.)
async function diffPng(beforePath, afterPath, diffPath, viewportWidth) {
  const [a, b] = await Promise.all([readFile(beforePath), readFile(afterPath)]);
  const before = PNG.sync.read(a);
  const after = PNG.sync.read(b);
  const width = Math.min(viewportWidth, before.width, after.width);
  const height = Math.min(before.height, after.height);
  const crop = (img) => {
    const out = new PNG({ width, height });
    PNG.bitblt(img, out, 0, 0, width, height, 0, 0);
    return out;
  };
  const diff = new PNG({ width, height });
  const changed = pixelmatch(crop(before).data, crop(after).data, diff.data, width, height, { threshold: 0.1 });
  await writeFile(diffPath, PNG.sync.write(diff));
  return {
    sizeBefore: `${before.width}x${before.height}`,
    sizeAfter: `${after.width}x${after.height}`,
    heightDelta: after.height - before.height,
    changedPixels: changed,
    changedRatio: +(changed / (width * height)).toFixed(6),
  };
}

async function compare(options) {
  const root = resolve(options.out ?? "test-results/zoom-qc");
  const beforeLabel = options.before;
  const afterLabel = options.after;
  if (!beforeLabel || !afterLabel) throw new Error("compare needs --before <label> --after <label>");
  const beforeIndex = JSON.parse(await readFile(join(root, beforeLabel, "index.json"), "utf8"));
  const diffDir = join(root, `diff__${beforeLabel}__${afterLabel}`);
  await mkdir(diffDir, { recursive: true });

  const rows = [];
  for (const entry of beforeIndex.cases) {
    if (entry.error) continue;
    const beforeJson = join(root, beforeLabel, `${entry.name}.json`);
    const afterJson = join(root, afterLabel, `${entry.name}.json`);
    let before;
    let after;
    try {
      before = JSON.parse(await readFile(beforeJson, "utf8"));
      after = JSON.parse(await readFile(afterJson, "utf8"));
    } catch {
      rows.push({ name: entry.name, route: entry.route, width: entry.width, missing: true });
      continue;
    }
    const afterByKey = new Map(after.elements.map((e) => [e.key, e]));
    const rectMoves = [];
    const fontChanges = [];
    let missingAfter = 0;
    for (const el of before.elements) {
      const other = afterByKey.get(el.key);
      if (!other) { missingAfter += 1; continue; }
      const delta = Math.max(Math.abs(el.x - other.x), Math.abs(el.y - other.y), Math.abs(el.w - other.w), Math.abs(el.h - other.h));
      if (delta > RECT_TOLERANCE_PX) rectMoves.push({ key: el.key, cls: el.cls, delta: +delta.toFixed(2), before: [el.x, el.y, el.w, el.h], after: [other.x, other.y, other.w, other.h] });
      if (el.font !== null && other.font !== null && Math.abs(el.font - other.font) > FONT_TOLERANCE_PX) fontChanges.push({ key: el.key, cls: el.cls, before: el.font, after: other.font });
    }
    rectMoves.sort((a, b) => b.delta - a.delta);
    const pixels = await diffPng(join(root, beforeLabel, `${entry.name}.png`), join(root, afterLabel, `${entry.name}.png`), join(diffDir, `${entry.name}.png`), entry.width);
    rows.push({
      name: entry.name,
      route: entry.route,
      width: entry.width,
      zoom: `${before.rootZoom} → ${after.rootZoom}`,
      docHeight: `${before.docHeightOnScreen} → ${after.docHeightOnScreen}`,
      horizontalOverflowAfter: after.horizontalOverflow,
      elementsMoved: rectMoves.length,
      maxMove: rectMoves[0]?.delta ?? 0,
      fontChanged: fontChanges.length,
      missingAfter,
      ...pixels,
      topMoves: rectMoves.slice(0, 15),
      topFontChanges: fontChanges.slice(0, 15),
    });
  }
  await writeFile(join(diffDir, "report.json"), JSON.stringify(rows, null, 2));

  const lines = [
    `# Zoom diff — ${beforeLabel} → ${afterLabel}`,
    "",
    `Tolerance: rect ≤ ${RECT_TOLERANCE_PX}px · font ≤ ${FONT_TOLERANCE_PX}px. All values are on-screen px.`,
    "",
    "| Route | Width | Root zoom | Doc height | Moved (>tol) | Max move px | Font changed | H-overflow after | Pixel diff (visible area) | Shot height Δ |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map((r) => r.missing
      ? `| ${r.route} | ${r.width} | — | — | — | — | — | — | MISSING AFTER | — |`
      : `| ${r.route} | ${r.width} | ${r.zoom} | ${r.docHeight} | ${r.elementsMoved} | ${r.maxMove} | ${r.fontChanged} | ${r.horizontalOverflowAfter ? "YES" : "no"} | ${(r.changedRatio * 100).toFixed(3)}% | ${r.heightDelta} |`),
    "",
    "Details per case (top moves / font changes): `report.json`. Diff images: `<route>__<width>.png` in this folder.",
  ];
  await writeFile(join(diffDir, "REPORT.md"), lines.join("\n"));
  console.log(lines.join("\n"));
  console.log(`\n→ ${diffDir}`);
}

const { mode, options } = parseArgs(process.argv.slice(2));
if (mode === "capture") await capture(options);
else if (mode === "compare") await compare(options);
else {
  console.log("usage: node scripts/zoom-measure.mjs capture --label <name> --routes /a,/b [--base URL] [--widths 1500,...]\n       node scripts/zoom-measure.mjs compare --before <label> --after <label>");
  process.exit(1);
}
