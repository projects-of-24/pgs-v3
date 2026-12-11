/**
 * Family A body — anon + standard (same structure).
 * OWNER LOCKED — do not reopen A1–A4 unless owner unlocks Family A.
 * A1 hero + A2 Resource List + A3 Additional + A4 media.
 * Desktop `18375:11615` · Mobile `217:4374`.
 * Premium = separate Family B shell — do not mix CMS shapes.
 */
import { UploadYourDocsAdditional } from "./upload-your-docs-additional";
import { UploadYourDocsHero } from "./upload-your-docs-hero";
import { UploadYourDocsMedia } from "./upload-your-docs-media";
import { UploadYourDocsTableStub } from "./upload-your-docs-table-stub";
import "./upload-your-docs-preview.css";
/* ZOOM-18 (2026-12-03): generated ×0.9 bake — only active on zoom-free routes (docs/ZOOM-REMOVAL-PLAN.md) */
import "./upload-your-docs-zoom-baked.css";
/* iPad (601–1366) — same pass as Premium (owner 2026-12-11: Family A = Premium + lock overlay); docs/UPLOAD-YOUR-DOCS-IPAD.md */
import "./upload-your-docs-premium-ipad.css";

export function UploadYourDocsPreviewShell() {
  return (
    <div
      className="uyd-preview-shell"
      data-pgs-module="upload-your-docs-preview"
      data-pgs-zoom-baked=""
      data-docs-family="locked"
      data-family-lock="owner-qc-passed"
      data-figma-desktop-locked="18375:11615"
      data-figma-mobile-locked="217:4374"
      data-shell-gate="p0"
      data-block-gate="family-a-locked"
      data-pgs-ipad-lab=""
    >
      <div className="uyd-preview-shell__body">
        <UploadYourDocsHero locked />
        <UploadYourDocsTableStub locked />
        <UploadYourDocsAdditional locked />
        <UploadYourDocsMedia />
      </div>
    </div>
  );
}
