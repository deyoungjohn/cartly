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
import {
  executeL1PayoutTransfer,
  L1PreBroadcastError,
} from "@/lib/payouts/l1-transfer";
import { isAuthError, requireAuthenticatedMerchant } from "@/lib/merchant-session";
import {
  getAvailableBalancesMinorUnits,
  getLivePayoutsSnapshot,
  isCkbAddress,
  isFiberInvoice,
  isFiberNodePubkey,
} from "@/lib/payouts/server";
import { checkRateLimit } from "@/lib/rate-limit";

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
    const rl = checkRateLimit({
      namespace: "payouts:execute",
      key: merchant.id,
      limit: 20,
      windowMs: 10 * 60 * 1000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many payout execution requests. Please wait and try again." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
      );
    }

    const { id } = await context.params;

    // Atomically lock per-merchant ledger, verify balance, and transition WAITING -> PROCESSING
    const txOutcome = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payout:${merchant.id}`}))`;

      const existing = await tx.payout.findFirst({
        where: { id, merchantId: merchant.id },
      });
      if (!existing) {
        return { kind: "not_found" as const };
      }
      if (existing.status !== "WAITING") {
        return { kind: "conflict" as const, status: existing.status };
      }

      const availableByAsset = await getAvailableBalancesMinorUnits(
        merchant.id,
        existing.id,
        tx
      );
      const requestedMinorUnits = BigInt(existing.amount);
      if (
        requestedMinorUnits <= BigInt(0) ||
        requestedMinorUnits > availableByAsset[existing.asset]
      ) {
        await tx.payout.update({
          where: { id: existing.id },
          data: {
            status: "FAILED",
            errorMessage: `Insufficient available ${existing.asset} balance to execute this payout.`,
            executedAt: new Date(),
          },
        });
        return {
          kind: "insufficient" as const,
          asset: existing.asset,
        };
      }

      const claimed = await tx.payout.updateMany({
        where: { id: existing.id, merchantId: merchant.id, status: "WAITING" },
        data: { status: "PROCESSING" },
      });
      if (claimed.count === 0) {
        return { kind: "conflict" as const, status: "PROCESSING" as const };
      }

      return { kind: "claimed" as const, payout: existing, requestedMinorUnits };
    });

    if (txOutcome.kind === "not_found") {
      return NextResponse.json({ error: "Payout not found" }, { status: 404 });
    }
    if (txOutcome.kind === "conflict") {
      return NextResponse.json(
        { error: `Payout is already ${txOutcome.status.toLowerCase()}.` },
        { status: 409 }
      );
    }
    if (txOutcome.kind === "insufficient") {
      const snapshot = await getLivePayoutsSnapshot();
      return NextResponse.json(
        {
          error: `Insufficient available ${txOutcome.asset} balance to execute this payout.`,
          snapshot,
        },
        { status: 400 }
      );
    }

    const { payout, requestedMinorUnits } = txOutcome;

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
        if (err instanceof L1PreBroadcastError) {
          const safeReason =
            "Layer 1 transfer could not be prepared. Verify the recipient address and testnet liquidity.";
          await markFailed(safeReason);
          const snapshot = await getLivePayoutsSnapshot();
          return NextResponse.json(
            { error: safeReason, snapshot },
            { status: 502 }
          );
        }

        // Ambiguous post-broadcast error/timeout: keep payout in PROCESSING so
        // balance is NOT freed while the L1 transaction may still confirm on-chain.
        const pendingReason =
          "Layer 1 broadcast timed out or returned an ambiguous response. Payout remains processing until reconciled.";
        await db.payout.update({
          where: { id: payout.id },
          data: { errorMessage: pendingReason.slice(0, 240) },
        });
        const snapshot = await getLivePayoutsSnapshot();
        return NextResponse.json(
          { error: pendingReason, status: "PROCESSING", snapshot },
          { status: 504 }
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

    let dispatched = false;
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

        dispatched = true;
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
        dispatched = true;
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

      const explorerInfo = await resolveOrderExplorerInfo({
        asset: payout.asset,
      });

      // Only mark COMPLETED on explicit "Success" and FAILED on explicit "Failed".
      // "Inflight" / "Created" stays PROCESSING so reserved balance is never freed early.
      const nextStatus =
        result.status === "Success"
          ? "COMPLETED"
          : result.status === "Failed"
            ? "FAILED"
            : "PROCESSING";

      await db.payout.update({
        where: { id: payout.id },
        data: {
          status: nextStatus,
          paymentHash: result.payment_hash,
          channelFundingTxHash: explorerInfo.channelFundingTxHash ?? undefined,
          feeDisplay: result.fee ?? null,
          errorMessage: nextStatus === "FAILED" ? "Fiber payment failed." : null,
          ...(nextStatus !== "PROCESSING" ? { executedAt: new Date() } : {}),
        },
      });

      const snapshot = await getLivePayoutsSnapshot();
      return NextResponse.json({
        payoutId: payout.id,
        status: nextStatus,
        fiberStatus: result.status,
        paymentHash: result.payment_hash,
        explorerUrl: explorerInfo.explorerUrl,
        snapshot,
      });
    } catch (err) {
      console.error("POST /api/payouts/[id]/execute Fiber RPC error:", err);

      // If send_payment was already dispatched and failed with a non-RPC error
      // (timeout, socket reset, abort), keep payout PROCESSING so funds cannot
      // be double-spent before reconciliation.
      if (dispatched && !(err instanceof FiberRpcError)) {
        const pendingReason =
          "Fiber node timed out while routing this payout. Payout remains processing until confirmed.";
        await db.payout.update({
          where: { id: payout.id },
          data: { errorMessage: pendingReason.slice(0, 240) },
        });
        const snapshot = await getLivePayoutsSnapshot();
        return NextResponse.json(
          {
            error: pendingReason,
            status: "PROCESSING",
            snapshot,
          },
          { status: 504 }
        );
      }

      const safeReason =
        err instanceof FiberRpcError
          ? "Fiber node rejected this payout. Check channel liquidity and recipient invoice."
          : "Fiber node could not prepare this payout.";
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
