// @ts-ignore Deno resolves URL imports; Node/TypeScript tooling may not.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
// @ts-ignore Deno resolves URL imports; Node/TypeScript tooling may not.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  normalizeEmail,
  normalizePhone,
  clientIp,
  findExistingAttempt,
} from '../interview-access/shared.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const getEnv = (name: string): string | undefined =>
  (globalThis as typeof globalThis & {
    Deno: { env: { get(name: string): string | undefined } }
  }).Deno.env.get(name)

// Sole submission path for the public Interview Accelerator (the table has no
// anon INSERT grant). Enforces one attempt per candidate: before inserting it
// checks email, normalised phone, device fingerprint and network IP against
// existing submissions and returns 409 {error:'duplicate', ...} on a match.
serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  try {
    const supabase = createClient(getEnv('SUPABASE_URL')!, getEnv('SUPABASE_SERVICE_ROLE_KEY')!)
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ error: 'invalid payload' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const email = normalizeEmail(body.email)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return new Response(JSON.stringify({ error: 'valid email required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const identity = {
      email,
      phoneNormalized: normalizePhone(body.phone),
      ip: clientIp(req),
      fingerprint: typeof body.device_fingerprint === 'string' ? body.device_fingerprint.slice(0, 128) : '',
    }

    const existing = await findExistingAttempt(supabase, identity)
    if (existing) {
      return new Response(
        JSON.stringify({ error: 'duplicate', reason: existing.reason, reference: existing.reference, submitted_at: existing.created_at }),
        { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    const { data, error } = await supabase
      .from('interview_submissions')
      .insert({
        reference: typeof body.reference === 'string' ? body.reference.slice(0, 64) : null,
        full_name: typeof body.full_name === 'string' ? body.full_name : '',
        email,
        phone: typeof body.phone === 'string' ? body.phone : null,
        phone_normalized: identity.phoneNormalized || null,
        has_laptop: body.has_laptop === true,
        score: Number(body.score) || 0,
        total_possible: Number(body.total_possible) || 90,
        percentage: Number(body.percentage) || 0,
        band: typeof body.band === 'string' ? body.band : null,
        section_scores: Array.isArray(body.section_scores) ? body.section_scores : [],
        answers: body.answers && typeof body.answers === 'object' ? body.answers : {},
        duration_seconds: Number(body.duration_seconds) || null,
        user_agent: typeof body.user_agent === 'string' ? body.user_agent.slice(0, 512) : '',
        violations: Array.isArray(body.violations) ? body.violations : [],
        ip_address: identity.ip || null,
        device_fingerprint: identity.fingerprint || null,
      })
      .select('id, reference, created_at')
      .single()

    if (error) {
      // Unique-index race (email/phone already recorded): report as duplicate.
      if ((error as { code?: string }).code === '23505') {
        const dup = await findExistingAttempt(supabase, identity)
        if (dup) {
          return new Response(
            JSON.stringify({ error: 'duplicate', reason: dup.reason, reference: dup.reference, submitted_at: dup.created_at }),
            { status: 409, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
          )
        }
      }
      console.error('submit-interview insert failed:', error)
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ ok: true, id: data.id, reference: data.reference, created_at: data.created_at }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err: any) {
    console.error('submit-interview error:', err)
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
