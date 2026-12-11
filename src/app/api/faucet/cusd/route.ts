import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { PUDGE_CUSD_UDT_SCRIPT, PUDGE_SUSD_FIBER_HUB } from "@/lib/assets";
import { db } from "@/lib/db";
import {
  CUSD_DRIP_TOKENS,
  CUSD_UDT_WHITELIST_YAML,
  FAUCET_ADDRESS_COOLDOWN_MS,
  FAUCET_IP_MAX_CLAIMS,
  FAUCET_IP_WINDOW_MS,
  PUDGE_EXPLORER_BASE,
  dripCusdToAddress,
  getCusdFaucetTreasuryInfo,
  hashClientIp,
  isValidPudgeTestnetAddress,
  maskTestnetAddress,
} from "@/lib/faucet/cusd";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const claimSchema = z.object({
  address: z.string().trim().min(20, "Enter a valid Pudge testnet ckt1... address"),
});

function getClientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    return fwd.split(",")[0]?.trim() || "unknown";
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function GET() {
  try {
    const [treasury, totalClaims, recentClaims] = await Promise.all([
      getCusdFaucetTreasuryInfo(),
      db.faucetClaim.count({ where: { asset: "CUSD" } }),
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
      cooldownHours: Math.round(FAUCET_ADDRESS_COOLDOWN_MS / (60 * 60 * 1000)),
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

    const address = parsed.data.address;
    if (!isValidPudgeTestnetAddress(address)) {
      return NextResponse.json(
        {
          error:
            "Please enter a valid Nervos Pudge testnet address starting with ckt1… (mainnet ckb1… addresses are not accepted).",
        },
        { status: 400 }
      );
    }

    const now = Date.now();
    const addrSince = new Date(now - FAUCET_ADDRESS_COOLDOWN_MS);
    const ipHash = hashClientIp(getClientIp(req));
    const ipSince = new Date(now - FAUCET_IP_WINDOW_MS);

    const [recentAddrClaim, recentIpCount] = await Promise.all([
      db.faucetClaim.findFirst({
        where: {
          asset: "CUSD",
          address,
          createdAt: { gte: addrSince },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.faucetClaim.count({
        where: {
          asset: "CUSD",
          ipHash,
          createdAt: { gte: ipSince },
        },
      }),
    ]);

    if (recentAddrClaim) {
      const nextAt = new Date(
        recentAddrClaim.createdAt.getTime() + FAUCET_ADDRESS_COOLDOWN_MS
      );
      const minsLeft = Math.max(
        1,
        Math.ceil((nextAt.getTime() - now) / (60 * 1000))
      );
      const hrsLeft = Math.floor(minsLeft / 60);
      const remMins = minsLeft % 60;
      return NextResponse.json(
        {
          error: `This address already claimed CUSD recently. Try again in ${hrsLeft > 0 ? `${hrsLeft}h ${remMins}m` : `${remMins}m`}.`,
          lastTxHash: recentAddrClaim.txHash,
          explorerUrl: `${PUDGE_EXPLORER_BASE}/transaction/${recentAddrClaim.txHash}`,
        },
        { status: 429 }
      );
    }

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
  } catch (err) {
    console.error("POST /api/faucet/cusd failed:", err);
    const message =
      err instanceof Error ? err.message : "Failed to send testnet CUSD";
    return NextResponse.json(
      { error: message },
      { status: message.includes("not configured") ? 503 : 500 }
    );
  }
}
