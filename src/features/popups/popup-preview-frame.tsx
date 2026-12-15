"use client";

import { useEffect, useMemo, useState } from "react";
import { PgsPopup, type PopupPreview } from "./pgs-popup";
import { CONTENT } from "./popup-contents";
import type { PopupKey } from "./popup-open";
import { withoutContact, withPopupText, type Audience, type PopupWords } from "./popup-text";

/** What the editor at /ops/popups sends into the frame. */
/** `step`: "form" or "done"; Quick Call sends its own screen names (quick-call-preview-frame.tsx). */
export type PopupPreviewMessage = { type: "pgs-popup-preview"; words: PopupWords; step: string };
export const PREVIEW_READY = "pgs-popup-preview-ready";

/** A logged-in student is shown without name, email and phone (their account has them). */
export function PopupPreviewFrame({ popup, audience, initial }: { popup: PopupKey; audience: Audience; initial: PopupWords }) {
  const [words, setWords] = useState(initial);
  const [step, setStep] = useState<PopupPreview["step"]>("form");

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Only the editor on this site may change what the frame shows.
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      const data = event.data as Partial<PopupPreviewMessage> | null;
      if (data?.type !== "pgs-popup-preview" || !data.words || typeof data.words !== "object") return;
      setWords(data.words);
      if (data.step === "form" || data.step === "done") setStep(data.step);
    };
    window.addEventListener("message", onMessage);
    if (window.parent !== window) window.parent.postMessage({ type: PREVIEW_READY }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const content = useMemo(() => {
    const built = withPopupText(CONTENT[popup], words);
    return audience === "anonymous" ? built : withoutContact(built, []);
  }, [popup, audience, words]);
  return <PgsPopup key={popup} content={content} openCount={1} preview={{ step }} />;
}
