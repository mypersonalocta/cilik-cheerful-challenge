import { describe, expect, it } from "vitest";
import { createJwtToken, verifyJwtToken } from "@/server/pg-engine.server";

describe("pg-engine JWT auth", () => {
  it("creates and verifies 3-part HS256 JWT tokens", () => {
    const now = 1_700_000_000_000;
    const user = {
      id: "11111111-1111-1111-1111-111111111111",
      email: "guru@sekolah.id",
      user_metadata: { full_name: "Guru SD", role: "guru" },
    };
    const token = createJwtToken(user, now);
    expect(token.split(".")).toHaveLength(3);

    const verified = verifyJwtToken(token, now + 1000);
    expect(verified?.user.id).toBe(user.id);
    expect(verified?.user.email).toBe(user.email);
    expect(verifyJwtToken(`${token}x`, now + 1000)).toBeNull();
    expect(verifyJwtToken(token, now + 8 * 24 * 60 * 60 * 1000)).toBeNull();
  });
});
