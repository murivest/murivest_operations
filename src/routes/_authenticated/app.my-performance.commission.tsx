import { createFileRoute } from "@tanstack/react-router";

import { MyCommissionPage } from "@/components/revenue/EmployeePortalPages";

export const Route = createFileRoute("/_authenticated/app/my-performance/commission")({
  component: MyCommissionPage,
});
