import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  createFiberClientForMerchant,
  decimalToHexUint,
  FiberRpcError,
  getConfiguredUdtScript,
} from "@/lib/fiber/client";
import { resolveOrderExplorerInfo } from "@/lib/fiber/explorer";
import { executeL1PayoutTransfer } from "@/lib/payouts/l1-transfer";
import { requireAuthenticatedMerchant } from "@/lib/merchant-session";
import {
  getLivePayoutsSnapshot,
  isCkbAddress,
  isFiberInvoice,
  isFiberNodePubkey,
} from "@/lib/payouts/server";

export const runtime = "nodejs";

/**
 * Approves and dispatches a queued merchant payout over Nervos Fiber Network
 * via `send_payment` JSON-RPC using either the merchant's own Bring-Your-Own-FNN
 * RPC endpoint (`merchant.customFnnRpcUrl`) or Cartly's managed Pudge testnet node.
 */
export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const merchant = await requireAuthenticatedMerchant();
    const { id } = await context.params;

    const payout = await db.payout.findFirst({
      where: { id, merchantId: merchant.id },
    });
    if (!payout) {
      return NextResponse.json({ error: "Payout not found" }, { status: 404 });
    }
    if (payout.status !== "WAITING") {
      return NextResponse.json(
        { error: `Payout is already ${payout.status.toLowerCase()}.` },
        { status: 409 }
      );
    }

    if (isCkbAddress(payout.recipient)) {
      try {
        const l1 = await executeL1PayoutTransfer({
          recipientAddress: payout.recipient,
          asset: payout.asset,
          amountMinorUnits: payout.amount,
        });

        await db.payout.update({
          where: { id: payout.id },
          data: {
            status: "COMPLETED",
            paymentHash: l1.txHash,
            channelFundingTxHash: l1.txHash,
            feeDisplay: "L1 network fee",
            errorMessage: null,
            executedAt: new Date(),
          },
        });

        const snapshot = await getLivePayoutsSnapshot();
        return NextResponse.json({
          payoutId: payout.id,
          status: "COMPLETED",
          paymentHash: l1.txHash,
          explorerUrl: l1.explorerUrl,
          snapshot,
        });
      } catch (err) {
        const reason =
          err instanceof Error
            ? err.message
            : "L1 CKB/xUDT transfer failed on Pudge testnet.";
        console.error("POST /api/payouts/[id]/execute L1 transfer error:", err);

        await db.payout.update({
          where: { id: payout.id },
          data: {
            status: "FAILED",
            errorMessage: reason.slice(0, 240),
            executedAt: new Date(),
          },
        });

        const snapshot = await getLivePayoutsSnapshot();
        return NextResponse.json(
          { error: reason, snapshot },
          { status: 502 }
        );
      }
    }

    if (!merchant.customFnnRpcUrl && !process.env.MERCHANT_FNN_RPC_URL) {
      return NextResponse.json(
        {
          error:
            "No Fiber settlement node is configured. Add your own Fiber Node RPC URL in Settings or start the testnet FNN daemon.",
        },
        { status: 503 }
      );
    }

    const fnn = createFiberClientForMerchant(merchant.customFnnRpcUrl);

    try {
      let result;
      if (isFiberInvoice(payout.recipient)) {
        result = await fnn.sendPayment({
          invoice: payout.recipient,
        });
      } else if (isFiberNodePubkey(payout.recipient)) {
        const pubkey = payout.recipient.startsWith("0x")
          ? payout.recipient
          : `0x${payout.recipient}`;
        const udtScript = getConfiguredUdtScript(payout.asset);
        if (payout.asset !== "CKB" && !udtScript) {
          return NextResponse.json(
            {
              error: `${payout.asset} xUDT type script is not configured on this Fiber node yet. Use CKB, SUSD, or CUSD for live Pudge payouts.`,
            },
            { status: 400 }
          );
        }
        result = await fnn.sendPayment({
          target_pubkey: pubkey,
          amount: decimalToHexUint(payout.amount),
          keysend: true,
          udt_type_script: udtScript,
        });
      } else {
        return NextResponse.json(
          { error: "Unsupported Fiber payout recipient format." },
          { status: 400 }
        );
      }

      const failed = result.status === "Failed";
      const explorerInfo = await resolveOrderExplorerInfo({
        asset: payout.asset,
      });
      await db.payout.update({
        where: { id: payout.id },
        data: {
          status: failed ? "FAILED" : "COMPLETED",
          paymentHash: result.payment_hash,
          channelFundingTxHash: explorerInfo.channelFundingTxHash ?? undefined,
          feeDisplay: result.fee ?? null,
          errorMessage: failed
            ? (result.failed_error ?? "Fiber payment failed")
            : null,
          executedAt: new Date(),
        },
      });

      const snapshot = await getLivePayoutsSnapshot();
      return NextResponse.json({
        payoutId: payout.id,
        status: failed ? "FAILED" : "COMPLETED",
        paymentHash: result.payment_hash,
        explorerUrl: explorerInfo.explorerUrl,
        snapshot,
      });
    } catch (err) {
      const reason =
        err instanceof FiberRpcError
          ? err.message
          : "Fiber node could not complete send_payment";
      console.error("POST /api/payouts/[id]/execute Fiber RPC error:", err);

      await db.payout.update({
        where: { id: payout.id },
        data: {
          status: "FAILED",
          errorMessage: reason.slice(0, 240),
          executedAt: new Date(),
        },
      });

      const snapshot = await getLivePayoutsSnapshot();
      return NextResponse.json(
        {
          error: "Fiber node rejected this payout. Check channel liquidity and recipient invoice/pubkey.",
          snapshot,
        },
        { status: 502 }
      );
    }
  } catch (err) {
    if (err instanceof Error && err.message === "UNAUTHORIZED_MERCHANT") {
      return NextResponse.json(
        { error: "Sign in to your merchant workspace to approve payouts." },
        { status: 401 }
      );
    }
    console.error("POST /api/payouts/[id]/execute failed:", err);
    return NextResponse.json(
      { error: "Failed to execute payout" },
      { status: 500 }
    );
  }
}
