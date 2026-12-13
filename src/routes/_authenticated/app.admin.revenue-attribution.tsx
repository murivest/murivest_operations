import { createFileRoute, Link } from "@tanstack/react-router";

import { useAuth } from "@/lib/auth";
import { RevenueAdmin } from "@/components/training/RevenueAdmin";
import { EmptyState, PageHeader, Panel } from "@/components/app/ui-kit";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/app/admin/revenue-attribution")({
  component: RevenueAttributionPage,
});

function RevenueAttributionPage() {
  const { can } = useAuth();
  const canManage = can("training.manage");
  const isAdmin = can("training.admin");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Revenue & commission attribution"
        description="Log deals and allocate employee shares from Murivest's revenue. Submitted attributions are verified from the Deal verification page (administrators only)."
        actions={
          isAdmin ? (
            <Button asChild size="sm" variant="outline">
              <Link to="/app/admin/training">Review submitted deals</Link>
            </Button>
          ) : undefined
        }
      />

      {canManage ? (
        <Panel
          title="Log a deal"
          description="Select the revenue source to apply its fee terms; employee shares are allocated from what Murivest earns and enter the verification queue as pending."
        >
          <RevenueAdmin />
        </Panel>
      ) : (
        <EmptyState
          message="This section is for administrators."
          hint="Revenue & commission attribution is available to roles with training management permission. Verified revenue from submitted deals counts toward leaderboard ranks."
        />
      )}
    </div>
  );
}
