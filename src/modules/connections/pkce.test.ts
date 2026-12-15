import { describe, expect, it } from "vitest";
import { challengeOf, isVerifier, newVerifier } from "./pkce";

describe("PKCE", () => {
  it("hashes a verifier as RFC 7636 does", () => {
    // The RFC's own example (appendix B).
    expect(challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("makes verifiers the RFC allows, a new one each time", () => {
    const one = newVerifier();
    expect(one).toHaveLength(64);
    expect(isVerifier(one)).toBe(true);
    expect(newVerifier()).not.toBe(one);
    expect(challengeOf(one)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("refuses what can't be a verifier", () => {
    expect(isVerifier("short")).toBe(false);
    expect(isVerifier("a".repeat(129))).toBe(false);
    expect(isVerifier(`${"a".repeat(42)}=`)).toBe(false);
    expect(isVerifier("a".repeat(43))).toBe(true);
  });
});
