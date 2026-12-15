import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { seal, unseal } = await import("./secret");

describe("sealed tokens", () => {
  beforeEach(() => vi.stubEnv("CONNECTIONS_KEY", "test-key-one"));
  afterEach(() => vi.unstubAllEnvs());

  it("open with the same key, and show nothing of the value", () => {
    const sealed = seal('{"access":"abc123"}');
    expect(sealed.startsWith("v1.")).toBe(true);
    expect(sealed).not.toContain("abc123");
    expect(seal('{"access":"abc123"}')).not.toBe(sealed);
    expect(unseal(sealed)).toBe('{"access":"abc123"}');
  });

  it("don't open with another key, or when damaged", () => {
    const sealed = seal("value");
    vi.stubEnv("CONNECTIONS_KEY", "test-key-two");
    expect(unseal(sealed)).toBeNull();
    vi.stubEnv("CONNECTIONS_KEY", "test-key-one");
    expect(unseal(`${sealed.slice(0, -2)}AA`)).toBeNull();
    expect(unseal("plain")).toBeNull();
  });
});
