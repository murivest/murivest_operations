import { createFileRoute } from "@tanstack/react-router";

import { CommissionManagementPage } from "@/components/revenue/CommissionManagementPage";

export const Route = createFileRoute("/_authenticated/app/admin/commission")({
  component: CommissionManagementPage,
});
