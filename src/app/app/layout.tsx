import type { ReactNode } from "react";
import { DashboardShell } from "@/components/dashboard/sidebar";
import { getActiveMerchant } from "@/lib/merchant-session";

export const dynamic = "force-dynamic";

export default async function AppDashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  let initialSession = {
    authenticated: false,
    isDemo: true,
    merchant: {
      id: "demo",
      name: "Nusantara Studio",
      email: "merchant@cartly.demo",
      slug: "nusantara-studio",
      walletAddress: null as string | null,
      fiberNodePubkey: null as string | null,
    },
  };

  try {
    const { merchant, isDemo } = await getActiveMerchant();
    initialSession = {
      authenticated: !isDemo,
      isDemo,
      merchant: {
        id: merchant.id,
        name: merchant.name,
        email: merchant.email,
        slug: merchant.slug,
        walletAddress: merchant.walletAddress,
        fiberNodePubkey: merchant.fiberNodePubkey,
      },
    };
  } catch {
    // Fallback when rendered without a database connection (e.g. build time)
  }

  return <DashboardShell initialSession={initialSession}>{children}</DashboardShell>;
}
