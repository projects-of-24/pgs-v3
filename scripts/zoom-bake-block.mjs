// ZOOM-4 — generate a scoped ×0.9 bake for ONE block (approach A, docs/ZOOM-REMOVAL-PLAN.md).
//
// Reads every CSS rule (feature CSS + shared owned split, every @media band, hover/focus states)
// whose selector matches the block or anything inside it, and re-emits it scoped to
//   html[data-pgs-zoom-free] :is(<block>[data-pgs-zoom-baked], <block>[data-pgs-zoom-baked] *)
// with length values ×0.9 (px, rem, vw, vh, dvh, svh, lvh, vmin, vmax — including inside clamp/min/max/calc).
// The original files are never edited, so zoomed routes (live pages) are unaffected.
//
// Cascade: every copy gets the same added specificity and is emitted in original order, so the
// winner among copies is the same rule that won before; all declarations of a copied rule are
// copied (scaled or verbatim) so a scaled low-priority rule can never beat an unscaled high one.
//
// D1 (owner): type stays real — font-size / line-height / letter-spacing / word-spacing and
// type-named custom properties are NOT scaled. Use --include-type to bake them too (proof run:
// with type baked the harness must show 0 elements moved).
// O3 (owner): border / outline widths of ≤1px stay as they are.
//
// Per-element switches (owner 2026-11-11, ZOOM-4 option a + 404 numeral):
//   --keep-width "<selector>"  the whole horizontal axis NOT baked (widths, grid columns, column gaps, left/right padding,
//                              margin and offsets; shorthands keep their left/right parts), so a
//                              column grows ×1/0.9 together with its real-size type and lines wrap as today.
//   --bake-type "<selector>"   decorative display type (e.g. the big 404): font-size etc. baked ×0.9 so it
//                              keeps today's on-screen size. Only for Bebas ≥30 display, never body copy.
// A rule is switched only when EVERY element its selector matches is inside the switch selector;
// a selector list is split per mode, emitted in the same position (cascade unchanged).
//
// Usage (dev server running):
//   node scripts/zoom-bake-block.mjs --route /preview/error-404 --block .error-404-preview-shell \
//     --out src/features/error-404/error-404-zoom-baked.css [--include-type] [--keep-width sel] [--bake-type sel] [--base http://localhost:7100]
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, token, i, all) => {
    if (token.startsWith("--")) pairs.push([token.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? "1" : all[i + 1]]);
    return pairs;
  }, [])
);
const base = args.base ?? "http://localhost:7100";
const { route, block, out } = args;
const includeType = args["include-type"] === "1";
const keepWidthSel = args["keep-width"] ?? "";
const keepAllSel = args["keep-all"] ?? "";
// "<media>|<selector>": keep-all only inside that media (e.g. a desk-only absolute stage that is in-flow on iPad/phone)
const [keepAllMedia = "", keepAllMediaSel = ""] = (args["keep-all-media"] ?? "").split("|").map((x) => x.trim());
// "<media>|<selector>": inside that media the horizontal axis IS baked x0.9 (keep-width off) — for fixed-px blocks
// that would be wider than the screen at real size (zoom gave a 601px screen 668px of room)
// ZOOM-17: several "<media>|<selector>" specs may be given, separated by ";" (e.g. desk-only for one block, iPad for another)
const bakeMediaList = (args["bake-media"] ?? "").split(";").map((x) => x.trim()).filter(Boolean)
  .map((spec) => spec.split("|").map((x) => x.trim()));
const bakeMedia = bakeMediaList.map(([m]) => m).join(" ; ");
const bakeMediaSel = bakeMediaList.map(([, sel]) => sel).join(" ; ");
const bakeTypeSel = args["bake-type"] ?? "";
// ZOOM-18 (owner 2026-12-03, docs table): "<media>|<selector>" — inside that media only, type is baked x0.9 too
// (keeps the zoomed on-screen size where real-size desk type no longer fits, e.g. compact iPad tables).
const [bakeTypeMedia = "", bakeTypeMediaSel = ""] = (args["bake-type-media"] ?? "").split("|").map((x) => x.trim());
if (!route || !block || !out) {
  console.log("usage: node scripts/zoom-bake-block.mjs --route /x --block .selector --out path.css [--include-type]");
  process.exit(1);
}

const FACTOR = 0.9;
const OUT_MARKER = out.split("/").pop();

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
await page.goto(base + route, { waitUntil: "networkidle", timeout: 120_000 });

