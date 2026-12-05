import type { Metadata } from "next";
import { PaymentsView } from "@/components/dashboard/payments-view";
import { getInitialOverviewSnapshot } from "@/lib/dashboard/mock-data";

export const metadata: Metadata = {
  title: "Payments",
};

export default function PaymentsPage() {
  return <PaymentsView snapshot={getInitialOverviewSnapshot()} />;
}
