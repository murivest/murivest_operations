import { createFileRoute } from "@tanstack/react-router";

import { MyTargetsPage } from "@/components/revenue/EmployeePortalPages";

export const Route = createFileRoute("/_authenticated/app/my-performance/targets")({
  component: MyTargetsPage,
});
