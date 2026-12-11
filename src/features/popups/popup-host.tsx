"use client";

import { useEffect, useState } from "react";
import { APPLY_PGS_CONTENT } from "@/features/apply-pgs/apply-pgs-content";
import { FINANCIAL_BLUEPRINT_CONTENT } from "@/features/financial-blueprint/financial-blueprint-content";
import { JOIN_TEAM_CONTENT } from "@/features/join-team/join-team-content";
import { LOAN_CHECK_CONTENT } from "@/features/loan-check/loan-check-content";
import { MEDICAL_FINANCE_CONTENT } from "@/features/medical-finance/medical-finance-content";
import { PARTNERSHIP_CONTENT } from "@/features/partnership/partnership-content";
import { ROTATION_DOCUMENTS_CONTENT } from "@/features/rotation-documents/rotation-documents-content";
import { ROTATION_ENQUIRY_CONTENT } from "@/features/rotation-enquiry/rotation-enquiry-content";
import { SCHOLARSHIP_CONTENT } from "@/features/scholarship-popup/scholarship-popup-content";
import type { PopupContent } from "./popup-content";
import { PgsPopup } from "./pgs-popup";
import { POPUP_OPEN_EVENT, type PopupKey } from "./popup-open";

/**
 * To add a popup: its key in popup-open.ts, its content file here, its option lists in
 * popup-registry.ts, and its form in src/lib/popup-leads-server.ts plus an API route.
 */
const CONTENT: Record<PopupKey, PopupContent> = {
  "join-team": JOIN_TEAM_CONTENT,
  "loan-check": LOAN_CHECK_CONTENT,
  "apply-pgs": APPLY_PGS_CONTENT,
  scholarship: SCHOLARSHIP_CONTENT,
  "medical-finance": MEDICAL_FINANCE_CONTENT,
  "financial-blueprint": FINANCIAL_BLUEPRINT_CONTENT,
  partnership: PARTNERSHIP_CONTENT,
  "rotation-enquiry": ROTATION_ENQUIRY_CONTENT,
  "rotation-documents": ROTATION_DOCUMENTS_CONTENT
};

/** Mounted once in the root layout. One popup on the page; the button that opens it decides the content. */
export function PopupHost() {
  const [request, setRequest] = useState<{ key: PopupKey; count: number } | null>(null);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const key = (event as CustomEvent<string>).detail;
      if (Object.hasOwn(CONTENT, key)) setRequest((current) => ({ key: key as PopupKey, count: (current?.count ?? 0) + 1 }));
    };
    window.addEventListener(POPUP_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(POPUP_OPEN_EVENT, onOpen);
  }, []);

  return request ? <PgsPopup key={request.key} content={CONTENT[request.key]} openCount={request.count} /> : null;
}
