import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// A connection's tokens are kept encrypted (AES-256-GCM): the database alone doesn't give access to anyone's
// Trakt. The key comes from CONNECTIONS_KEY, else from BETTER_AUTH_SECRET; changing it only means people
// connect again.

function key(): Buffer {
  const secret = process.env.CONNECTIONS_KEY || process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("CONNECTIONS_KEY or BETTER_AUTH_SECRET is needed to keep connection tokens.");
  return createHash("sha256").update(`claquette:connections:${secret}`).digest();
}

/** "v1.<iv>.<tag>.<data>", each base64url. */
export function seal(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data].map((part) => (typeof part === "string" ? part : part.toString("base64url"))).join(".");
}

/** The sealed value, or null when it can't be opened (another key, a damaged value). */
export function unseal(sealed: string): string | null {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
