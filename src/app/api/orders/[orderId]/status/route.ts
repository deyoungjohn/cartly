import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  extractDownloadTokenFromRequest,
  verifyBuyerDownloadToken,
} from "@/lib/crypto/download-token";
import { unwrapPreimageFromStorage } from "@/lib/crypto/envelope";
import { getMasterKeyBuffer } from "@/lib/crypto/master-key";
import { createMerchantFiberClient } from "@/lib/fiber/client";
import { resolveOrderExplorerInfo } from "@/lib/fiber/explorer";
import { getActiveMerchant, getAppBaseUrl } from "@/lib/merchant-session";
import { sendOrderPaidEmails } from "@/lib/email";
import { dispatchOrderPaidWebhook } from "@/lib/webhooks";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await context.params;
    const order = await db.order.findUnique({
      where: { id: orderId },
      include: { product: true, merchant: true },
    });

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    let status = order.status;
    let fulfillmentStatus = order.fulfillmentStatus;
    let paidAt = order.paidAt;
    let channelFundingTxHash = order.channelFundingTxHash;
    let paymentDetected = Boolean(order.paymentAttemptKey);

    if (status === "PENDING") {
      let settledNow = false;

      let fnnChecked = false;
      if (process.env.MERCHANT_FNN_RPC_URL) {
        try {
          const merchantFnn = createMerchantFiberClient();
          const inv = await merchantFnn.getInvoice(order.paymentHash);
          fnnChecked = true;
          if (inv.status === "Paid") {
            settledNow = true;
            paymentDetected = true;
          } else if (inv.status === "Received") {
            paymentDetected = true;
          } else if (inv.status === "Expired") {
            await db.order.updateMany({
              where: { id: order.id, status: "PENDING" },
              data: {
                status: "EXPIRED",
                checkoutStage: "expired",
                checkoutHeartbeatAt: new Date(),
              },
            });
            status = "EXPIRED";
          } else if (inv.status === "Cancelled") {
            await db.order.updateMany({
              where: { id: order.id, status: "PENDING" },
              data: {
                status: "FAILED",
                checkoutStage: "failed",
                checkoutHeartbeatAt: new Date(),
              },
            });
            status = "FAILED";
          }
        } catch {
          // FNN daemon offline — fall through to demo/expiry handling below
        }
      }
      if (!fnnChecked && process.env.CARTLY_ALLOW_SIMULATED_SETTLEMENT === "true" && order.paymentAttemptKey) {
        // Explicit fallback when running without live FNN nodes
        settledNow = true;
        paymentDetected = true;
      } else if (!fnnChecked && order.expiresAt.getTime() <= Date.now()) {
        await db.order.updateMany({
          where: { id: order.id, status: "PENDING" },
          data: {
            status: "EXPIRED",
            checkoutStage: "expired",
            checkoutHeartbeatAt: new Date(),
          },
        });
        status = "EXPIRED";
      }

      if (settledNow) {
        const nextFulfillment =
          order.productType === "DIGITAL"
            ? "DELIVERED_CRYPTOGRAPHICALLY"
            : "AWAITING_SHIPMENT";
        const now = new Date();
        const explorerResolved = await resolveOrderExplorerInfo({
          asset: order.asset,
          channelFundingTxHash: order.channelFundingTxHash,
        });
        channelFundingTxHash = explorerResolved.channelFundingTxHash;

        // Idempotent transition guard: only ONE request wins PENDING -> PAID
        const transitioned = await db.order.updateMany({
          where: { id: order.id, status: "PENDING" },
          data: {
            status: "PAID",
            fulfillmentStatus: nextFulfillment,
            paidAt: now,
            channelFundingTxHash: channelFundingTxHash ?? undefined,
            checkoutStage: "completed",
            checkoutHeartbeatAt: now,
          },
        });

        status = "PAID";
        fulfillmentStatus = nextFulfillment;
        paidAt = now;

        if (transitioned.count === 1) {
          if (order.productType === "PHYSICAL" && order.product.stockCount !== null) {
            await db.product.updateMany({
              where: { id: order.productId, stockCount: { gt: 0 } },
              data: { stockCount: { decrement: 1 } },
            });
          }

          const receiptUrl = `${getAppBaseUrl()}/receipt/${order.id}`;
          void dispatchOrderPaidWebhook({
            orderId: order.id,
            targetUrl: order.merchant.webhookUrl,
            secret: order.merchant.webhookSecret,
            payload: {
              event: "order.paid",
              orderId: order.id,
              productId: order.productId,
              productType: order.productType,
              amount: order.amount,
              amountDisplay: order.amountDisplay,
              asset: order.asset,
              paymentHash: order.paymentHash,
              paidAt: now.toISOString(),
              receiptUrl,
              shippingAddress: order.shippingAddress ?? undefined,
            },
          });

          void sendOrderPaidEmails({
            merchantId: order.merchantId,
            merchantName: order.merchant.name,
            merchantEmail: order.merchant.email,
            notifyMerchantOnSale: order.merchant.notifyOnSale,
            orderId: order.id,
            productTitle: order.product.title,
            productType: order.productType,
            amountDisplay: order.amountDisplay,
            asset: order.asset,
            paymentHash: order.paymentHash,
            buyerEmail: order.buyerEmail,
            buyerName: order.buyerName,
          });
        }
      }
    }

    const explorerInfo = await resolveOrderExplorerInfo({
      asset: order.asset,
      channelFundingTxHash,
    });

    const baseResponse = {
      orderId: order.id,
      productType: order.productType,
      status,
      fulfillmentStatus,
      paymentDetected,
      paymentHash: order.paymentHash,
      explorerUrl: explorerInfo.explorerUrl,
      amountDisplay: order.amountDisplay,
      asset: order.asset,
      expiresAt: order.expiresAt.toISOString(),
      paidAt: paidAt?.toISOString() ?? null,
      checkoutStage: status === "PAID" ? "completed" : order.checkoutStage,
      receiptUrl: `/receipt/${order.id}`,
    };

    if (status === "PAID" && order.productType === "DIGITAL") {
      const suppliedToken = extractDownloadTokenFromRequest(req, order.id);
      let authorized = verifyBuyerDownloadToken(
        suppliedToken,
        order.downloadTokenHash
      );
      if (!authorized) {
        try {
          const { merchant, isDemo } = await getActiveMerchant();
          authorized = !isDemo && merchant.id === order.merchantId;
        } catch {
          authorized = false;
        }
      }

      if (authorized) {
        const masterKey = getMasterKeyBuffer();
        const preimage = unwrapPreimageFromStorage(
          order.encryptedPreimage,
          masterKey
        );
        return NextResponse.json({
          ...baseResponse,
          digitalUnlock: {
            preimage,
            wrappedFek: order.wrappedFek,
            blobUrl: `/api/orders/${order.id}/blob`,
            fileName: order.product.fileName,
            fileMimeType: order.product.fileMimeType,
            fileSha256: order.product.fileSha256,
          },
        });
      }
    }

    return NextResponse.json(baseResponse);
  } catch (err) {
    console.error("GET /api/orders/[orderId]/status failed:", err);
    return NextResponse.json(
      { error: "Failed to check order status" },
      { status: 500 }
    );
  }
}
