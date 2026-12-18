import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  createFiberClientForMerchant,
  decimalToHexUint,
  FiberRpcError,
  getConfiguredUdtScript,
} from "@/lib/fiber/client";
import type { InvoiceObject, UdtTypeScript } from "@/lib/fiber/types";
import { resolveOrderExplorerInfo } from "@/lib/fiber/explorer";
import { executeL1PayoutTransfer } from "@/lib/payouts/l1-transfer";
import { isAuthError, requireAuthenticatedMerchant } from "@/lib/merchant-session";
import {
  getAvailableBalancesMinorUnits,
  getLivePayoutsSnapshot,
  isCkbAddress,
  isFiberInvoice,
  isFiberNodePubkey,
} from "@/lib/payouts/server";

export const runtime = "nodejs";

function extractInvoiceUdtScript(invoice: InvoiceObject): UdtTypeScript | null {
  const attrs = invoice.data?.attrs;
  if (!Array.isArray(attrs)) return null;
  for (const attr of attrs) {
    if (attr && typeof attr === "object" && "udt_script" in attr) {
      const script = (attr as { udt_script?: UdtTypeScript }).udt_script;
      if (script && script.code_hash && script.hash_type && script.args !== undefined) {
        return script;
      }
    }
  }
  return null;
}

function udtScriptsMatch(
  a: UdtTypeScript | null | undefined,
  b: UdtTypeScript | null | undefined
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.code_hash.toLowerCase() === b.code_hash.toLowerCase() &&
    a.hash_type === b.hash_type &&
    a.args.toLowerCase() === b.args.toLowerCase()
  );
}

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

    // Atomically transition WAITING -> PROCESSING so concurrent requests cannot double-spend
    const claimed = await db.payout.updateMany({
      where: { id, merchantId: merchant.id, status: "WAITING" },
      data: { status: "PROCESSING" },
    });

    const payout = await db.payout.findFirst({
      where: { id, merchantId: merchant.id },
    });
    if (!payout) {
      return NextResponse.json({ error: "Payout not found" }, { status: 404 });
    }
    if (claimed.count === 0) {
      return NextResponse.json(
        { error: `Payout is already ${payout.status.toLowerCase()}.` },
        { status: 409 }
      );
    }

    const markFailed = async (reason: string) => {
      await db.payout.update({
        where: { id: payout.id },
        data: {
          status: "FAILED",
          errorMessage: reason.slice(0, 240),
          executedAt: new Date(),
        },
      });
    };

    // Re-verify available balance in BigInt (excluding this payout row itself)
    const availableByAsset = await getAvailableBalancesMinorUnits(
      merchant.id,
      payout.id
    );
    const requestedMinorUnits = BigInt(payout.amount);
    if (
      requestedMinorUnits <= BigInt(0) ||
      requestedMinorUnits > availableByAsset[payout.asset]
    ) {
      await markFailed(
        `Insufficient available ${payout.asset} balance to execute this payout.`
      );
      const snapshot = await getLivePayoutsSnapshot();
      return NextResponse.json(
        {
          error: `Insufficient available ${payout.asset} balance to execute this payout.`,
          snapshot,
        },
        { status: 400 }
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
        console.error("POST /api/payouts/[id]/execute L1 transfer error:", err);
        const safeReason =
          "Layer 1 transfer could not be completed. Verify the recipient address and testnet liquidity.";
        await markFailed(safeReason);

        const snapshot = await getLivePayoutsSnapshot();
        return NextResponse.json(
          { error: safeReason, snapshot },
          { status: 502 }
        );
      }
    }

    if (!merchant.customFnnRpcUrl && !process.env.MERCHANT_FNN_RPC_URL) {
      await db.payout.update({
        where: { id: payout.id },
        data: { status: "WAITING" },
      });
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
        // Parse the Fiber invoice and enforce exact amount + asset match before paying
        const parsed = await fnn.parseInvoice(payout.recipient);
        const invoiceAmountRaw = parsed.invoice?.amount;
        if (!invoiceAmountRaw) {
          const reason =
            "Fiber invoice must specify a fixed amount matching the queued payout.";
          await markFailed(reason);
          const snapshot = await getLivePayoutsSnapshot();
          return NextResponse.json({ error: reason, snapshot }, { status: 400 });
        }

        const invoiceAmount = BigInt(invoiceAmountRaw);
        if (invoiceAmount !== requestedMinorUnits) {
          const reason =
            "Fiber invoice amount does not match the queued payout amount.";
          await markFailed(reason);
          const snapshot = await getLivePayoutsSnapshot();
          return NextResponse.json({ error: reason, snapshot }, { status: 400 });
        }

        const expectedUdtScript =
          payout.asset === "CKB" ? null : getConfiguredUdtScript(payout.asset);
        if (payout.asset !== "CKB" && !expectedUdtScript) {
          const reason = `${payout.asset} is not configured for Fiber payouts yet.`;
          await markFailed(reason);
          const snapshot = await getLivePayoutsSnapshot();
          return NextResponse.json({ error: reason, snapshot }, { status: 400 });
        }
        const invoiceUdtScript = extractInvoiceUdtScript(parsed.invoice);
        if (!udtScriptsMatch(expectedUdtScript, invoiceUdtScript)) {
          const reason =
            "Fiber invoice asset does not match the queued payout asset.";
          await markFailed(reason);
          const snapshot = await getLivePayoutsSnapshot();
          return NextResponse.json({ error: reason, snapshot }, { status: 400 });
        }

        result = await fnn.sendPayment({
          invoice: payout.recipient,
        });
      } else if (isFiberNodePubkey(payout.recipient)) {
        const pubkey = payout.recipient.startsWith("0x")
          ? payout.recipient
          : `0x${payout.recipient}`;
        const udtScript = getConfiguredUdtScript(payout.asset);
        if (payout.asset !== "CKB" && !udtScript) {
          const reason = `${payout.asset} is not configured on this Fiber node yet. Use CKB, SUSD, or CUSD for live Pudge payouts.`;
          await markFailed(reason);
          const snapshot = await getLivePayoutsSnapshot();
          return NextResponse.json({ error: reason, snapshot }, { status: 400 });
        }
        result = await fnn.sendPayment({
          target_pubkey: pubkey,
          amount: decimalToHexUint(payout.amount),
          keysend: true,
          udt_type_script: udtScript,
        });
      } else {
        const reason = "Unsupported Fiber payout recipient format.";
        await markFailed(reason);
        const snapshot = await getLivePayoutsSnapshot();
        return NextResponse.json({ error: reason, snapshot }, { status: 400 });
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
          errorMessage: failed ? "Fiber payment failed." : null,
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
      console.error("POST /api/payouts/[id]/execute Fiber RPC error:", err);
      const safeReason =
        err instanceof FiberRpcError
          ? "Fiber node rejected this payout. Check channel liquidity and recipient invoice."
          : "Fiber node could not complete this payout.";
      await markFailed(safeReason);

      const snapshot = await getLivePayoutsSnapshot();
      return NextResponse.json(
        {
          error: safeReason,
          snapshot,
        },
        { status: 502 }
      );
    }
  } catch (err) {
    if (isAuthError(err)) {
      return NextResponse.json(
        {
          error:
            err.status === 403
              ? err.message
              : "Sign in to your merchant workspace to approve payouts.",
        },
        { status: err.status }
      );
    }
    console.error("POST /api/payouts/[id]/execute failed:", err);
    return NextResponse.json(
      { error: "Failed to execute payout" },
      { status: 500 }
    );
  }
}
