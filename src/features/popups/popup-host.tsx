"use client";

import { useEffect, useState } from "react";
import { fetchQuickCallSetup, QuickCallPopup, type QuickCallSetup } from "@/features/quick-call/quick-call-popup";
import type { PopupContent } from "./popup-content";
import { CONTENT } from "./popup-contents";
import { PgsPopup } from "./pgs-popup";
import { POPUP_OPEN_EVENT, type PopupKey } from "./popup-open";
import { withPopupText } from "./popup-text";
import { fetchPopupContent } from "./popup-text-client";
import { isQuickCall } from "./quick-call-text";

/** The saved words; Figma's words if they do not arrive. */
async function contentFor(key: PopupKey): Promise<PopupContent> {
  return (await fetchPopupContent(key)) ?? withPopupText(CONTENT[key], null);
}

type Request = { kind: "form"; content: PopupContent; count: number } | { kind: "quick-call"; setup: QuickCallSetup; count: number };

/** Mounted once in the root layout. One popup on the page; the button that opens it decides the content. */
export function PopupHost() {
  const [request, setRequest] = useState<Request | null>(null);

  useEffect(() => {
    let latest = 0;
    const onOpen = async (event: Event) => {
      const key = (event as CustomEvent<string>).detail;
      const quickCall = isQuickCall(key);
      if (!quickCall && !Object.hasOwn(CONTENT, key)) return;
      const ticket = ++latest;
      const next = quickCall
        ? { kind: "quick-call" as const, setup: await fetchQuickCallSetup() }
        : { kind: "form" as const, content: await contentFor(key as PopupKey) };
      // Two quick clicks on different buttons: the last one wins.
      if (ticket === latest) setRequest((current) => ({ ...next, count: (current?.count ?? 0) + 1 }));
    };
    window.addEventListener(POPUP_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(POPUP_OPEN_EVENT, onOpen);
  }, []);

  if (!request) return null;
  if (request.kind === "quick-call") {
    // A visitor who logs in or out between opens, or whose call the server now knows of, starts on the right screen.
    return <QuickCallPopup key={`quick-call-${request.setup.audience}-${request.setup.booked?.startTime ?? ""}`} setup={request.setup} openCount={request.count} />;
  }
  return <PgsPopup key={request.content.key} content={request.content} openCount={request.count} />;
}
