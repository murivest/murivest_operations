import { createFileRoute } from "@tanstack/react-router";

import { DepartmentPerformancePage } from "@/components/revenue/AdminDashboardPages";

export const Route = createFileRoute("/_authenticated/app/admin/department-performance")({
  component: DepartmentPerformancePage,
});
