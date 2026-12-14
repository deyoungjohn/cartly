import { assertSafeWebhookUrl } from "@/lib/webhooks";
import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  getEmailFromAddress,
  isEmailProviderConfigured,
  sendNotificationEmailConfirmed,
} from "@/lib/email";
import {
  getActiveMerchant,
  getRegistrationWalletAddress,
  isValidWalletAddress,
  isWalletRegisteredMerchant,
  requireAuthenticatedMerchant,
  normalizeWalletAddress,
} from "@/lib/merchant-session";

export const runtime = "nodejs";

const updateSettingsSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  email: z
    .string()
    .trim()
    .email("Enter a valid notification email address")
    .toLowerCase()
    .or(z.literal(""))
    .optional(),
  notifyOnSale: z.boolean().optional(),
  webNotifySales: z.boolean().optional(),
  webNotifyShipments: z.boolean().optional(),
  webNotifyStock: z.boolean().optional(),
  webNotifyAccount: z.boolean().optional(),
  walletAddress: z
    .string()
    .trim()
    .refine((v) => v === "" || isValidWalletAddress(v), {
      message:
        "Payout wallet must be a valid EVM (0x...), CKB (ckt1.../ckb1...), or Fiber pubkey address",
    })
    .nullable()
    .optional(),
  fiberNodePubkey: z.string().trim().max(160).nullable().optional(),
  customFnnRpcUrl: z
    .string()
    .trim()
    .url("Custom Fiber Node RPC URL must be a valid https:// URL")
    .refine((v) => v.startsWith("https://"), {
      message: "Custom Fiber Node RPC URL must use https://",
    })
    .or(z.literal(""))
    .nullable()
    .optional(),
  webhookUrl: z
    .string()
    .trim()
    .url("Webhook URL must be a valid http(s) URL")
    .or(z.literal(""))
    .nullable()
    .optional(),
  rotateWebhookSecret: z.boolean().optional(),
});

function isPlaceholderEmail(email: string): boolean {
  return email.endsWith("@wallet.cartly.app") || email.endsWith("@cartly.demo");
}

