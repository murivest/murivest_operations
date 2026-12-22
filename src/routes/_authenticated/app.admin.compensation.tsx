import { createFileRoute } from "@tanstack/react-router";

import { CompensationAdminPage } from "@/components/revenue/AdminPeoplePages";

export const Route = createFileRoute("/_authenticated/app/admin/compensation")({
  component: CompensationAdminPage,
});
