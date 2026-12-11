import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isValidPudgeTestnetAddress } from "@/lib/faucet/cusd";
import { decodeCartlyCustomRecords } from "@/lib/fiber/custom-records";
import { buildExplorerTxUrl } from "@/lib/fiber/explorer";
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

    if (order.status !== "PAID") {
      return NextResponse.json(
        {
          error:
            "Only settled (PAID) orders can be minted as an on-chain Spore DOB receipt.",
        },
        { status: 409 }
      );
    }

    if (order.sporeTxHash && order.sporeId) {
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
      productType: order.productType,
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
    console.error("[POST /api/orders/[orderId]/mint-spore] failed:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to mint on-chain Spore DOB receipt.",
      },
      { status: 500 }
    );
  }
}
