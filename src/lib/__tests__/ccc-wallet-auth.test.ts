import { ccc } from "@ckb-ccc/core";
import { describe, expect, it } from "vitest";
import {
  buildWalletAuthMessage,
  verifyCccWalletSignature,
} from "@/lib/auth/wallet-challenge";

describe("CCC CKB & JoyID wallet signature verification", () => {
  it("verifies a real CKB Secp256k1 CCC signature bound to nonce and address", async () => {
    const client = new ccc.ClientPublicTestnet();
    const signer = new ccc.SignerCkbPrivateKey(client, `0x${"22".repeat(32)}`);
    const address = await signer.getRecommendedAddress();
    const nonce = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
    const message = buildWalletAuthMessage({
      address,
      nonce,
      issuedAt: "2026-12-10T18:00:00.000Z",
    });

    const signed = await signer.signMessage(message);

    const ok = await verifyCccWalletSignature({
      address,
      message,
      expectedNonce: nonce,
      cccSignature: {
        signature: signed.signature,
        identity: signed.identity,
        signType: signed.signType as "CkbSecp256k1",
      },
    });
    expect(ok).toBe(true);

    // Wrong nonce must fail
    const wrongNonce = await verifyCccWalletSignature({
      address,
      message,
      expectedNonce: "ffffffffffffffffffffffffffffffff",
      cccSignature: {
        signature: signed.signature,
        identity: signed.identity,
        signType: signed.signType as "CkbSecp256k1",
      },
    });
    expect(wrongNonce).toBe(false);

    // Tampered message must fail
    const tampered = await verifyCccWalletSignature({
      address,
      message: `${message}\nTampered`,
      expectedNonce: nonce,
      cccSignature: {
        signature: signed.signature,
        identity: signed.identity,
        signType: signed.signType as "CkbSecp256k1",
      },
    });
    expect(tampered).toBe(false);
  });
});
