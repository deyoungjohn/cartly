import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { PUDGE_CUSD_UDT_SCRIPT, PUDGE_SUSD_FIBER_HUB } from "@/lib/assets";
import { db } from "@/lib/db";
import {
  CUSD_DRIP_TOKENS,
  CUSD_FAUCET_DAILY_CAP_TOKENS,
  CUSD_FAUCET_LIFETIME_CAP_TOKENS,
  CUSD_FAUCET_MAX_TOTAL_CLAIMS,
  CUSD_UDT_WHITELIST_YAML,
  CUSD_WALLET_HARD_CAP_TOKENS,
  FAUCET_DAILY_MAX_CLAIMS,
  FAUCET_DAILY_WINDOW_MS,
  FAUCET_IP_MAX_CLAIMS,
  FAUCET_IP_WINDOW_MS,
  PUDGE_EXPLORER_BASE,
  dripCusdToAddress,
  getCusdFaucetTreasuryInfo,
  hashClientIp,
  isValidPudgeTestnetAddress,
  maskTestnetAddress,
  normalizePudgeAddress,
  resolvePudgeLockHash,
} from "@/lib/faucet/cusd";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const claimSchema = z.object({
  address: z.string().trim().min(20, "Enter a valid Pudge testnet ckt1... address"),
});

/** In-process mutex to serialize faucet claims and prevent concurrent cap races. */
let faucetClaimQueue: Promise<void> = Promise.resolve();

