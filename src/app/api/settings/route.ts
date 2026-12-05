import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getEmailFromAddress, isEmailProviderConfigured } from "@/lib/email";
import {
  getOrCreateDefaultMerchant,
  isValidWalletAddress,
  normalizeWalletAddress,
} from "@/lib/merchant-session";

export const runtime = "nodejs";

const updateSettingsSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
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
  webhookUrl: z
    .string()
    .trim()
    .url("Webhook URL must be a valid http(s) URL")
    .or(z.literal(""))
    .nullable()
    .optional(),
  rotateWebhookSecret: z.boolean().optional(),
});

export async function GET() {
  try {
    const merchant = await getOrCreateDefaultMerchant();
    const [recentDeliveries, recentEmails] = await Promise.all([
      db.webhookDelivery.findMany({
        where: { order: { merchantId: merchant.id } },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
      db.emailLog.findMany({
        where: { merchantId: merchant.id },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
    ]);

    return NextResponse.json({
      merchant: {
        id: merchant.id,
        name: merchant.name,
        email: merchant.email,
        slug: merchant.slug,
        walletAddress: merchant.walletAddress,
        fiberNodePubkey: merchant.fiberNodePubkey,
        webhookUrl: merchant.webhookUrl,
        webhookSecret: merchant.webhookSecret,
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
    const message = err instanceof Error ? err.message : "Failed to load settings";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const merchant = await getOrCreateDefaultMerchant();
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

    const updated = await db.merchant.update({
      where: { id: merchant.id },
      data: {
        name: parsed.data.name ?? undefined,
        walletAddress: nextWallet,
        fiberNodePubkey:
          parsed.data.fiberNodePubkey !== undefined
            ? parsed.data.fiberNodePubkey || null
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

    return NextResponse.json({
      merchant: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        slug: updated.slug,
        walletAddress: updated.walletAddress,
        fiberNodePubkey: updated.fiberNodePubkey,
        webhookUrl: updated.webhookUrl,
        webhookSecret: updated.webhookSecret,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save settings";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
