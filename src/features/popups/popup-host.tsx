"use client";

import { useEffect, useState } from "react";
import type { PopupContent } from "./popup-content";
import { CONTENT } from "./popup-contents";
import { PgsPopup } from "./pgs-popup";
import { POPUP_OPEN_EVENT, type PopupKey } from "./popup-open";
import { withPopupText } from "./popup-text";
import { fetchPopupContent } from "./popup-text-client";

/** The saved words; Figma's words if they do not arrive. */
async function contentFor(key: PopupKey): Promise<PopupContent> {
  return (await fetchPopupContent(key)) ?? withPopupText(CONTENT[key], null);
}

/** Mounted once in the root layout. One popup on the page; the button that opens it decides the content. */
export function PopupHost() {
  const [request, setRequest] = useState<{ content: PopupContent; count: number } | null>(null);

  useEffect(() => {
    let latest = 0;
    const onOpen = async (event: Event) => {
      const key = (event as CustomEvent<string>).detail;
      if (!Object.hasOwn(CONTENT, key)) return;
      const ticket = ++latest;
      const content = await contentFor(key as PopupKey);
      // Two quick clicks on different buttons: the last one wins.
      if (ticket === latest) setRequest((current) => ({ content, count: (current?.count ?? 0) + 1 }));
    };
    window.addEventListener(POPUP_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(POPUP_OPEN_EVENT, onOpen);
  }, []);

  return request ? <PgsPopup key={request.content.key} content={request.content} openCount={request.count} /> : null;
}
