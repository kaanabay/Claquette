import { describe, expect, it } from "vitest";
import { avatarUrl, centerSquare, imageTypeOf } from "./avatar";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((part) => (typeof part === "string" ? [...part].map((char) => char.charCodeAt(0)) : part)));

describe("imageTypeOf", () => {
  it("knows WebP, JPEG and PNG by their first bytes", () => {
    expect(imageTypeOf(bytes("RIFF", [1, 2, 3, 4], "WEBPVP8 "))).toBe("image/webp");
    expect(imageTypeOf(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(imageTypeOf(bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
  });

  it("refuses anything else, whatever it is called", () => {
    expect(imageTypeOf(bytes("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(imageTypeOf(bytes("GIF89a"))).toBeNull();
    expect(imageTypeOf(bytes("RIFF"))).toBeNull();
    expect(imageTypeOf(new Uint8Array())).toBeNull();
  });
});

describe("avatarUrl", () => {
  it("links the current version, or nothing without a photo", () => {
    expect(avatarUrl("u1", "lq3x9k")).toBe("/api/avatars/u1?v=lq3x9k");
    expect(avatarUrl("u1", null)).toBeNull();
  });
});

describe("centerSquare", () => {
  it("cuts the middle of a wide or tall picture", () => {
    expect(centerSquare(400, 300)).toEqual({ x: 50, y: 0, size: 300 });
    expect(centerSquare(300, 500)).toEqual({ x: 0, y: 100, size: 300 });
    expect(centerSquare(256, 256)).toEqual({ x: 0, y: 0, size: 256 });
  });
});
