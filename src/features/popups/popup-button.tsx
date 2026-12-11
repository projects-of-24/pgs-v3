"use client";

import type { ReactNode } from "react";
import { openPopup, type PopupKey } from "./popup-open";

/** A button that opens a website popup, for use inside server components. */
export function PopupButton({ popup, className, children }: { popup: PopupKey; className?: string; children: ReactNode }) {
  return (
    <button type="button" className={className} aria-haspopup="dialog" onClick={() => openPopup(popup)}>
      {children}
    </button>
  );
}
