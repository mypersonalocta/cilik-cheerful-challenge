import { describe, expect, it } from "vitest";
import {
  createSessionToken,
  hashPassword,
  verifyPassword,
  verifySessionToken,
} from "./auth.server";

describe("auth.server", () => {
  it("hashes and verifies passwords correctly", () => {
    const hash = hashPassword("rahasia123");
    expect(hash).toContain(":");
    expect(verifyPassword("rahasia123", hash)).toBe(true);
    expect(verifyPassword("salah", hash)).toBe(false);
    expect(verifyPassword("rahasia123", "invalid-format")).toBe(false);
  });

  it("creates and verifies session tokens", () => {
    const now = 1_700_000_000_000;
    const user = { id: "11111111-1111-1111-1111-111111111111", email: "guru@sekolah.id" };
    const token = createSessionToken(user, now);

    expect(verifySessionToken(token, now + 1000)).toEqual(user);
    expect(verifySessionToken(`${token}x`, now + 1000)).toBeNull();
    // Expired after 7 days
    expect(verifySessionToken(token, now + 8 * 24 * 60 * 60 * 1000)).toBeNull();
  });
});
