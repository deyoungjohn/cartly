import type { Metadata } from "next";
import { PayoutsView } from "@/components/dashboard/payouts-view";
import { getInitialPayoutsSnapshot } from "@/lib/dashboard/mock-data";

export const metadata: Metadata = {
  title: "Refunds & payouts",
};

export default function PayoutsPage() {
  return <PayoutsView snapshot={getInitialPayoutsSnapshot()} />;
}
