import { afterEach, describe, expect, it, vi } from "vitest";
import { canSimulateScan } from "./live-server";

const PREVIEW = "abcdefghijklmnopqrst";
const OTHER = "zyxwvutsrqponmlkjihg";

function env(vars: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(vars)) vi.stubEnv(key, value as string);
}

describe("canSimulateScan (lab stand-in for the virus scanner)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("allows local dev against a localhost Supabase", () => {
    env({ NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321", VERCEL_ENV: undefined });
    expect(canSimulateScan()).toBe(true);
  });

  it("allows a Vercel preview wired to the named Loopboard preview project", () => {
    env({ NODE_ENV: "production", VERCEL_ENV: "preview", PGS_LOOPBOARD_PREVIEW_REF: PREVIEW, NEXT_PUBLIC_SUPABASE_URL: `https://${PREVIEW}.supabase.co` });
    expect(canSimulateScan()).toBe(true);
  });

  it("never on production, even with the preview ref set", () => {
    env({ NODE_ENV: "production", VERCEL_ENV: "production", PGS_LOOPBOARD_PREVIEW_REF: PREVIEW, NEXT_PUBLIC_SUPABASE_URL: `https://${PREVIEW}.supabase.co` });
    expect(canSimulateScan()).toBe(false);
  });

  it("never on a preview that points at another Supabase project", () => {
    env({ NODE_ENV: "production", VERCEL_ENV: "preview", PGS_LOOPBOARD_PREVIEW_REF: PREVIEW, NEXT_PUBLIC_SUPABASE_URL: `https://${OTHER}.supabase.co` });
    expect(canSimulateScan()).toBe(false);
  });

  it("never when the preview ref is not set", () => {
    env({ NODE_ENV: "production", VERCEL_ENV: "preview", PGS_LOOPBOARD_PREVIEW_REF: undefined, NEXT_PUBLIC_SUPABASE_URL: `https://${PREVIEW}.supabase.co` });
    expect(canSimulateScan()).toBe(false);
  });

  it("never in a production build against localhost", () => {
    env({ NODE_ENV: "production", VERCEL_ENV: undefined, NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" });
    expect(canSimulateScan()).toBe(false);
  });
});