export async function GET() {
  try {
    const { merchant, isDemo } = await getActiveMerchant();
    const [recentDeliveries, recentEmails] = isDemo
      ? [[], []]
      : await Promise.all([
          db.webhookDelivery.findMany({
            where: { order: { merchantId: merchant.id } },
            orderBy: { createdAt: "desc" },
            take: 10,
          }),
          db.emailLog.findMany({
            where: {
              merchantId: merchant.id,
              template: { not: "buyer_receipt" },
            },
            orderBy: { createdAt: "desc" },
            take: 15,
          }),
        ]);

    return NextResponse.json({
      isDemo,
      merchant: {
        id: merchant.id,
        name: merchant.name,
        email:
          isDemo || isPlaceholderEmail(merchant.email) ? "" : merchant.email,
        hasRealEmail: !isDemo && !isPlaceholderEmail(merchant.email),
        notifyOnSale: merchant.notifyOnSale,
        webNotifySales: merchant.webNotifySales,
        webNotifyShipments: merchant.webNotifyShipments,
        webNotifyStock: merchant.webNotifyStock,
        webNotifyAccount: merchant.webNotifyAccount,
        slug: merchant.slug,
        walletAddress: merchant.walletAddress,
        authWalletAddress: getRegistrationWalletAddress(merchant),
        isWalletRegistered: isWalletRegisteredMerchant(merchant),
        fiberNodePubkey: merchant.fiberNodePubkey,
        customFnnRpcUrl: isDemo ? null : merchant.customFnnRpcUrl,
        webhookUrl: isDemo ? null : merchant.webhookUrl,
        webhookSecret: isDemo ? null : merchant.webhookSecret,
      },
      emailProvider: {
        configured: isEmailProviderConfigured(),
        fromAddress: getEmailFromAddress(),
      },
      emailLogs: recentEmails.map((e) => ({
        id: e.id,
        orderId: e.orderId,
        toEmail: e.toEmail,
        subject: e.subject,
        template: e.template,
        status: e.status,
        providerId: e.providerId,
        error: e.error,
        createdAt: e.createdAt.toISOString(),
      })),
      deliveries: recentDeliveries.map((d) => ({
        id: d.id,
        orderId: d.orderId,
        event: d.event,
        targetUrl: d.targetUrl,
        statusCode: d.statusCode,
        lastError: d.lastError,
        createdAt: d.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error("GET /api/settings failed:", err);
    return NextResponse.json({ error: "Failed to load settings" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const merchant = await requireAuthenticatedMerchant();
    const body = await req.json();
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid settings" },
        { status: 400 }
      );
    }

    let nextWallet: string | null | undefined = undefined;
    if (parsed.data.walletAddress !== undefined) {
      nextWallet = parsed.data.walletAddress
        ? normalizeWalletAddress(parsed.data.walletAddress)
        : null;
      if (nextWallet) {
        const taken = await db.merchant.findUnique({
          where: { walletAddress: nextWallet },
        });
        if (taken && taken.id !== merchant.id) {
          return NextResponse.json(
            { error: "That wallet address is already linked to another store." },
            { status: 409 }
          );
        }
      }
    }

    let nextEmail: string | undefined = undefined;
    let newlyAddedRealEmail = false;
    if (parsed.data.email !== undefined && parsed.data.email !== "") {
      const candidate = parsed.data.email;
      if (candidate !== merchant.email) {
        const taken = await db.merchant.findUnique({
          where: { email: candidate },
        });
        if (taken && taken.id !== merchant.id) {
          return NextResponse.json(
            { error: "That email is already registered to another merchant." },
            { status: 409 }
          );
        }
        nextEmail = candidate;
        newlyAddedRealEmail = true;
      }
    }

    if (parsed.data.webhookUrl) {
      try {
        await assertSafeWebhookUrl(parsed.data.webhookUrl);
      } catch (err) {
        return NextResponse.json(
          {
            error:
              err instanceof Error
                ? err.message
                : "Webhook URL is not allowed",
          },
          { status: 400 }
        );
      }
    }

    if (parsed.data.customFnnRpcUrl) {
      try {
        await assertSafeWebhookUrl(parsed.data.customFnnRpcUrl);
      } catch (err) {
        return NextResponse.json(
          {
            error:
              err instanceof Error
                ? err.message
                : "Custom Fiber Node RPC URL is not allowed",
          },
          { status: 400 }
        );
      }
    }

    // Preserve legacy registration wallet in authWalletAddress before payout walletAddress changes
    const backfillAuthWallet =
      nextWallet !== undefined &&
      merchant.passwordHash === "wallet-authenticated" &&
      !merchant.authWalletAddress &&
      merchant.walletAddress
        ? merchant.walletAddress
        : undefined;

    const updated = await db.merchant.update({
      where: { id: merchant.id },
      data: {
        name: parsed.data.name ?? undefined,
        email: nextEmail,
        notifyOnSale: parsed.data.notifyOnSale ?? undefined,
        webNotifySales: parsed.data.webNotifySales ?? undefined,
        webNotifyShipments: parsed.data.webNotifyShipments ?? undefined,
        webNotifyStock: parsed.data.webNotifyStock ?? undefined,
        webNotifyAccount: parsed.data.webNotifyAccount ?? undefined,
        walletAddress: nextWallet,
        ...(backfillAuthWallet ? { authWalletAddress: backfillAuthWallet } : {}),
        fiberNodePubkey:
          parsed.data.fiberNodePubkey !== undefined
            ? parsed.data.fiberNodePubkey || null
            : undefined,
        customFnnRpcUrl:
          parsed.data.customFnnRpcUrl !== undefined
            ? parsed.data.customFnnRpcUrl || null
            : undefined,
        webhookUrl:
          parsed.data.webhookUrl !== undefined
            ? parsed.data.webhookUrl || null
            : undefined,
        webhookSecret: parsed.data.rotateWebhookSecret
          ? randomBytes(32).toString("hex")
          : undefined,
      },
    });

    // Edge case: existing wallet-first merchant adds a real email later.
    // Do NOT send a "Welcome new user!" email; send a concise confirmation instead.
    if (newlyAddedRealEmail && nextEmail && !isPlaceholderEmail(nextEmail)) {
      void sendNotificationEmailConfirmed({
        merchantId: updated.id,
        storeName: updated.name,
        toEmail: nextEmail,
      });
    }

    return NextResponse.json({
      merchant: {
        id: updated.id,
        name: updated.name,
        email: isPlaceholderEmail(updated.email) ? "" : updated.email,
        hasRealEmail: !isPlaceholderEmail(updated.email),
        notifyOnSale: updated.notifyOnSale,
        slug: updated.slug,
        walletAddress: updated.walletAddress,
        authWalletAddress: getRegistrationWalletAddress(updated),
        isWalletRegistered: isWalletRegisteredMerchant(updated),
        fiberNodePubkey: updated.fiberNodePubkey,
        customFnnRpcUrl: updated.customFnnRpcUrl,
        webhookUrl: updated.webhookUrl,
        webhookSecret: updated.webhookSecret,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === "AUTH_REQUIRED") {
      return NextResponse.json(
        { error: "Sign in to your merchant workspace to update settings." },
        { status: 401 }
      );
    }
    console.error("PATCH /api/settings failed:", err);
    return NextResponse.json({ error: "Failed to save settings" }, { status: 500 });
  }
}