async function withFaucetLock<T>(fn: () => Promise<T>): Promise<T> {
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = faucetClaimQueue;
  faucetClaimQueue = prev.then(() => next);
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

let cachedTreasuryInfo: {
  value: Awaited<ReturnType<typeof getCusdFaucetTreasuryInfo>>;
  expiresAt: number;
} | null = null;
const TREASURY_CACHE_TTL_MS = 30_000;

async function getCachedTreasuryInfo() {
  const now = Date.now();
  if (cachedTreasuryInfo && cachedTreasuryInfo.expiresAt > now) {
    return cachedTreasuryInfo.value;
  }
  const value = await getCusdFaucetTreasuryInfo();
  cachedTreasuryInfo = { value, expiresAt: now + TREASURY_CACHE_TTL_MS };
  return value;
}

export async function GET(req: NextRequest) {
  const clientIp = getTrustedClientIp(req);
  const rl = checkRateLimit({
    namespace: "faucet:status",
    key: clientIp,
    limit: 60,
    windowMs: 60 * 1000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many faucet status requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }
  try {
    const dailySince = new Date(Date.now() - FAUCET_DAILY_WINDOW_MS);
    const [treasury, totalClaims, dailyClaims, recentClaims] = await Promise.all([
      getCachedTreasuryInfo(),
      db.faucetClaim.count({ where: { asset: "CUSD" } }),
      db.faucetClaim.count({
        where: { asset: "CUSD", createdAt: { gte: dailySince } },
      }),
      db.faucetClaim.findMany({
        where: { asset: "CUSD" },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: {
          id: true,
          address: true,
          amountDisplay: true,
          txHash: true,
          createdAt: true,
        },
      }),
    ]);

    const distributedTokens = Math.min(
      CUSD_FAUCET_LIFETIME_CAP_TOKENS,
      totalClaims * CUSD_DRIP_TOKENS
    );
    const remainingTokens = Math.max(
      0,
      CUSD_FAUCET_LIFETIME_CAP_TOKENS - distributedTokens
    );
    const dailyRemainingTokens = Math.max(
      0,
      CUSD_FAUCET_DAILY_CAP_TOKENS - dailyClaims * CUSD_DRIP_TOKENS
    );

    return NextResponse.json({
      symbol: "CUSD",
      name: "CartlyUSD",
      decimals: 8,
      network: "pudge-testnet",
      configured: treasury.configured,
      issuerAddress: treasury.issuerAddress,
      ckbBalanceDisplay: treasury.ckbBalanceDisplay,
      dripTokens: CUSD_DRIP_TOKENS,
      dripAmountDisplay: `${CUSD_DRIP_TOKENS} CUSD`,
      walletHardCapTokens: CUSD_WALLET_HARD_CAP_TOKENS,
      lifetimeCapTokens: CUSD_FAUCET_LIFETIME_CAP_TOKENS,
      distributedTokens,
      remainingTokens,
      dailyCapTokens: CUSD_FAUCET_DAILY_CAP_TOKENS,
      dailyRemainingTokens,
      udtTypeScript: PUDGE_CUSD_UDT_SCRIPT,
      udtWhitelistYaml: CUSD_UDT_WHITELIST_YAML,
      explorerBaseUrl: PUDGE_EXPLORER_BASE,
      susdFaucetUrl: PUDGE_SUSD_FIBER_HUB.faucetUrl,
      totalClaims,
      recentClaims: recentClaims.map((c) => ({
        id: c.id,
        addressMasked: maskTestnetAddress(c.address),
        amountDisplay: c.amountDisplay,
        txHash: c.txHash,
        explorerUrl: `${PUDGE_EXPLORER_BASE}/transaction/${c.txHash}`,
        createdAt: c.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error("GET /api/faucet/cusd failed:", err);
    return NextResponse.json(
      { error: "Unable to load CUSD faucet status" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = claimSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Valid ckt1... address required" },
        { status: 400 }
      );
    }

    const address = normalizePudgeAddress(parsed.data.address);
    if (!isValidPudgeTestnetAddress(address)) {
      return NextResponse.json(
        {
          error:
            "Please enter a valid Nervos Pudge testnet address starting with ckt1… (mainnet ckb1… addresses are not accepted).",
        },
        { status: 400 }
      );
    }

    const lockHash = await resolvePudgeLockHash(address);
    if (!lockHash) {
      return NextResponse.json(
        {
          error:
            "Could not derive a valid Nervos CKB lock script for that testnet address.",
        },
        { status: 400 }
      );
    }
    const ipHash = hashClientIp(getTrustedClientIp(req));

    return await withFaucetLock(async () => {
      const now = Date.now();
      const dailySince = new Date(now - FAUCET_DAILY_WINDOW_MS);
      const ipSince = new Date(now - FAUCET_IP_WINDOW_MS);

      const [totalClaims, dailyClaims, priorWalletClaim, recentIpCount] =
        await Promise.all([
          db.faucetClaim.count({ where: { asset: "CUSD" } }),
          db.faucetClaim.count({
            where: { asset: "CUSD", createdAt: { gte: dailySince } },
          }),
          db.faucetClaim.findFirst({
            where: {
              asset: "CUSD",
              OR: [
                { address: { equals: address, mode: "insensitive" } },
                ...(lockHash ? [{ lockHash }] : []),
              ],
            },
            orderBy: { createdAt: "asc" },
          }),
          db.faucetClaim.count({
            where: {
              asset: "CUSD",
              ipHash,
              createdAt: { gte: ipSince },
            },
          }),
        ]);

      // 1. Permanent global supply cap (100,000 CUSD = 400 claims max)
      if (totalClaims >= CUSD_FAUCET_MAX_TOTAL_CLAIMS) {
        return NextResponse.json(
          {
            error: `The permanent ${CUSD_FAUCET_LIFETIME_CAP_TOKENS.toLocaleString("en-US")} CUSD testnet faucet supply cap has been reached.`,
          },
          { status: 429 }
        );
      }

      // 2. Permanent, immutable per-wallet lifetime hard cap (250 CUSD = 1 claim ever)
      if (priorWalletClaim) {
        return NextResponse.json(
          {
            error: `This wallet address has already claimed its permanent ${CUSD_WALLET_HARD_CAP_TOKENS} CUSD lifetime cap.`,
            lastTxHash: priorWalletClaim.txHash,
            explorerUrl: `${PUDGE_EXPLORER_BASE}/transaction/${priorWalletClaim.txHash}`,
          },
          { status: 429 }
        );
      }

      // 3. Global daily ceiling (2,500 CUSD / 24h)
      if (dailyClaims >= FAUCET_DAILY_MAX_CLAIMS) {
        return NextResponse.json(
          {
            error: `Global daily faucet ceiling reached (${CUSD_FAUCET_DAILY_CAP_TOKENS.toLocaleString("en-US")} CUSD per 24 hours). Please try again tomorrow.`,
          },
          { status: 429 }
        );
      }

      // 4. Per-IP burst protection (5 claims per 12h per network)
      if (recentIpCount >= FAUCET_IP_MAX_CLAIMS) {
        return NextResponse.json(
          {
            error: `Rate limit reached (${FAUCET_IP_MAX_CLAIMS} claims per 12 hours per network). Please try again later.`,
          },
          { status: 429 }
        );
      }

      const result = await dripCusdToAddress(address);

      await db.faucetClaim.create({
        data: {
          asset: "CUSD",
          address,
          lockHash,
          ipHash,
          amountDisplay: result.amountDisplay,
          txHash: result.txHash,
        },
      });

      return NextResponse.json(
        {
          ok: true,
          symbol: "CUSD",
          amountDisplay: result.amountDisplay,
          address,
          txHash: result.txHash,
          explorerUrl: result.explorerUrl,
          udtTypeScript: PUDGE_CUSD_UDT_SCRIPT,
        },
        { status: 201 }
      );
    });
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: unknown }).code === "P2002"
    ) {
      return NextResponse.json(
        {
          error: `This wallet address has already claimed its permanent ${CUSD_WALLET_HARD_CAP_TOKENS} CUSD lifetime cap.`,
        },
        { status: 429 }
      );
    }
    console.error("POST /api/faucet/cusd failed:", err);
    const isUnconfigured =
      err instanceof Error && err.message.includes("not configured");
    return NextResponse.json(
      {
        error: isUnconfigured
          ? "The testnet CUSD faucet is currently unavailable."
          : "Failed to send testnet CUSD. Please try again shortly.",
      },
      { status: isUnconfigured ? 503 : 500 }
    );
  }
}
