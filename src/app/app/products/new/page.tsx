import type { Metadata } from "next";
import { NewProductForm } from "@/components/dashboard/new-product-form";
import { PayoutWalletGate } from "@/components/dashboard/wallet-gate-card";
import { getActiveMerchant } from "@/lib/merchant-session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "New product",
};

export default async function NewProductPage() {
  try {
    const { merchant, isDemo } = await getActiveMerchant();
    if (!isDemo && !merchant.walletAddress) {
      return <PayoutWalletGate storeName={merchant.name} />;
    }
  } catch {
    // Allow build-time render
  }

  return <NewProductForm />;
}
