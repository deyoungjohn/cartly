import {
  PUDGE_CUSD_UDT_SCRIPT,
  PUDGE_SUSD_UDT_SCRIPT,
  type SupportedAsset,
} from "@/lib/assets";
import {
  createMerchantFiberClient,
  getConfiguredUdtScript,
} from "@/lib/fiber/client";
import type { ChannelInfo } from "@/lib/fiber/types";

export const PUDGE_EXPLORER_URL = "https://pudge.explorer.nervos.org";
export const MAINNET_EXPLORER_URL = "https://explorer.nervos.org";

export type ChannelFundingTxMap = Partial<Record<SupportedAsset, string>> & {
  default?: string;
};

const CACHE_TTL_MS = 60_000;
let cachedMap: ChannelFundingTxMap | null = null;
let cachedAt = 0;

export function getExplorerBaseUrl(): string {
  const override = process.env.CKB_EXPLORER_URL?.trim();
  if (override) return override.replace(/\/+$/, "");
  const currency = (process.env.FIBER_CURRENCY ?? "Fibt").trim();
  return currency === "Fibb" ? MAINNET_EXPLORER_URL : PUDGE_EXPLORER_URL;
}

export function isValidTxHash(value: unknown): value is string {
  return typeof value === "string" && /^0x[0-9a-fA-F]{64}$/.test(value.trim());
}

/**
 * Extracts the 32-byte CKB Layer-1 channel funding transaction hash from a
 * Fiber `list_channels` `channel_outpoint` field.
 *
 * Fiber 0.10.x returns `channel_outpoint` as a 36-byte Molecule OutPoint hex
 * string (`0x` + 64 hex chars tx_hash + 8 hex chars little-endian index),
 * while some RPC wrappers return `{ tx_hash, index }`.
 */
export function extractTxHashFromOutpoint(outpoint: unknown): string | null {
  if (!outpoint) return null;
  if (typeof outpoint === "string") {
    const trimmed = outpoint.trim();
    if (/^0x[0-9a-fA-F]{64,}$/.test(trimmed)) {
      return trimmed.slice(0, 66).toLowerCase();
    }
    return null;
  }
  if (typeof outpoint === "object" && "tx_hash" in outpoint) {
    const candidate = (outpoint as { tx_hash?: unknown }).tx_hash;
    if (isValidTxHash(candidate)) {
      return candidate.trim().toLowerCase();
    }
  }
  return null;
}

export function buildExplorerTxUrl(txHash: string): string {
  return `${getExplorerBaseUrl()}/transaction/${txHash.trim().toLowerCase()}`;
}

export function buildExplorerAddressUrl(address: string): string {
  return `${getExplorerBaseUrl()}/address/${encodeURIComponent(address.trim())}`;
}

/**
 * Maps live Fiber channels from `list_channels` to their on-chain CKB L1
 * channel funding transaction hashes keyed by SupportedAsset.
 */
export function mapChannelsToFundingTx(
  channels: readonly ChannelInfo[],
): ChannelFundingTxMap {
  const map: ChannelFundingTxMap = {};
  const susdArgs = PUDGE_SUSD_UDT_SCRIPT.args.toLowerCase();
  const cusdArgs = PUDGE_CUSD_UDT_SCRIPT.args.toLowerCase();
  const rusdArgs = getConfiguredUdtScript("RUSD")?.args.toLowerCase();

  // Prefer CHANNEL_READY channels first, then any channel with a valid outpoint
  const sorted = [...channels].sort((a, b) => {
    const aReady = a.state?.state_name === "CHANNEL_READY" ? 0 : 1;
    const bReady = b.state?.state_name === "CHANNEL_READY" ? 0 : 1;
    return aReady - bReady;
  });

  for (const ch of sorted) {
    const txHash = extractTxHashFromOutpoint(ch.channel_outpoint);
    if (!txHash) continue;

    if (!map.default) {
      map.default = txHash;
    }

    const udt = ch.funding_udt_type_script;
    if (!udt) {
      if (!map.CKB) map.CKB = txHash;
      continue;
    }

    const args = udt.args?.toLowerCase();
    if (susdArgs && args === susdArgs) {
      if (!map.SUSD) map.SUSD = txHash;
    } else if (cusdArgs && args === cusdArgs) {
      if (!map.CUSD) map.CUSD = txHash;
    } else if (rusdArgs && args === rusdArgs) {
      if (!map.RUSD) map.RUSD = txHash;
    }
  }

  return map;
}

export async function resolveChannelFundingTxMap(
  forceRefresh = false,
): Promise<ChannelFundingTxMap> {
  if (!process.env.MERCHANT_FNN_RPC_URL) {
    return {};
  }
  const now = Date.now();
  if (!forceRefresh && cachedMap && now - cachedAt < CACHE_TTL_MS) {
    return cachedMap;
  }

  try {
    const client = createMerchantFiberClient();
    const res = await client.listChannels();
    const map = mapChannelsToFundingTx(res.channels ?? []);
    cachedMap = map;
    cachedAt = now;
    return map;
  } catch {
    return cachedMap ?? {};
  }
}

export function resolvePaymentExplorerUrl(opts: {
  asset: SupportedAsset | string;
  channelFundingTxHash?: string | null;
  txMap?: ChannelFundingTxMap;
}): string {
  if (isValidTxHash(opts.channelFundingTxHash)) {
    return buildExplorerTxUrl(opts.channelFundingTxHash);
  }
  const assetKey = opts.asset as SupportedAsset;
  const fromMap = opts.txMap?.[assetKey] ?? opts.txMap?.default;
  if (isValidTxHash(fromMap)) {
    return buildExplorerTxUrl(fromMap);
  }
  return getExplorerBaseUrl();
}

export async function resolveOrderExplorerInfo(opts: {
  asset: SupportedAsset | string;
  channelFundingTxHash?: string | null;
}): Promise<{ channelFundingTxHash: string | null; explorerUrl: string }> {
  if (isValidTxHash(opts.channelFundingTxHash)) {
    const txHash = opts.channelFundingTxHash.trim().toLowerCase();
    return {
      channelFundingTxHash: txHash,
      explorerUrl: buildExplorerTxUrl(txHash),
    };
  }
  const txMap = await resolveChannelFundingTxMap();
  const assetKey = opts.asset as SupportedAsset;
  const resolved = txMap[assetKey] ?? txMap.default ?? null;
  return {
    channelFundingTxHash: resolved,
    explorerUrl: resolved ? buildExplorerTxUrl(resolved) : getExplorerBaseUrl(),
  };
}
