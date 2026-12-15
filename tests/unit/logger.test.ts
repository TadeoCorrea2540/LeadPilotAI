import { describe, expect, it } from "vitest";
import { redact, REDACTED } from "@/lib/logger";

describe("logger redaction", () => {
  it("redacts secret-looking keys at any depth", () => {
    expect(
      redact({
        password: "hunter22",
        nested: { apiKey: "x", authorization: "y", ok: 1 },
        list: [{ token: "t" }],
      }),
    ).toEqual({
      password: REDACTED,
      nested: { apiKey: REDACTED, authorization: REDACTED, ok: 1 },
      list: [{ token: REDACTED }],
    });
  });

  it("redacts secret-looking values inside strings", () => {
    const out = redact({
      message: "failed with sk-ant-FAKE-abcdefghijklmnop and Bearer abc.def.ghijklmnop",
      key: "sb_secret_FAKEFAKEFAKEFAKE0000",
      jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk",
    }) as Record<string, string>;
    expect(out.message).not.toContain("sk-ant-");
    expect(out.message).not.toContain("abc.def");
    expect(out.key).toBe(REDACTED);
    expect(out.jwt).toBe(REDACTED);
  });

  it("keeps ordinary values", () => {
    expect(redact({ code: "weak_password", status: 422 })).toEqual({
      code: "weak_password",
      status: 422,
    });
  });
});
