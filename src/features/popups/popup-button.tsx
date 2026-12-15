"use client";

import type { ReactNode } from "react";
import { openPopup, type OpenablePopup } from "./popup-open";

/** A button that opens a website popup, for use inside server components. */
export function PopupButton({ popup, className, children }: { popup: OpenablePopup; className?: string; children: ReactNode }) {
  return (
    <button type="button" className={className} aria-haspopup="dialog" onClick={() => openPopup(popup)}>
      {children}
    </button>
  );
}
