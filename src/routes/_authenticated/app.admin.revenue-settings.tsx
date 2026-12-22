import { createFileRoute } from "@tanstack/react-router";

import { RevenueSettingsPage } from "@/components/revenue/AdminPeoplePages";

export const Route = createFileRoute("/_authenticated/app/admin/revenue-settings")({
  component: RevenueSettingsPage,
});
