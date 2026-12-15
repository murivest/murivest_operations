// @ts-ignore Deno resolves URL imports; Node/TypeScript tooling may not.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
// @ts-ignore Deno resolves URL imports; Node/TypeScript tooling may not.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const getEnv = (name: string): string | undefined =>
  (globalThis as typeof globalThis & {
    Deno: { env: { get(name: string): string | undefined } }
  }).Deno.env.get(name)

import { normalizeEmail, normalizePhone, clientIp, findExistingAttempt } from './shared.ts'

// Pre-start gate for the public Interview Accelerator: the page asks whether
// this email / phone / device has already recorded an attempt. The actual
// enforcement happens again in submit-interview at submission time.
serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  try {
    const supabase = createClient(getEnv('SUPABASE_URL')!, getEnv('SUPABASE_SERVICE_ROLE_KEY')!)
    const body = await req.json().catch(() => ({}))
    const existing = await findExistingAttempt(supabase, {
      email: normalizeEmail(body.email),
      phoneNormalized: normalizePhone(body.phone),
      ip: clientIp(req),
      fingerprint: typeof body.fingerprint === 'string' ? body.fingerprint.slice(0, 128) : '',
    })
    if (existing) {
      return new Response(
        JSON.stringify({ allowed: false, reason: existing.reason, reference: existing.reference, submitted_at: existing.created_at }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }
    return new Response(JSON.stringify({ allowed: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err: any) {
    console.error('interview-access error:', err)
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
