import { createFileRoute } from "@tanstack/react-router";

import { MyCareerPage } from "@/components/revenue/EmployeePortalPages";

export const Route = createFileRoute("/_authenticated/app/my-performance/career")({
  component: MyCareerPage,
});
