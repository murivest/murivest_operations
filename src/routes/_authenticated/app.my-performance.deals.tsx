import { createFileRoute } from "@tanstack/react-router";

import { MyDealsAttributionPage } from "@/components/revenue/EmployeePortalPages";

export const Route = createFileRoute("/_authenticated/app/my-performance/deals")({
  component: MyDealsAttributionPage,
});
