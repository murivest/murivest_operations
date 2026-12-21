import { createFileRoute } from "@tanstack/react-router";
import { InstitutionalRegister } from "@/components/app/InstitutionalRegister";
import { INSTITUTIONAL_CONFIGS } from "@/components/app/institutional-config";

export const Route = createFileRoute("/_authenticated/app/board-meetings")({
  component: () => <InstitutionalRegister config={INSTITUTIONAL_CONFIGS["board-meetings"]!} />,
});
