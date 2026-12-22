import { createFileRoute } from "@tanstack/react-router";

import { RevenueAttributionWorkspace } from "@/components/revenue/RevenueAttributionWorkspace";

export const Route = createFileRoute("/_authenticated/app/admin/deals")({
  component: () => <RevenueAttributionWorkspace mode="deals" />,
});
