import { createFileRoute } from "@tanstack/react-router";

import { MyStatementsPage } from "@/components/revenue/EmployeePortalPages";

export const Route = createFileRoute("/_authenticated/app/my-performance/statements")({
  component: MyStatementsPage,
});
