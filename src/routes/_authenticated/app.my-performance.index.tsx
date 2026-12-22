import { createFileRoute } from "@tanstack/react-router";

import { MyPerformanceOverviewPage } from "@/components/revenue/EmployeePortalPages";

export const Route = createFileRoute("/_authenticated/app/my-performance/")({
  component: MyPerformanceOverviewPage,
});
