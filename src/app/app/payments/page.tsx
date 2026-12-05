import type { Metadata } from "next";
import { PaymentsView } from "@/components/dashboard/payments-view";
import { getLiveOverviewSnapshot } from "@/lib/dashboard/server-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Payments",
};

export default async function PaymentsPage() {
  const snapshot = await getLiveOverviewSnapshot();
  return <PaymentsView snapshot={snapshot} />;
}
