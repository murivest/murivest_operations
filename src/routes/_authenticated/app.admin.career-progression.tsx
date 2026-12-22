import { createFileRoute } from "@tanstack/react-router";

import { CareerProgressionAdminPage } from "@/components/revenue/AdminPeoplePages";

export const Route = createFileRoute("/_authenticated/app/admin/career-progression")({
  component: CareerProgressionAdminPage,
});
