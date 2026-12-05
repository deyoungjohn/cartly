import type { Metadata } from "next";
import { OverviewView } from "@/components/dashboard/overview-view";
import { getLiveOverviewSnapshot } from "@/lib/dashboard/server-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Overview",
};

export default async function OverviewPage() {
  const snapshot = await getLiveOverviewSnapshot();
  return <OverviewView snapshot={snapshot} />;
}
