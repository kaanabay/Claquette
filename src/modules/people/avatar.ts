// Profile photos: pure rules, the same on the server and in the browser.

/** The photo is cut square and made this many pixels wide in the browser before upload. */
export const AVATAR_SIZE = 256;
/** The largest upload taken (a 256 px photo is usually 10–40 kB). */
export const MAX_AVATAR_BYTES = 200 * 1024;

export type AvatarType = "image/webp" | "image/jpeg" | "image/png";

const startsWith = (bytes: Uint8Array, at: number, expected: readonly number[]) =>
  bytes.length >= at + expected.length && expected.every((byte, index) => bytes[at + index] === byte);
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

/** What kind of picture the bytes are, by their first bytes (not by what the browser said); null: none we take. */
export function imageTypeOf(bytes: Uint8Array): AvatarType | null {
  if (startsWith(bytes, 0, ascii("RIFF")) && startsWith(bytes, 8, ascii("WEBP"))) return "image/webp";
  if (startsWith(bytes, 0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  return null;
}

/** The photo's address; the version changes with every upload, so browsers keep each one for good. */
export function avatarUrl(userId: string, version: string | null | undefined): string | null {
  return version ? `/api/avatars/${encodeURIComponent(userId)}?v=${encodeURIComponent(version)}` : null;
}

/** The largest centered square of a picture (what a profile photo shows of it). */
export function centerSquare(width: number, height: number): { x: number; y: number; size: number } {
  const size = Math.min(width, height);
  return { x: Math.round((width - size) / 2), y: Math.round((height - size) / 2), size };
}
