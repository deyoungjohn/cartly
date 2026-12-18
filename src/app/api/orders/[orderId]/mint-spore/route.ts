import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  extractDownloadTokenFromRequest,
  verifyBuyerDownloadToken,
} from "@/lib/crypto/download-token";
import { db } from "@/lib/db";
import { isValidPudgeTestnetAddress } from "@/lib/faucet/cusd";
import { decodeCartlyCustomRecords } from "@/lib/fiber/custom-records";
import { buildExplorerTxUrl } from "@/lib/fiber/explorer";
import { getActiveMerchant } from "@/lib/merchant-session";
import {
  buildSporeReceiptPayload,
  isSporeMintConfigured,
  mintReceiptSpore,
} from "@/lib/spore/receipt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MintSporeSchema = z.object({
  recipientAddress: z.string().trim().max(256).optional().or(z.literal("")),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  let claimedOrderId: string | null = null;

  try {
    const { orderId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const parsed = MintSporeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request payload." },
        { status: 400 }
      );
    }

    const rawRecipient = parsed.data.recipientAddress?.trim() || "";
    if (rawRecipient && !isValidPudgeTestnetAddress(rawRecipient)) {
      return NextResponse.json(
        {
          error:
            "Enter a valid CKB Pudge testnet address starting with ckt1... (or leave blank to mint to Cartly's archive).",
        },
        { status: 400 }
      );
    }

    const order = await db.order.findUnique({
      where: { id: orderId },
      include: {
        product: { select: { title: true } },
        merchant: { select: { name: true, walletAddress: true } },
      },
    });

    if (!order) {
      return NextResponse.json({ error: "Order not found." }, { status: 404 });
    }

    // Authorize caller: must hold valid buyer download token OR be the owning merchant
    const buyerToken = extractDownloadTokenFromRequest(request, order.id);
    const hasBuyerProof = verifyBuyerDownloadToken(
      buyerToken,
      order.downloadTokenHash
    );
    let isOwningMerchant = false;
    if (!hasBuyerProof) {
      const active = await getActiveMerchant();
      isOwningMerchant = Boolean(!active.isDemo && active.merchant.id === order.merchantId);
    }
    if (!hasBuyerProof && !isOwningMerchant) {
      return NextResponse.json(
        {
          error:
            "You are not authorized to mint an on-chain receipt for this order. Open the receipt from your purchase browser or sign in as the merchant.",
        },
        { status: 401 }
      );
    }

    if (order.status !== "PAID") {
      return NextResponse.json(
        {
          error:
            "Only settled (PAID) orders can be minted as an on-chain Spore DOB receipt.",
        },
        { status: 409 }
      );
    }

    if (order.sporeTxHash && order.sporeTxHash !== "PENDING" && order.sporeId) {
      return NextResponse.json({
        alreadyMinted: true,
        sporeId: order.sporeId,
        txHash: order.sporeTxHash,
        ownerAddress: order.sporeOwnerAddress,
        explorerUrl: buildExplorerTxUrl(order.sporeTxHash),
        mintedAt: order.sporeMintedAt?.toISOString() ?? null,
      });
    }

    if (!isSporeMintConfigured()) {
      return NextResponse.json(
        {
          error:
            "On-chain Spore minting treasury is not configured on this server.",
        },
        { status: 503 }
      );
    }

    // Atomic claim to prevent concurrent double-minting from draining treasury CKB
    const claim = await db.order.updateMany({
      where: {
        id: order.id,
        status: "PAID",
        sporeTxHash: null,
      },
      data: {
        sporeTxHash: "PENDING",
      },
    });

    if (claim.count === 0) {
      return NextResponse.json(
        { error: "An on-chain Spore receipt is already being minted for this order." },
        { status: 409 }
      );
    }
    claimedOrderId = order.id;

    const decodedRecords =
      order.customRecordsJson && typeof order.customRecordsJson === "object"
        ? decodeCartlyCustomRecords(
            order.customRecordsJson as Record<string, string>
          )
        : null;

    const payload = buildSporeReceiptPayload({
      orderId: order.id,
      merchantName: order.merchant.name,
      productTitle: order.product.title,
      productType: "DIGITAL",
      amountDisplay: order.amountDisplay,
      asset: order.asset,
      settledAtIso: (order.paidAt ?? order.createdAt).toISOString(),
      commitment: decodedRecords?.commitment ?? null,
    });

    const result = await mintReceiptSpore({
      payload,
      recipientAddress: rawRecipient || null,
    });

    const mintedAt = new Date();
    await db.order.update({
      where: { id: order.id },
      data: {
        sporeId: result.sporeId,
        sporeTxHash: result.txHash,
        sporeOwnerAddress: result.ownerAddress,
        sporeMintedAt: mintedAt,
      },
    });
    claimedOrderId = null;

    return NextResponse.json(
      {
        alreadyMinted: false,
        sporeId: result.sporeId,
        txHash: result.txHash,
        ownerAddress: result.ownerAddress,
        explorerUrl: result.explorerUrl,
        mintedAt: mintedAt.toISOString(),
      },
      { status: 201 }
    );
  } catch (err) {
    if (claimedOrderId) {
      await db.order
        .updateMany({
          where: { id: claimedOrderId, sporeTxHash: "PENDING" },
          data: { sporeTxHash: null },
        })
        .catch(() => {});
    }
    console.error("[POST /api/orders/[orderId]/mint-spore] failed:", err);
    return NextResponse.json(
      {
        error: "Failed to mint on-chain Spore DOB receipt. Please try again shortly.",
      },
      { status: 500 }
    );
  }
}
