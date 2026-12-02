import "server-only";
import { promises as dns } from "node:dns";

/**
 * Does the email's domain exist and accept mail? MX first, then A/AAAA (RFC 5321
 * implicit MX). Only a definite "no such domain / no records" answer returns false;
 * timeouts and resolver failures return true so a DNS hiccup never blocks a real person.
 */
export async function emailDomainAcceptsMail(email: string, timeoutMs = 3_000): Promise<boolean> {
  const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase();
  if (!domain) return false;

  const definitelyMissing = (error: unknown) => {
    const code = (error as { code?: string } | null)?.code;
    return code === "ENOTFOUND" || code === "ENODATA" || code === "NXDOMAIN";
  };

  const lookup = async (): Promise<boolean> => {
    try {
      const mx = await dns.resolveMx(domain);
      if (mx.some((record) => record.exchange && record.exchange !== ".")) return true;
    } catch (error) {
      if (!definitelyMissing(error)) return true;
    }
    for (const resolve of [(d: string) => dns.resolve4(d), (d: string) => dns.resolve6(d)]) {
      try {
        if ((await resolve(domain)).length) return true;
      } catch (error) {
        if (!definitelyMissing(error)) return true;
      }
    }
    return false;
  };

  const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(true), timeoutMs));
  return Promise.race([lookup(), timeout]);
}
