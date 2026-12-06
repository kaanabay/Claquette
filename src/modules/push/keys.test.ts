import { describe, expect, it } from "vitest";
import { base64UrlToBytes, sameKey } from "./keys";

describe("public key bytes", () => {
  it("decodes base64url without padding", () => {
    expect([...base64UrlToBytes("AQID_-8")]).toEqual([1, 2, 3, 255, 239]);
    expect([...base64UrlToBytes("AQIDBA")]).toEqual([1, 2, 3, 4]);
  });

  it("tells whether a subscription used this key", () => {
    const key = base64UrlToBytes("AQIDBA").buffer;
    expect(sameKey(key, "AQIDBA")).toBe(true);
    expect(sameKey(key, "AQIDBQ")).toBe(false);
    expect(sameKey(key, "AQID")).toBe(false);
    expect(sameKey(null, "AQIDBA")).toBe(false);
  });
});