// ZOOM-10 (owner QC: Visa tab broke): tab panels rendered only on click were never scanned, so their rules
// were missing from the bake. --tab-states "<tabSel>@<cloneSel>;…" clicks every tab and keeps a hidden copy of
// <cloneSel> (a direct child of the block) per tab, so every tab's elements are matched by the scan below.
const tabStates = (args["tab-states"] ?? "").split(";").map((s) => s.trim()).filter(Boolean);
let tabClones = 0;
for (const state of tabStates) {
  const [tabSel, cloneSel] = state.split("@").map((x) => x.trim());
  const n = await page.evaluate((s) => document.querySelectorAll(s).length, tabSel);
  for (let i = 0; i < n; i++) {
    await page.evaluate(({ s, i }) => document.querySelectorAll(s)[i]?.click(), { s: tabSel, i });
    await page.waitForTimeout(400);
    tabClones += await page.evaluate(({ block, cloneSel }) => {
      const root = document.querySelector(block);
      const src = root?.querySelector(cloneSel);
      if (!src) return 0;
      const copy = src.cloneNode(true);
      copy.hidden = true;
      copy.setAttribute("data-zoom-scan-clone", "");
      root.appendChild(copy);
      return 1;
    }, { block, cloneSel });
  }
  await page.evaluate((s) => document.querySelectorAll(s)[0]?.click(), tabSel);
}
if (tabStates.length) console.log(`tab-states: ${tabClones} panel copies scanned`);

// ZOOM-17 (Track Progress Premium): DB-driven blocks that render an empty state on this env (no rows) were never
// scanned. --clone-from "<route>|<sel>;…" copies the matching markup from another route that renders the same
// component (e.g. with fixtures) into the block, hidden, so its rules get baked too.
const cloneFrom = (args["clone-from"] ?? "").split(";").map((s) => s.trim()).filter(Boolean);
let fromClones = 0;
for (const spec of cloneFrom) {
  const [fromRoute, sel] = spec.split("|").map((x) => x.trim());
  const other = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  await other.goto(base + fromRoute, { waitUntil: "networkidle", timeout: 120_000 });
  const htmls = await other.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.outerHTML), sel);
  await other.close();
  fromClones += await page.evaluate(({ block, htmls, sel }) => {
    const root = document.querySelector(block);
    const here = root.querySelector(sel); // same component on this page → copy sits beside it (same ancestors)
    for (const html of htmls) {
      const t = document.createElement("template");
      t.innerHTML = html;
      const copy = t.content.firstElementChild;
      copy.hidden = true;
      copy.setAttribute("data-zoom-scan-clone", "");
      if (here) here.after(copy);
      else root.appendChild(copy);
    }
    return htmls.length;
  }, { block, htmls, sel });
}
if (cloneFrom.length) console.log(`clone-from: ${fromClones} copies scanned`);

// ZOOM-16 (feed Top picks): state classes that never occur at the 1500px scan width (e.g. collapsed on phone only)
// had no copy in the bake, so the bake's stronger copy of the base rule beat the state rule (list stayed open).
// --clone-class "<cloneSel>|<fromClass>|<toClass>;…" keeps a hidden copy of <cloneSel> with the class swapped.
const classStates = (args["clone-class"] ?? "").split(";").map((s) => s.trim()).filter(Boolean);
let classClones = 0;
for (const state of classStates) {
  const [cloneSel, fromClass, toClass] = state.split("|").map((x) => x.trim());
  classClones += await page.evaluate(({ block, cloneSel, fromClass, toClass }) => {
    const root = document.querySelector(block);
    let n = 0;
    for (const src of root?.querySelectorAll(cloneSel) ?? []) {
      const copy = src.cloneNode(true);
      if (fromClass) copy.classList.remove(fromClass);
      if (toClass) copy.classList.add(toClass);
      copy.hidden = true;
      copy.setAttribute("data-zoom-scan-clone", "");
      src.parentElement.appendChild(copy);
      n++;
    }
    return n;
  }, { block, cloneSel, fromClass, toClass });
}
if (classStates.length) console.log(`clone-class: ${classClones} state copies scanned`);

