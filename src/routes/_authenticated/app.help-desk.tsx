import { createFileRoute } from "@tanstack/react-router";
import { InstitutionalRegister } from "@/components/app/InstitutionalRegister";
import { INSTITUTIONAL_CONFIGS } from "@/components/app/institutional-config";

export const Route = createFileRoute("/_authenticated/app/help-desk")({
  component: () => <InstitutionalRegister config={INSTITUTIONAL_CONFIGS["help-desk"]!} />,
});
