import { createFileRoute } from "@tanstack/react-router";

import { TargetsAdminPage } from "@/components/revenue/AdminPeoplePages";

export const Route = createFileRoute("/_authenticated/app/admin/targets")({
  component: TargetsAdminPage,
});
