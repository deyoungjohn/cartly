import type { ReactNode } from "react";
import {
  DashboardSidebar,
  MobileTopBar,
} from "@/components/dashboard/sidebar";

export default function AppDashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh bg-bg text-fg">
      <DashboardSidebar />
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-3 sm:p-4">
        <MobileTopBar />
        <div className="mx-auto flex w-full min-w-0 max-w-[1180px] flex-col lg:px-4">
          <main className="min-w-0">{children}</main>
        </div>
      </div>
    </div>
  );
}
