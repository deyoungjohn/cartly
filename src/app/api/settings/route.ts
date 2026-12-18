import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { generateEmailVerificationToken } from "@/lib/auth/email-verification";
import { db } from "@/lib/db";
import {
  getEmailFromAddress,
  isEmailProviderConfigured,
  sendEmailVerificationEmail,
} from "@/lib/email";
import {
  getActiveMerchant,
  getAppBaseUrl,
  getRegistrationWalletAddress,
  isAuthError,
  isValidWalletAddress,
  isWalletRegisteredMerchant,
  normalizeWalletAddress,
  requireAuthenticatedMerchant,
} from "@/lib/merchant-session";
import { checkRateLimit } from "@/lib/rate-limit";
import { assertSafeWebhookUrl } from "@/lib/webhooks";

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
    .url("Webhook URL must be a valid https:// URL")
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
        pendingEmail: isDemo ? null : merchant.pendingEmail ?? null,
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
    const generalRl = checkRateLimit({
      namespace: "settings:update",
      key: merchant.id,
      limit: 30,
      windowMs: 10 * 60 * 1000,
    });
    if (!generalRl.allowed) {
      return NextResponse.json(
        { error: "Too many settings updates. Please wait a moment and try again." },
        { status: 429, headers: { "Retry-After": String(generalRl.retryAfterSec) } }
      );
    }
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
        const taken = await db.merchant.findFirst({
          where: {
            OR: [
              { walletAddress: nextWallet },
              { authWalletAddress: nextWallet },
            ],
            NOT: { id: merchant.id },
          },
        });
        if (taken) {
          return NextResponse.json(
            { error: "That wallet address is already linked to another store." },
            { status: 409 }
          );
        }
      }
    }

    // Never commit an unverified email change directly to merchant.email;
    // store it in pendingEmail and send a verification token first.
    let nextPendingEmail: string | undefined = undefined;
    let verificationToken:
      | { rawToken: string; tokenHash: string; expiresAt: Date }
      | undefined = undefined;

    if (parsed.data.email !== undefined && parsed.data.email !== "") {
      const candidate = parsed.data.email;
      if (candidate !== merchant.email && candidate !== merchant.pendingEmail) {
        const emailRl = checkRateLimit({
          namespace: "settings:email-change",
          key: merchant.id,
          limit: 3,
          windowMs: 60 * 60 * 1000,
        });
        if (!emailRl.allowed) {
          return NextResponse.json(
            { error: "Too many email change requests. Please wait before trying again." },
            { status: 429, headers: { "Retry-After": String(emailRl.retryAfterSec) } }
          );
        }
        const taken = await db.merchant.findFirst({
          where: {
            OR: [{ email: candidate }, { pendingEmail: candidate }],
            NOT: { id: merchant.id },
          },
        });
        if (taken) {
          return NextResponse.json(
            { error: "That email is already registered to another merchant." },
            { status: 409 }
          );
        }
        nextPendingEmail = candidate;
        verificationToken = generateEmailVerificationToken();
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
        ...(nextPendingEmail && verificationToken
          ? {
              pendingEmail: nextPendingEmail,
              emailVerificationTokenHash: verificationToken.tokenHash,
              emailVerificationExpiresAt: verificationToken.expiresAt,
            }
          : {}),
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

    if (
      nextPendingEmail &&
      verificationToken &&
      !isPlaceholderEmail(nextPendingEmail)
    ) {
      const verifyUrl = `${getAppBaseUrl()}/onboarding?token=${verificationToken.rawToken}`;
      void sendEmailVerificationEmail({
        merchantId: updated.id,
        storeName: updated.name,
        toEmail: nextPendingEmail,
        verifyUrl,
      });
    }

    return NextResponse.json({
      pendingEmailVerification: Boolean(nextPendingEmail),
      merchant: {
        id: updated.id,
        name: updated.name,
        email: isPlaceholderEmail(updated.email) ? "" : updated.email,
        pendingEmail: updated.pendingEmail ?? null,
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
    if (isAuthError(err)) {
      return NextResponse.json(
        {
          error:
            err.status === 403
              ? err.message
              : "Sign in to your merchant workspace to update settings.",
        },
        { status: err.status }
      );
    }
    console.error("PATCH /api/settings failed:", err);
    return NextResponse.json({ error: "Failed to save settings" }, { status: 500 });
  }
}
