import type { Metadata } from "next";
import { OverviewView } from "@/components/dashboard/overview-view";
import { getInitialOverviewSnapshot } from "@/lib/dashboard/mock-data";

export const metadata: Metadata = {
  title: "Overview",
};

export default function AppIndexPage() {
  return <OverviewView snapshot={getInitialOverviewSnapshot()} />;
}
