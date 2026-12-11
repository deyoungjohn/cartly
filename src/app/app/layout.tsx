import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DashboardShell } from "@/components/dashboard/sidebar";
import { getActiveMerchant } from "@/lib/merchant-session";

export const dynamic = "force-dynamic";

export default async function AppDashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  let shouldRedirectToOnboarding = false;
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
      emailVerified: true,
    },
  };

  try {
    const { merchant, isDemo } = await getActiveMerchant();
    if (!isDemo && !merchant.emailVerified) {
      shouldRedirectToOnboarding = true;
    }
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
        emailVerified: merchant.emailVerified,
      },
    };
  } catch {
    // Fallback when rendered without a database connection (e.g. build time)
  }

  if (shouldRedirectToOnboarding) {
    redirect("/onboarding");
  }

  return <DashboardShell initialSession={initialSession}>{children}</DashboardShell>;
}
