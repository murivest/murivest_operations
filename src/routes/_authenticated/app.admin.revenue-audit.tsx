import { createFileRoute } from "@tanstack/react-router";

import { RevenueAuditPage } from "@/components/revenue/AdminDashboardPages";

export const Route = createFileRoute("/_authenticated/app/admin/revenue-audit")({
  component: RevenueAuditPage,
});
