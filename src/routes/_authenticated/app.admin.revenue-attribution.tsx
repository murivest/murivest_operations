import { createFileRoute } from "@tanstack/react-router";

import { RevenueAttributionWorkspace } from "@/components/revenue/RevenueAttributionWorkspace";

export const Route = createFileRoute("/_authenticated/app/admin/revenue-attribution")({
  component: RevenueAttributionWorkspace,
});
