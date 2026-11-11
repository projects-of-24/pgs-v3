import type { Metadata } from "next";
import { headers } from "next/headers";
import Script from "next/script";
import type { ReactNode } from "react";
import { DocumentProfileGuard } from "@/components/document-profile-guard";
import { StudentSidebarStateProvider } from "@/components/student-sidebar-state-provider";
import { documentProfile } from "@/lib/document-profile";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "#PGS", template: "%s | #PGS" },
  description: "PurpleGuide parity-proof migration"
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const pathname = (await headers()).get("x-pathname") ?? "";
  /** Route list + CSS/script rules live in src/lib/document-profile.ts (ZOOM-1, shared with the client guard). */
  const { isPreviewLab, isWorkspaceSurface, isOwnedSplitRoute, isZoomFree, skipLegacyChromeScripts, key: documentProfileKey } =
    documentProfile(pathname);

  return (
    <html
      lang="en"
      className="no-js"
      data-pgs-doc={documentProfileKey}
      data-pgs-zoom-free={isZoomFree ? "" : undefined}
    >
      <head>
        <link rel="icon" href="/favicon.png" />
        {/* V-1: Bootstrap + icon font only where string chrome still lives. */}
        {!isOwnedSplitRoute ? (
          <link rel="stylesheet" href="/assets/css/vendors.min.css" />
        ) : null}
        {!isOwnedSplitRoute ? (
          <link rel="stylesheet" href="/assets/css/icon.min.css" />
        ) : null}
        {isOwnedSplitRoute ? (
          <link rel="stylesheet" href="/preview/owned-split" />
        ) : (
          <>
            <link rel="stylesheet" href="/assets/css/style.css" />
            <link rel="stylesheet" href="/assets/css/responsive.css" />
          </>
        )}
      </head>
        <body
          data-mobile-nav-style="classic"
          className="custom-cursor"
          data-pgs-preview={isPreviewLab ? "1" : undefined}
          data-pgs-workspace={isWorkspaceSurface ? "1" : undefined}
        >
        <StudentSidebarStateProvider>{children}</StudentSidebarStateProvider>
        <DocumentProfileGuard />
        {!skipLegacyChromeScripts ? (
          <>
            <Script src="/assets/js/jquery.js" strategy="beforeInteractive" />
            <Script src="/assets/js/vendors.min.js" strategy="afterInteractive" />
            {/* Stub only when main.js loads — preview labs + workspace skip */}
            <Script src="/assets/js/pgs-anime-stub.js" strategy="beforeInteractive" />
            <Script src="/assets/js/main.js" strategy="afterInteractive" />
            <Script src="/assets/js/pgs-autocomplete.js" strategy="lazyOnload" />
          </>
        ) : null}
      </body>
    </html>
  );
}
