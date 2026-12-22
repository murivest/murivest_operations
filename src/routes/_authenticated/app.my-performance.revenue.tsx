import { createFileRoute } from "@tanstack/react-router";

import { MyRevenueContributionPage } from "@/components/revenue/EmployeePortalPages";

export const Route = createFileRoute("/_authenticated/app/my-performance/revenue")({
  component: MyRevenueContributionPage,
});
