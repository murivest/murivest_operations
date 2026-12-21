import { createFileRoute } from "@tanstack/react-router";
import { CompanyFilesPage } from "@/components/app/CompanyFilesPage";

export const Route = createFileRoute("/_authenticated/app/company-files")({
  component: CompanyFilesPage,
});
