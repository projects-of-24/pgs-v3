import type { Metadata } from "next";
import { headers } from "next/headers";
import Script from "next/script";
import type { ReactNode } from "react";
import { DocumentProfileGuard } from "@/components/document-profile-guard";
import { StudentSidebarStateProvider } from "@/components/student-sidebar-state-provider";
import { documentProfile } from "@/lib/document-profile";
import { ORGANIZATION, PUBLIC_SITE_ORIGIN, SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE, SITE_TITLE } from "@/lib/public-site";
import "./globals.css";

export const metadata: Metadata = {
  /* SEO-1: absolute og:url / canonical on every page (was relative "/finance"). */
  metadataBase: new URL(PUBLIC_SITE_ORIGIN),
  title: { default: SITE_TITLE, template: "%s | #PGS" },
  /* SEO-2: was "PurpleGuide parity-proof migration". */
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: { siteName: SITE_NAME, type: "website", locale: "en_IN" }
};

/**
 * SEO-1/SEO-2: Organization + WebSite structured data (search engines + AI answers).
 * Facts = what the live site already shows (name, logo, footer emails, Support Hub phone) + owner's description.
 * sameAs (Instagram etc.) stays empty until the owner supplies the links — never invent.
 */
const SITE_JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "EducationalOrganization",
      "@id": `${PUBLIC_SITE_ORIGIN}/#organization`,
      name: SITE_NAME,
      alternateName: ["#PGS", "#purpleGuide.study"],
      url: `${PUBLIC_SITE_ORIGIN}/`,
      logo: `${PUBLIC_SITE_ORIGIN}${ORGANIZATION.logoPath}`,
      slogan: SITE_TAGLINE,
      description: SITE_DESCRIPTION,
      email: ORGANIZATION.emails[0],
      contactPoint: [
        {
          "@type": "ContactPoint",
          contactType: "general enquiries",
          email: ORGANIZATION.emails[0],
          telephone: ORGANIZATION.telephone,
          availableLanguage: ["English"]
        },
        { "@type": "ContactPoint", contactType: "general enquiries", email: ORGANIZATION.emails[1] }
      ],
      ...(ORGANIZATION.sameAs.length ? { sameAs: ORGANIZATION.sameAs } : {})
    },
    {
      "@type": "WebSite",
      "@id": `${PUBLIC_SITE_ORIGIN}/#website`,
      name: SITE_NAME,
      url: `${PUBLIC_SITE_ORIGIN}/`,
      description: SITE_DESCRIPTION,
      inLanguage: "en",
      publisher: { "@id": `${PUBLIC_SITE_ORIGIN}/#organization` }
    }
  ]
}).replace(/</g, "\\u003c");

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
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: SITE_JSON_LD }} />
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
