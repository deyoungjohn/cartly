import { randomBytes } from "node:crypto";
import type { Merchant } from "@prisma/client";
import { db } from "@/lib/db";

const DEFAULT_MERCHANT_SLUG = "nusantara-studio";

/**
 * Returns the active merchant workspace, creating the default demo merchant
 * on first boot so the dashboard and checkout APIs work immediately.
 */
export async function getOrCreateDefaultMerchant(): Promise<Merchant> {
  const existing = await db.merchant.findUnique({
    where: { slug: DEFAULT_MERCHANT_SLUG },
  });
  if (existing) return existing;

  return db.merchant.create({
    data: {
      name: "Nusantara Studio",
      email: "merchant@cartly.demo",
      passwordHash: "demo-workspace-no-password",
      slug: DEFAULT_MERCHANT_SLUG,
      webhookSecret: randomBytes(32).toString("hex"),
    },
  });
}

export function getAppBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(
    /\/+$/,
    ""
  );
}
