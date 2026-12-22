import { createFileRoute } from "@tanstack/react-router";

import { RevenueCollectionsPage } from "@/components/revenue/RevenueCollectionsPage";

export const Route = createFileRoute("/_authenticated/app/admin/revenue-collections")({
  component: RevenueCollectionsPage,
});
