import { createHash, randomBytes } from "node:crypto";

// PKCE (RFC 7636), how Trakt signs people in to apps: a one-time verifier stays with Claquette, Trakt's page
// gets only its hash (the challenge), and the code Trakt sends back turns into tokens only with the verifier.
// No client secret is involved.

const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;

/** A new verifier: 64 characters of [A-Za-z0-9-_] (43 to 128 are allowed). */
export const newVerifier = (): string => randomBytes(48).toString("base64url");

/** Whether a value can be a verifier (as it comes back from the cookie). */
export const isVerifier = (value: string): boolean => VERIFIER.test(value);

/** The challenge for a verifier (S256): its SHA-256, base64url without padding. */
export const challengeOf = (verifier: string): string => createHash("sha256").update(verifier, "ascii").digest("base64url");