const result = await page.evaluate(
  ({ block, includeType, keepWidthSel, keepAllSel, keepAllMedia, keepAllMediaSel, bakeMediaList, bakeTypeSel, bakeTypeMedia, bakeTypeMediaSel, FACTOR, OUT_MARKER }) => {
    const root = document.querySelector(block);
    if (!root) return { error: `block ${block} not found` };
    const scope = `${block}[data-pgs-zoom-baked]`;
    const SCOPE_PREFIX = `html[data-pgs-zoom-free] :is(${scope}, ${scope} *)`;
    const TYPE_PROPS = /^(font-size|line-height|letter-spacing|word-spacing|font)$/;
    const TYPE_VAR = /(type|font|leading|letter|line-height|text-size)/i;
    const TYPE_VARS_USED = new Set(); // filled by the usage pre-pass below (ZOOM-8)
    const WIDTH_VARS_USED = new Set(); // vars feeding widths / grid columns / left-right spacing (ZOOM-8)
    const BOX_VARS = new Set(); // vars used only as a whole padding/margin value (ZOOM-8)
    const BORDER_WIDTH = /^(border(-(top|right|bottom|left|block|inline)(-(start|end))?)?-width|outline-width|column-rule-width)$/;
    const LENGTH = /(-?(?:\d+\.?\d*|\.\d+))(px|rem|vw|vh|dvh|svh|lvh|vmin|vmax)\b/g;
    const PSEUDO_ELEMENT = /(::?(?:before|after|first-line|first-letter|placeholder|selection|marker|backdrop|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)(?:\([^)]*\))?)(.*)$/i;
    const DYNAMIC = /:(hover|focus-visible|focus-within|focus|active|visited|link|target|focus-ring)\b/g;

    const round = (n) => Math.round(n * 10000) / 10000;
    const BREAKPOINT_VAR = /(^--pgs-bp-|breakpoint|-bp-|band)/i;
    // ZOOM-6a: grid column tracks + column gaps are widths too (a hug grid must keep its Figma columns)
    const WIDTH_PROPS = /^(width|min-width|max-width|inline-size|min-inline-size|max-inline-size|flex-basis|grid-template-columns|grid-auto-columns|column-gap)$/;
    // ZOOM-7: keep-width = keep the whole HORIZONTAL axis (owner rule: match the original line breaks).
    // Left/right padding, margin and offsets stay original; top/bottom spacing is still baked x0.9.
    const HORIZONTAL_PROPS = /^(padding|margin)-(left|right|inline|inline-start|inline-end)$|^(left|right|inset-inline|inset-inline-start|inset-inline-end)$/;
    const BOX_SHORTHAND = /^(padding|margin|inset)$/;
    const splitTop = (v) => {
      const out = []; let depth = 0; let cur = "";
      for (const ch of v.trim()) {
        if (ch === "(") depth++;
        if (ch === ")") depth--;
        if (/\s/.test(ch) && depth === 0) { if (cur) out.push(cur); cur = ""; } else cur += ch;
      }
      if (cur) out.push(cur);
      return out;
    };
    const scaleLengths = (prop, value) =>
      value.replace(LENGTH, (match, num, unit) => {
        const n = parseFloat(num);
        if (n === 0) return match;
        if (BORDER_WIDTH.test(prop) && unit === "px" && Math.abs(n) <= 1) return match;
        return `${round(n * FACTOR)}${unit}`;
      });
    const scaleValue = (prop, value, mode = {}) => {
      if (prop.startsWith("--") && BREAKPOINT_VAR.test(prop)) return value; // media queries never zoom
      // ZOOM-9: --keep-all = absolute stages: nothing baked (both axes stay original, like the page at 100%)
      if (mode.keepAll) return value;
      if (mode.keepWidth && WIDTH_PROPS.test(prop)) return value;
      if (mode.keepWidth && HORIZONTAL_PROPS.test(prop)) return value;
      if (mode.keepWidth && prop.startsWith("--") && WIDTH_VARS_USED.has(prop)) return value;
      // ZOOM-8: a var used ONLY as a whole padding/margin value (padding: var(--x)) is split like the shorthand
      if (mode.keepWidth && prop.startsWith("--") && BOX_VARS.has(prop) && !/!important|var\(/.test(value)) {
        const t = splitTop(value);
        if (t.length >= 1 && t.length <= 4) { const [a, b = a, c = a, d = b] = t; return [scaleLengths("padding", a), b, scaleLengths("padding", c), d].join(" "); }
      }
      if (!includeType && !mode.bakeType && (TYPE_PROPS.test(prop) || (prop.startsWith("--") && (TYPE_VAR.test(prop) || TYPE_VARS_USED.has(prop))))) return value;
      if (mode.keepWidth && !/!important|var\(/.test(value)) {
        const t = splitTop(value);
        // box shorthand: top right bottom left — bake only top/bottom
        if (BOX_SHORTHAND.test(prop) && t.length >= 1 && t.length <= 4) {
          const [a, b = a, c = a, d = b] = t;
          return [scaleLengths(prop, a), b, scaleLengths(prop, c), d].join(" ");
        }
        // gap: row column — bake only the row gap
        if (prop === "gap" && t.length >= 1 && t.length <= 2) {
          const [row, col = row] = t;
          return `${scaleLengths(prop, row)} ${col}`;
        }
      }
      return scaleLengths(prop, value);
    };

    const matchesInside = (selector) => {
      const testable = selector.replace(PSEUDO_ELEMENT, "").replace(DYNAMIC, "").trim() || "*";
      try {
        if (root.matches(testable)) return true;
        return !!root.querySelector(testable);
      } catch {
        return false;
      }
    };
    const elsOf = (sel) => {
      if (!sel) return new Set();
      const set = new Set(root.querySelectorAll(sel));
      if (root.matches(sel)) set.add(root);
      return set;
    };
    const keepWidthEls = elsOf(keepWidthSel);
    const bakeTypeEls = elsOf(bakeTypeSel);
    const keepAllEls = elsOf(keepAllSel);
    const keepAllMediaEls = elsOf(keepAllMediaSel);
    const bakeMediaEls = bakeMediaList.map(([, sel]) => elsOf(sel));
    const bakeTypeMediaEls = elsOf(bakeTypeMediaSel);
    const stats0 = { keepWidthEls: keepWidthEls.size, bakeTypeEls: bakeTypeEls.size, keepAllEls: keepAllEls.size, keepAllRules: 0 };
    const modeOf = (selector) => {
      const testable = selector.replace(PSEUDO_ELEMENT, "").replace(DYNAMIC, "").trim() || "*";
      let els = [];
      try { els = [...(root.matches(testable) ? [root] : []), ...root.querySelectorAll(testable)]; } catch { els = []; }
      const all = (set) => els.length > 0 && set.size > 0 && els.every((e) => set.has(e));
      return { keepWidth: all(keepWidthEls), bakeType: all(bakeTypeEls), keepAll: all(keepAllEls), keepAllMedia: all(keepAllMediaEls), bakeMedia: bakeMediaEls.map((set, i) => (all(set) ? i : -1)).filter((i) => i >= 0), bakeTypeMedia: all(bakeTypeMediaEls) };
    };
    const ancestors = [];
    for (let n = root.parentElement; n; n = n.parentElement) ancestors.push(n);
    const matchesAncestor = (selector) => {
      const testable = selector.replace(PSEUDO_ELEMENT, "").replace(DYNAMIC, "").trim();
      try { return ancestors.some((a) => a.matches(testable)); } catch { return false; }
    };

    const scopeSelector = (selector) => {
      const m = selector.match(PSEUDO_ELEMENT);
      const head = m ? selector.slice(0, m.index) : selector;
      const tail = m ? m[1] + m[2] : "";
      return `${SCOPE_PREFIX}:is(${head.trim() || "*"})${tail}`;
    };

    const splitSelectors = (text) => {
      const parts = []; let depth = 0; let cur = "";
      for (const ch of text) {
        if (ch === "(" ) depth++;
        if (ch === ")") depth--;
        if (ch === "," && depth === 0) { parts.push(cur.trim()); cur = ""; } else cur += ch;
      }
      if (cur.trim()) parts.push(cur.trim());
      return parts;
    };

    const stats = { rules: 0, decls: 0, scaled: 0, varsFromAncestors: 0, keepWidthRules: 0, bakeTypeRules: 0, ...stats0, sheets: new Set() };
    const out = [];
    const ancestorVars = new Map();

    // ZOOM-5 fix: a shorthand written with var() (e.g. `padding: var(--x) 0 28px`) expands to longhands
    // that read back EMPTY in CSSOM (pending substitution). Emit the original shorthand once instead.
    const SHORTHAND_OF = [
      [/^border-(top|bottom)-(left|right)-radius$/, "border-radius"],
      [/^border-image-/, "border-image"],
      [/^border-image-/, "border"],
      [/^border-(top|right|bottom|left)-(width|style|color)$/, "border"],
      [/^border-(top|right|bottom|left)-(width|style|color)$/, (p) => p.replace(/-(width|style|color)$/, "")],
      [/^border-(width|style|color)$/, "border"],
      [/^background-/, "background"],
      [/^grid-template-/, "grid-template"],
      [/^grid-(row|column)-(start|end)$/, (p) => p.replace(/-(start|end)$/, "")],
      [/^(padding|margin|inset|outline|font|flex|transition|animation|overflow|text-decoration|list-style|columns|scroll-padding|scroll-margin)-/, (p) => p.match(/^(padding|margin|inset|outline|font|flex|transition|animation|overflow|text-decoration|list-style|columns|scroll-padding|scroll-margin)/)[1]],
      [/^(top|right|bottom|left)$/, "inset"],
      [/^(row-gap|column-gap)$/, "gap"]
    ];
    const shorthandFor = (style, prop) => {
      for (const [re, target] of SHORTHAND_OF) {
        if (!re.test(prop)) continue;
        const name = typeof target === "function" ? target(prop) : target;
        if (name && name !== prop && style.getPropertyValue(name).trim()) return name;
      }
      return null;
    };

    const declsOf = (style, scaleIt, mode = {}) => {
      const lines = [];
      const emittedShorthands = new Set();
      for (let i = 0; i < style.length; i++) {
        let prop = style[i];
        let value = style.getPropertyValue(prop).trim();
        if (!value) {
          const sh = shorthandFor(style, prop);
          if (!sh) { stats.unresolved = (stats.unresolved ?? 0) + 1; (stats.unresolvedProps ??= []).push(prop); continue; } // never emit `prop: ;`
          if (emittedShorthands.has(sh)) continue;
          emittedShorthands.add(sh);
          prop = sh;
          value = style.getPropertyValue(sh).trim();
          stats.shorthands = (stats.shorthands ?? 0) + 1;
        }
        const prio = style.getPropertyPriority(prop);
        const scaled = scaleIt ? scaleValue(prop, value, mode) : value;
        if (scaled !== value) stats.scaled++;
        stats.decls++;
        lines.push(`${prop}: ${scaled}${prio ? " !important" : ""};`);
      }
      return lines;
    };

    // ZOOM-10: CSS nesting (`.parent { & .child {…} }`) — nested rules report a relative selectorText;
    // resolve it against the parent so the scan matches it like any flat rule.
    const resolveNested = (selectorText, parentSel) => {
      if (!parentSel) return selectorText;
      return splitSelectors(selectorText)
        .map((part) => (part.includes("&") ? part.replaceAll("&", `:is(${parentSel})`) : `:is(${parentSel}) ${part}`))
        .join(", ");
    };
    // ZOOM-11: inherited width tokens (e.g. --pgs-premium-mob-opening-w on :root) follow keep-width like local ones
    let rootKeepWidth = false;
    try { rootKeepWidth = Boolean(keepWidthSel) && root.matches(keepWidthSel); } catch { rootKeepWidth = false; }
    const walk = (rules, wrappers, sheetName, parentSel = "") => {
      for (const rawRule of rules) {
        const isNestedDecls = typeof CSSNestedDeclarations !== "undefined" && rawRule instanceof CSSNestedDeclarations;
        const rule = isNestedDecls ? { style: rawRule.style, selectorText: parentSel, cssRules: null, __decls: true } : rawRule;
        if (rule instanceof CSSImportRule) {
          // Cross-origin imports (Google Fonts) are unreadable and hold no layout lengths.
          let imported = null;
          try { imported = rule.styleSheet?.cssRules ?? null; } catch { imported = null; }
          if (imported) walk(imported, wrappers, sheetName);
          continue;
        }
        if (rule instanceof CSSMediaRule) { walk(rule.cssRules, [...wrappers, `@media ${rule.conditionText ?? rule.media.mediaText}`], sheetName, parentSel); continue; }
        if (rule instanceof CSSSupportsRule) { walk(rule.cssRules, [...wrappers, `@supports ${rule.conditionText}`], sheetName, parentSel); continue; }
        if (typeof CSSLayerBlockRule !== "undefined" && rule instanceof CSSLayerBlockRule) { walk(rule.cssRules, wrappers, sheetName, parentSel); continue; }
        if (!rule.__decls && !(rule instanceof CSSStyleRule)) continue;
        if (!rule.selectorText) continue;
        // Never bake the zoom switch / wrapper rules themselves (pgs-owned-50-zoom-free.css).
        if (/data-pgs-zoom-(free|baked)/.test(rule.selectorText)) continue;
        const fullSel = rule.__decls ? parentSel : resolveNested(rule.selectorText, parentSel);
        // nested children are walked right after this rule, in source order
        const nested = !rule.__decls && rule.cssRules?.length ? rule.cssRules : null;
        const selectors = splitSelectors(fullSel);
        const inside = selectors.filter(matchesInside);
        if (inside.length) {
          stats.rules++; stats.sheets.add(sheetName);
          // Group selector parts by switch mode; each group is emitted in this same position.
          const groups = new Map();
          for (const part of inside) {
            const mode = modeOf(part);
            const key = `${mode.keepWidth ? "W" : "-"}${mode.bakeType ? "T" : "-"}${mode.keepAll ? "A" : "-"}${mode.keepAllMedia ? "M" : "-"}${mode.bakeMedia.length ? "B" + mode.bakeMedia.join("") : "-"}${mode.bakeTypeMedia ? "Y" : "-"}`;
            if (!groups.has(key)) groups.set(key, { mode, parts: [] });
            groups.get(key).parts.push(part);
          }
          for (const { mode, parts } of groups.values()) {
            if (mode.keepWidth) stats.keepWidthRules++;
            if (mode.bakeType) stats.bakeTypeRules++;
            if (mode.keepAll) stats.keepAllRules++;
            const body = declsOf(rule.style, true, mode);
            if (!body.length) continue;
            let css = `${parts.map(scopeSelector).join(",\n")} {\n  ${body.join("\n  ")}\n}`;
            for (const w of [...wrappers].reverse()) css = `${w} {\n${css}\n}`;
            out.push(css);
            // keep-all-media: right after the baked copy, an unbaked copy that only applies inside that media
            if (mode.keepAllMedia && !mode.keepAll) {
              stats.keepAllMediaRules = (stats.keepAllMediaRules ?? 0) + 1;
              const raw = declsOf(rule.style, true, { ...mode, keepAll: true });
              let css2 = `${parts.map(scopeSelector).join(",\n")} {\n  ${raw.join("\n  ")}\n}`;
              for (const w of [`@media ${keepAllMedia}`, ...wrappers].reverse()) css2 = `${w} {\n${css2}\n}`;
              out.push(css2);
            }
            if (mode.bakeTypeMedia && !mode.bakeType && !mode.keepAll) {
              stats.bakeTypeMediaRules = (stats.bakeTypeMediaRules ?? 0) + 1;
              const typed = declsOf(rule.style, true, { ...mode, bakeType: true });
              let css4 = `${parts.map(scopeSelector).join(",\n")} {\n  ${typed.join("\n  ")}\n}`;
              for (const w of [`@media ${bakeTypeMedia}`, ...wrappers].reverse()) css4 = `${w} {\n${css4}\n}`;
              out.push(css4);
            }
            for (const bi of mode.keepWidth && !mode.keepAll ? mode.bakeMedia : []) {
              stats.bakeMediaRules = (stats.bakeMediaRules ?? 0) + 1;
              const baked = declsOf(rule.style, true, { ...mode, keepWidth: false });
              let css3 = `${parts.map(scopeSelector).join(",\n")} {\n  ${baked.join("\n  ")}\n}`;
              for (const w of [`@media ${bakeMediaList[bi][0]}`, ...wrappers].reverse()) css3 = `${w} {\n${css3}\n}`;
              out.push(css3);
            }
          }
          if (nested) { stats.nestedParents = (stats.nestedParents ?? 0) + 1; walk(nested, wrappers, sheetName, fullSel); }
          continue;
        }
        // Custom properties defined on ancestors (e.g. :root tokens) are inherited by the block:
        // re-declare them, scaled, on the block root so var() lengths bake too.
        if (selectors.some(matchesAncestor)) {
          for (let i = 0; i < rule.style.length; i++) {
            const prop = rule.style[i];
            if (!prop.startsWith("--")) continue;
            const value = rule.style.getPropertyValue(prop).trim();
            // var() chains resolve where they are declared, so a token like
            // --a: calc(-1 * var(--b)) on :root must be re-declared on the block to pick up a baked --b.
            const hasLength = LENGTH.test(value); LENGTH.lastIndex = 0;
            if (!hasLength && !value.includes("var(")) continue;
            ancestorVars.set(JSON.stringify([wrappers, prop]), { wrappers, prop, value: scaleValue(prop, value, { keepWidth: rootKeepWidth }), raw: value });
          }
        }
        if (nested) { stats.nestedParents = (stats.nestedParents ?? 0) + 1; walk(nested, wrappers, sheetName, fullSel); }
      }
    };

    // ZOOM-8: a custom property is type when it FEEDS type — used (directly or through other vars) in
    // font-size / line-height / letter-spacing / word-spacing / font — whatever its name
    // (Scholarship: --sch-intro-body, --sch-faq-q-lh). D1: those stay real like named type vars.
    {
      const VAR_REF = /var\(\s*(--[\w-]+)/g;
      const defs = new Map(); // --x -> Set of vars its values reference
      const typeSeeds = new Set();
      const widthSeeds = new Set();
      const boxSeeds = new Set();
      const otherUse = new Set();
      const scan = (rules) => {
        for (const rule of rules) {
          if (rule instanceof CSSImportRule) { let r = null; try { r = rule.styleSheet?.cssRules ?? null; } catch { r = null; } if (r) scan(r); continue; }
          if (rule.cssRules && !(rule instanceof CSSStyleRule)) { scan(rule.cssRules); continue; }
          if (!(rule instanceof CSSStyleRule) && !(typeof CSSNestedDeclarations !== "undefined" && rule instanceof CSSNestedDeclarations)) continue;
          // var() shorthands list as empty longhands — read padding / margin / inset themselves too
          const boxShort = ["padding", "margin", "inset"].map((sh) => [sh, rule.style.getPropertyValue(sh)]).filter(([, v]) => v.includes("var("));
          for (const [sh, v] of boxShort) {
            const refs = [...v.matchAll(VAR_REF)].map((m) => m[1]);
            if (/^var\(\s*--[\w-]+\s*\)$/.test(v.trim())) boxSeeds.add(refs[0]); else refs.forEach((r) => otherUse.add(r));
          }
          for (let i = 0; i < rule.style.length; i++) {
            const prop = rule.style[i];
            const value = rule.style.getPropertyValue(prop);
            const refs = [...value.matchAll(VAR_REF)].map((m) => m[1]);
            if (!refs.length) continue;
            if (prop.startsWith("--")) { if (!defs.has(prop)) defs.set(prop, new Set()); refs.forEach((r) => defs.get(prop).add(r)); }
            else if (TYPE_PROPS.test(prop)) refs.forEach((r) => typeSeeds.add(r));
            else if (WIDTH_PROPS.test(prop) || HORIZONTAL_PROPS.test(prop)) refs.forEach((r) => widthSeeds.add(r));
            else if (BOX_SHORTHAND.test(prop) && /^var\(\s*--[\w-]+\s*\)$/.test(value.trim())) boxSeeds.add(refs[0]);
            else refs.forEach((r) => otherUse.add(r));
          }
          if (rule.cssRules?.length) scan(rule.cssRules); // ZOOM-10: nested rules
        }
      };
      for (const sheet of document.styleSheets) { let r; try { r = sheet.cssRules; } catch { continue; } scan(r); }
      const queue = [...typeSeeds];
      while (queue.length) { const v = queue.pop(); if (TYPE_VARS_USED.has(v)) continue; TYPE_VARS_USED.add(v); (defs.get(v) ?? []).forEach((r) => queue.push(r)); }
      const wq = [...widthSeeds];
      while (wq.length) { const v = wq.pop(); if (WIDTH_VARS_USED.has(v)) continue; WIDTH_VARS_USED.add(v); (defs.get(v) ?? []).forEach((r) => wq.push(r)); }
      for (const v of boxSeeds) if (!otherUse.has(v) && !WIDTH_VARS_USED.has(v) && !TYPE_VARS_USED.has(v)) BOX_VARS.add(v);
      stats.boxVars = BOX_VARS.size;
      stats.widthVars = WIDTH_VARS_USED.size;
      stats.widthVarsAlsoVertical = [...WIDTH_VARS_USED].filter((v) => otherUse.has(v)).length;
      stats.typeVarsByUse = [...TYPE_VARS_USED].filter((v) => !TYPE_VAR.test(v)).length;
      stats.typeVarsAlsoLayout = [...TYPE_VARS_USED].filter((v) => otherUse.has(v));
    }

    for (const sheet of document.styleSheets) {
      const name = sheet.href ? new URL(sheet.href).pathname : (sheet.ownerNode?.getAttribute?.("data-vite-dev-id") ?? "(inline)");
      if (name.includes(OUT_MARKER)) continue;
      let rules;
      try { rules = sheet.cssRules; } catch { continue; }
      walk(rules, [], name);
    }

    const varBlocks = [];
    for (const { wrappers, prop, value, raw } of ancestorVars.values()) {
      stats.varsFromAncestors++;
      let css = `html[data-pgs-zoom-free] ${scope} {\n  ${prop}: ${value};\n}`;
      // keep-all stages get the ancestor tokens back at their original value
      if (keepAllSel && value !== raw) css += `\nhtml[data-pgs-zoom-free] ${scope} :is(${keepAllSel}) {\n  ${prop}: ${raw};\n}`;
      if (keepAllMediaSel && value !== raw) css += `\n@media ${keepAllMedia} {\nhtml[data-pgs-zoom-free] ${scope} :is(${keepAllMediaSel}) {\n  ${prop}: ${raw};\n}\n}`;
      for (const w of [...wrappers].reverse()) css = `${w} {\n${css}\n}`;
      varBlocks.push(css);
    }

    return { css: [...varBlocks, ...out].join("\n\n"), stats: { ...stats, sheets: [...stats.sheets] } };
  },
  { block, includeType, keepWidthSel, keepAllSel, keepAllMedia, keepAllMediaSel, bakeMediaList, bakeTypeSel, bakeTypeMedia, bakeTypeMediaSel, FACTOR, OUT_MARKER }
);

await browser.close();
if (result.error) {
  console.error(result.error);
  process.exit(1);
}

const header = `/* GENERATED by scripts/zoom-bake-block.mjs — do not hand-edit; re-run the script instead.
   ZOOM-4 · approach A · block ${block} · source route ${route} · ${new Date().toISOString().slice(0, 10)}
   Applies ONLY on zoom-free routes (html[data-pgs-zoom-free]) to a block marked data-pgs-zoom-baked;
   zoomed routes (live pages) ignore every rule here. Lengths ×${FACTOR}; ${includeType ? "type ALSO baked (proof run)" : "type kept real (D1)"}; ≤1px borders kept (O3).
   ${tabStates.length ? `--tab-states ${tabStates.join(" ; ")} → ${tabClones} panel copies · ` : ""}--keep-width ${keepWidthSel || "(none)"} → ${result.stats.keepWidthEls} el / ${result.stats.keepWidthRules} rules · --bake-type ${bakeTypeSel || "(none)"} → ${result.stats.bakeTypeEls} el / ${result.stats.bakeTypeRules} rules · --keep-all ${keepAllSel || "(none)"} → ${result.stats.keepAllEls} el / ${result.stats.keepAllRules} rules · --keep-all-media ${keepAllMedia ? keepAllMedia + " " + keepAllMediaSel : "(none)"} → ${result.stats.keepAllMediaRules ?? 0} rules · --bake-media ${bakeMedia ? bakeMedia + " " + bakeMediaSel : "(none)"} → ${result.stats.bakeMediaRules ?? 0} rules · --bake-type-media ${bakeTypeMedia ? bakeTypeMedia + " " + bakeTypeMediaSel : "(none)"} → ${result.stats.bakeTypeMediaRules ?? 0} rules
   Rules: ${result.stats.rules} · var() shorthands kept: ${result.stats.shorthands ?? 0} · unresolved: ${result.stats.unresolved ?? 0}${result.stats.unresolvedProps ? " (" + [...new Set(result.stats.unresolvedProps)].join(", ") + ")" : ""} · declarations: ${result.stats.decls} · scaled values: ${result.stats.scaled} · ancestor vars: ${result.stats.varsFromAncestors} · width vars (kept under keep-width): ${result.stats.widthVars ?? 0} (${result.stats.widthVarsAlsoVertical ?? 0} also used elsewhere) · padding/margin vars split: ${result.stats.boxVars ?? 0} · type vars by use: ${result.stats.typeVarsByUse ?? 0}${result.stats.typeVarsAlsoLayout?.length ? " (also used for layout, kept real: " + result.stats.typeVarsAlsoLayout.join(", ") + ")" : ""}
   Sources: ${result.stats.sheets.join(" · ")} */
`;
await writeFile(out, header + "\n" + result.css + "\n");
console.log(header);
