import { createFileRoute } from "@tanstack/react-router";

import { PerformanceOverviewPage } from "@/components/revenue/AdminDashboardPages";

export const Route = createFileRoute("/_authenticated/app/admin/performance")({
  component: PerformanceOverviewPage,
});
