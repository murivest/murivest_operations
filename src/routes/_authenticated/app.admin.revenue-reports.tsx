import { createFileRoute } from "@tanstack/react-router";

import { FinancialReportsPage } from "@/components/revenue/AdminDashboardPages";

export const Route = createFileRoute("/_authenticated/app/admin/revenue-reports")({
  component: FinancialReportsPage,
});
