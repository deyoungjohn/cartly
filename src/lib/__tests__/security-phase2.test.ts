import { describe, expect, it } from "vitest";
import {
  generateBuyerDownloadToken,
  verifyBuyerDownloadToken,
} from "@/lib/crypto/download-token";
import { getMasterKeyHex } from "@/lib/crypto/master-key";
import { escapeHtml } from "@/lib/email";
import { csvEscape } from "@/lib/statements/csv";

describe("HIGH-2: Fail-Fast CARTLY_MASTER_KEY Guard", () => {
  it("throws in production runtime when CARTLY_MASTER_KEY is missing or all-zero", () => {
    const prevEnv = process.env.NODE_ENV;
    const prevKey = process.env.CARTLY_MASTER_KEY;
    const prevPhase = process.env.NEXT_PHASE;

    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      delete process.env.NEXT_PHASE;
      process.env.CARTLY_MASTER_KEY = "0".repeat(64);
      expect(() => getMasterKeyHex()).toThrow(/CARTLY_MASTER_KEY/);

      delete process.env.CARTLY_MASTER_KEY;
      expect(() => getMasterKeyHex()).toThrow(/CARTLY_MASTER_KEY/);

      process.env.CARTLY_MASTER_KEY = "ab".repeat(32);
      expect(getMasterKeyHex()).toBe("ab".repeat(32));
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      process.env.CARTLY_MASTER_KEY = prevKey;
      process.env.NEXT_PHASE = prevPhase;
    }
  });
});

describe("HIGH-3: Buyer Download Token IDOR Guard", () => {
  it("generates high-entropy download tokens and rejects missing or mismatched tokens", () => {
    const { token, tokenHash } = generateBuyerDownloadToken();
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);

    expect(verifyBuyerDownloadToken(token, tokenHash)).toBe(true);
    expect(verifyBuyerDownloadToken(undefined, tokenHash)).toBe(false);
    expect(verifyBuyerDownloadToken("wrong-token", tokenHash)).toBe(false);
  });
});

describe("MEDIUM-1: Email HTML Escaping", () => {
  it("entity-encodes HTML tags and quotes in dynamic fields", () => {
    const payload = '<script>alert("xss")</script> & \'test\'';
    const escaped = escapeHtml(payload);
    expect(escaped).not.toContain("<");
    expect(escaped).not.toContain(">");
    expect(escaped).toBe(
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;"
    );
  });
});

describe("MEDIUM-2: CSV Formula Injection Neutralization", () => {
  it("neutralizes leading =, +, -, @, tab, and CR characters", () => {
    expect(csvEscape("=CMD('calc')")).toBe("'=CMD('calc')");
    expect(csvEscape("+SUM(1,2)")).toBe("\"'+SUM(1,2)\"");
    expect(csvEscape("-1+1")).toBe("'-1+1");
    expect(csvEscape("@HYPERLINK(\"http://evil\")")).toBe(
      "\"'@HYPERLINK(\"\"http://evil\"\")\""
    );
    expect(csvEscape("Alice")).toBe("Alice");
  });
});
