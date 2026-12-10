import type { Metadata } from "next";
import { PayoutsView } from "@/components/dashboard/payouts-view";
import { getLivePayoutsSnapshot } from "@/lib/payouts/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Refunds & payouts",
};

export default async function PayoutsPage() {
  const snapshot = await getLivePayoutsSnapshot();
  return <PayoutsView snapshot={snapshot} />;
}
