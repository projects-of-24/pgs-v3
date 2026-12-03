import { describe, expect, it } from "vitest";
import { isPublicIndexHost, PUBLIC_SITE_ORIGIN, ROBOTS_DISALLOW, SITEMAP_ROUTES } from "./public-site";

describe("public site SEO rules (SEO-1)", () => {
  it("indexes only the production public hosts", () => {
    expect(isPublicIndexHost("www.purpleguide.study")).toBe(true);
    expect(isPublicIndexHost("purpleguide.study")).toBe(true);
    expect(isPublicIndexHost("WWW.PurpleGuide.study:443")).toBe(true);
    for (const host of ["studio.purpleguide.study", "workspace.purpleguide.study", "pgs-v3-eternity.vercel.app", "localhost:7100", "", null]) {
      expect(isPublicIndexHost(host)).toBe(false);
    }
  });

  it("canonical origin is https www", () => {
    expect(PUBLIC_SITE_ORIGIN).toBe("https://www.purpleguide.study");
  });

  it("never lists a private or lab path in the sitemap", () => {
    for (const route of SITEMAP_ROUTES as readonly string[]) {
      for (const blocked of ROBOTS_DISALLOW as readonly string[]) {
        expect(route === blocked || route.startsWith(`${blocked}/`)).toBe(false);
      }
    }
  });

  it("blocks every student / staff / lab surface", () => {
    for (const path of ["/student", "/dashboard", "/feed_track_progress", "/upload_your_doc", "/preview", "/admin", "/ops", "/studio", "/workspace", "/api"]) {
      expect(ROBOTS_DISALLOW).toContain(path);
    }
  });
});
