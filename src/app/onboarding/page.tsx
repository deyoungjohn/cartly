import type { Metadata } from "next";
import { OnboardingView } from "@/components/onboarding/onboarding-view";
import { getActiveMerchant } from "@/lib/merchant-session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Merchant Onboarding | Cartly",
  description:
    "Activate your merchant email address to access your Cartly dashboard and configure your non-custodial payout wallet.",
};

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  let initialSession = {
    authenticated: false,
    isDemo: true,
    merchant: {
      id: "demo",
      name: "Nusantara Studio",
      email: "merchant@cartly.demo",
      slug: "nusantara-studio",
      walletAddress: null as string | null,
      emailVerified: true,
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
        emailVerified: merchant.emailVerified,
      },
    };
  } catch {
    // Fallback when rendered without a database connection
  }

  return (
    <OnboardingView
      initialSession={initialSession}
      verificationToken={typeof token === "string" ? token : null}
    />
  );
}
