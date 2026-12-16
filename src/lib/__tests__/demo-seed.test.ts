import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildSingleProductKeyBackupText,
  exportMerchantKeyBackupJson,
  importMerchantKeyBackupJson,
  parseLinkKeyFromHash,
  unlockDigitalDelivery,
} from "@/lib/crypto/browser";
import { wrapFekForOrder } from "@/lib/crypto/envelope";
import {
  buildDemoZeroKnowledgeDigitalPayload,
  DEMO_DIGITAL_E2EE_LINK_KEY,
  DEMO_DIGITAL_SPEC,
  DEMO_STABLECOIN_SPEC,
} from "@/lib/demo-seed";
import {
  decimalPriceToMinorUnits,
  slugIncludesProductName,
} from "@/lib/slug";

describe("Demo store seed specifications & Zero-Knowledge E2EE", () => {
  it("uses product-name slugs for both demo products", () => {
    expect(
      slugIncludesProductName(DEMO_DIGITAL_SPEC.slug, DEMO_DIGITAL_SPEC.title)
    ).toBe(true);
    expect(
      slugIncludesProductName(DEMO_STABLECOIN_SPEC.slug, DEMO_STABLECOIN_SPEC.title)
    ).toBe(true);
  });

  it("defines valid positive CKB and CUSD prices for live testnet demo", () => {
    expect(DEMO_DIGITAL_SPEC.asset).toBe("CKB");
    expect(DEMO_STABLECOIN_SPEC.asset).toBe("CUSD");
    expect(
      BigInt(
        decimalPriceToMinorUnits(
          DEMO_DIGITAL_SPEC.priceDisplay,
          DEMO_DIGITAL_SPEC.asset
        )
      )
    ).toBeGreaterThan(BigInt(0));
    expect(DEMO_STABLECOIN_SPEC.e2eeClientEncrypted).toBe(true);
  });

  it("encrypts SEA Fintech UI Kit with true v2 2-of-2 Zero-Knowledge E2EE", async () => {
    expect(DEMO_DIGITAL_SPEC.e2eeClientEncrypted).toBe(true);
    expect(DEMO_DIGITAL_E2EE_LINK_KEY).toHaveLength(22);
    expect(parseLinkKeyFromHash(`#${DEMO_DIGITAL_E2EE_LINK_KEY}`)).toBe(
      DEMO_DIGITAL_E2EE_LINK_KEY
    );

    const { samplePayload, encryptedBlob, serverShare, fileSha256 } =
      buildDemoZeroKnowledgeDigitalPayload("Nusantara Studio");

    const preimageHex = `0x${randomBytes(32).toString("hex")}`;
    const wrappedServerShare = wrapFekForOrder(serverShare, preimageHex);

    // Server share + preimage alone (missing #fragment) MUST fail to decrypt
    await expect(
      unlockDigitalDelivery({
        encryptedBlob: new Uint8Array(encryptedBlob),
        wrappedFek: wrappedServerShare,
        preimageHex,
        expectedSha256: fileSha256,
        linkKeyBase64Url: undefined,
      })
    ).rejects.toThrow();

    // Combining #fragment + Fiber preimage decrypts and verifies SHA-256
    const unlocked = await unlockDigitalDelivery({
      encryptedBlob: new Uint8Array(encryptedBlob),
      wrappedFek: wrappedServerShare,
      preimageHex,
      expectedSha256: fileSha256,
      linkKeyBase64Url: DEMO_DIGITAL_E2EE_LINK_KEY,
    });

    expect(unlocked.sha256).toBe(fileSha256);
    expect(Buffer.from(unlocked.plaintext).toString("utf8")).toBe(
      samplePayload.toString("utf8")
    );
  });

  it("exports and imports merchant E2EE key backups safely", () => {
    const exported = exportMerchantKeyBackupJson({
      [DEMO_DIGITAL_SPEC.slug]: DEMO_DIGITAL_E2EE_LINK_KEY,
    });
    const parsed = importMerchantKeyBackupJson(exported);
    expect(parsed.imported).toBe(1);
    expect(parsed.keys[DEMO_DIGITAL_SPEC.slug]).toBe(
      DEMO_DIGITAL_E2EE_LINK_KEY
    );

    const singleTxt = buildSingleProductKeyBackupText({
      title: DEMO_DIGITAL_SPEC.title,
      slug: DEMO_DIGITAL_SPEC.slug,
      paymentLink: `https://cartly.incepture.dev/pay/${DEMO_DIGITAL_SPEC.slug}#${DEMO_DIGITAL_E2EE_LINK_KEY}`,
      fileName: DEMO_DIGITAL_SPEC.fileName,
      fileSha256: "a".repeat(64),
    });
    expect(singleTxt).toContain(DEMO_DIGITAL_E2EE_LINK_KEY);
    expect(singleTxt).toContain("Cartly servers do not store this key");

    expect(() => importMerchantKeyBackupJson("{bad json")).toThrow(
      /valid JSON/i
    );
    expect(() => importMerchantKeyBackupJson(JSON.stringify({ keys: {} }))).toThrow(
      /No valid Cartly E2EE keys/i
    );
  });
});
