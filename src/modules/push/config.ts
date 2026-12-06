import "server-only";
import { pickVapidSubject } from "./domain";

export type PushConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
  /** Hosts that stand in for a push service in local tests ("localhost:3124"); empty on Vercel. */
  extraHosts: string[];
};

/**
 * Phone notifications are on when the server has a VAPID key pair (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
 * without one the account page says they aren't set up and nothing is sent.
 */
export function pushConfig(): PushConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const subject = pickVapidSubject([process.env.VAPID_SUBJECT, process.env.BETTER_AUTH_URL, production ? `https://${production}` : null]);
  if (!subject) return null;
  const extraHosts = process.env.VERCEL
    ? []
    : (process.env.PUSH_TEST_HOSTS ?? "")
        .split(",")
        .map((host) => host.trim())
        .filter(Boolean);
  return { publicKey, privateKey, subject, extraHosts };
}
