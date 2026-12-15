"use client";

import { useEffect, useMemo, useState } from "react";
import { PREVIEW_READY } from "@/features/popups/popup-preview-frame";
import type { Audience, PopupWords } from "@/features/popups/popup-text";
import { quickCallWords } from "@/features/popups/quick-call-text";
import { QuickCallPopup, type QuickCallScreen } from "./quick-call-popup";

const SCREENS: readonly QuickCallScreen[] = ["form", "ready", "premium", "calendar", "booked"];

/** The Quick Call popup inside the Super Admin editor's frame (/ops/popups/quick-call). Never sends, never closes. */
export function QuickCallPreviewFrame({ audience, initial }: { audience: Audience; initial: PopupWords }) {
  const [words, setWords] = useState(initial);
  const [screen, setScreen] = useState<QuickCallScreen>(audience === "premium" ? "premium" : audience === "standard" ? "ready" : "form");

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // Only the editor on this site may change what the frame shows.
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      const data = event.data as { type?: string; words?: PopupWords; step?: string } | null;
      if (data?.type !== "pgs-popup-preview" || !data.words || typeof data.words !== "object") return;
      setWords(data.words);
      if (SCREENS.includes(data.step as QuickCallScreen)) setScreen(data.step as QuickCallScreen);
    };
    window.addEventListener("message", onMessage);
    if (window.parent !== window) window.parent.postMessage({ type: PREVIEW_READY }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const setup = useMemo(() => ({
    audience,
    words: quickCallWords(audience, words),
    account: audience === "standard" ? { name: "Asha Rao", email: "asha@example.com", phone: "+91 98765 43210" } : undefined
  }), [audience, words]);
  return <QuickCallPopup setup={setup} openCount={1} preview={{ screen }} />;
}
