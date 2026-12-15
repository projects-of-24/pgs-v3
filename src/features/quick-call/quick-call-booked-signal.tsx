"use client";

import { useEffect } from "react";
import { QUICK_CALL_BOOKED_MESSAGE } from "./quick-call-fields";

/** Tells the popup around this frame (same site only) that the booking is done. */
export function QuickCallBookedSignal() {
  useEffect(() => {
    if (window.parent !== window) window.parent.postMessage({ type: QUICK_CALL_BOOKED_MESSAGE }, window.location.origin);
  }, []);
  return null;
}
