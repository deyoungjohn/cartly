import type { UdtTypeScript } from "@/lib/fiber/types";

export const SUPPORTED_ASSETS = ["CKB", "SUSD", "CUSD", "RUSD"] as const;
export type SupportedAsset = (typeof SUPPORTED_ASSETS)[number];

export function isSupportedAsset(value: unknown): value is SupportedAsset {
  return (
    typeof value === "string" &&
    (SUPPORTED_ASSETS as readonly string[]).includes(value)
  );
}

export function parseSupportedAsset(
  value: unknown,
  fallback: SupportedAsset = "CKB"
): SupportedAsset {
  if (typeof value !== "string") return fallback;
  const upper = value.trim().toUpperCase();
  return isSupportedAsset(upper) ? upper : fallback;
}

export interface AssetSpec {
  symbol: SupportedAsset;
  name: string;
  decimals: number;
  railLabel: string;
  isStablecoin: boolean;
  faucetUrl?: string;
}

export const ASSET_SPECS: Record<SupportedAsset, AssetSpec> = {
  CKB: {
    symbol: "CKB",
    name: "CKB (Native on Fiber)",
    decimals: 8,
    railLabel: "Fiber native CKB",
    isStablecoin: false,
    faucetUrl: "https://faucet.nervos.org/",
  },
  SUSD: {
    symbol: "SUSD",
    name: "SUSD (Sapa USD Stablecoin)",
    decimals: 8,
    railLabel: "Fiber xUDT SUSD",
    isStablecoin: true,
    faucetUrl: "https://susd.truthixify.dev/",
  },
  CUSD: {
    symbol: "CUSD",
    name: "CUSD (CartlyUSD Stablecoin)",
    decimals: 8,
    railLabel: "Fiber xUDT CUSD",
    isStablecoin: true,
  },
  RUSD: {
    symbol: "RUSD",
    name: "RUSD (Legacy Stablecoin)",
    decimals: 6,
    railLabel: "Fiber xUDT RUSD",
    isStablecoin: true,
  },
};

/**
 * Verified Pudge testnet xUDT type script for Sapa USD (SUSD)
 * Source: https://susd.truthixify.dev/api/token.json
 */
export const PUDGE_SUSD_UDT_SCRIPT: UdtTypeScript = {
  code_hash:
    "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb",
  hash_type: "type",
  args: "0x6ff0537e5c2510e58ecf8c82766d42e8ff281c993a90189b85178ba6ee19cdc000000000",
};

export const PUDGE_SUSD_FIBER_HUB = {
  nodeId:
    "027a390eaf76e656bac0778a76687b737946c465c0883298f2b29d0b4bae213ef0",
  multiaddr:
    "/ip4/143.198.77.158/tcp/8228/p2p/QmNb3v9r2ewLpb5LQM2eQz57gR2CZrKgy12SWg3XroEon1",
  faucetUrl: "https://susd.truthixify.dev/",
  hubUrl: "https://susd.truthixify.dev/hub",
} as const;

/**
 * Verified Pudge testnet xUDT type script for CartlyUSD (CUSD)
 * Minted on Pudge testnet (10,000 CUSD, 8 decimals)
 */
export const PUDGE_CUSD_UDT_SCRIPT: UdtTypeScript = {
  code_hash:
    "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb",
  hash_type: "type",
  args: "0xb888c9a3b1c1a93bf5de66b99f405b0d16b87cb2a321733844d1ec79e85ce00800000000",
};

export function getAssetDecimals(asset: SupportedAsset): number {
  return ASSET_SPECS[asset].decimals;
}
