CREATE TABLE IF NOT EXISTS public.deals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_ref text NOT NULL UNIQUE,
  title text NOT NULL,
  client_name text,
  revenue_source text NOT NULL CHECK (
    revenue_source IN (
      'property_sale',
      'lease',
      'tenant_viewing',
      'buyer_viewing',
      'auction_buyer_representation',
      'other_buyer_service'
    )
  ),
  transaction_value numeric(14, 2) NOT NULL DEFAULT 0 CHECK (transaction_value >= 0),
  fee_basis numeric(14, 2) NOT NULL CHECK (fee_basis >= 0),
  commission_rate numeric(8, 6) NOT NULL CHECK (commission_rate >= 0),
  company_revenue numeric(14, 2) GENERATED ALWAYS AS (fee_basis * commission_rate) STORED,
  deal_lead uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  deal_lead_rank integer NOT NULL DEFAULT 1,
  stage text NOT NULL DEFAULT 'origination',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.deal_attributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (
    role IN (
      'origination',
      'investor_acquisition',
      'client_conversion',
      'deal_execution',
      'negotiation',
      'closing'
    )
  ),
  share numeric(5, 4) NOT NULL CHECK (share > 0 AND share <= 1),
  attributed_revenue numeric(14, 2) NOT NULL DEFAULT 0 CHECK (attributed_revenue >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'reversed')),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_deals_source_created
  ON public.deals (revenue_source, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_deal_attributions_user_status
  ON public.deal_attributions (user_id, status);
CREATE INDEX IF NOT EXISTS idx_deal_attributions_deal
  ON public.deal_attributions (deal_id);

GRANT SELECT, INSERT, UPDATE ON public.deals TO authenticated;
GRANT ALL ON public.deals TO service_role;
ALTER TABLE public.deals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deals training managers" ON public.deals
  FOR ALL TO authenticated
  USING (public.can('training.manage'))
  WITH CHECK (public.can('training.manage'));

GRANT SELECT, INSERT, UPDATE ON public.deal_attributions TO authenticated;
GRANT ALL ON public.deal_attributions TO service_role;
ALTER TABLE public.deal_attributions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deal attributions training managers" ON public.deal_attributions
  FOR ALL TO authenticated
  USING (public.can('training.manage'))
  WITH CHECK (public.can('training.manage'));
