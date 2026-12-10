import { createFileRoute } from "@tanstack/react-router";

import { WebsiteInquiriesPage } from "@/components/app/WebsiteInquiriesPage";

export const Route = createFileRoute("/_authenticated/app/website-inquiries")({
  component: WebsiteInquiriesPage,
});
