import { createFileRoute } from "@tanstack/react-router";
import { InstitutionalRegister } from "@/components/app/InstitutionalRegister";
import { INSTITUTIONAL_CONFIGS } from "@/components/app/institutional-config";

export const Route = createFileRoute("/_authenticated/app/documents")({
  component: () => <InstitutionalRegister config={INSTITUTIONAL_CONFIGS['documents']!} />,
});
