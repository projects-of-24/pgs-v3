import type { PopupContent } from "./popup-content";
import { CONTENT } from "./popup-contents";
import type { PopupKey } from "./popup-open";
import { hasPopupText, withPopupText } from "./popup-text";

/** The words a Super Admin saved (popup-text.ts), or null if they do not arrive within 3 seconds. */
export async function fetchPopupContent(key: PopupKey): Promise<PopupContent | null> {
  if (!hasPopupText(key)) return CONTENT[key];
  try {
    const response = await fetch(`/api/popups/text/${key}`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
    return response.ok ? withPopupText(CONTENT[key], await response.json()) : null;
  } catch {
    return null;
  }
}
