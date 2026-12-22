import { createFileRoute } from "@tanstack/react-router";

import { EmployeePerformancePage } from "@/components/revenue/AdminPeoplePages";

export const Route = createFileRoute("/_authenticated/app/admin/employee-performance")({
  component: EmployeePerformancePage,
});
