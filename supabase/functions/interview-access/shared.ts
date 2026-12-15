// Shared one-attempt identity helpers for the Interview Accelerator gates.

export function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

export function normalizePhone(value: unknown): string {
  const digits = typeof value === 'string' ? value.replace(/\D/g, '') : ''
  // Normalise Kenyan formats: +2547…, 2547… and 07… all become 07…
  if (digits.length === 12 && digits.startsWith('254')) return '0' + digits.slice(3)
  return digits
}

export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for') ?? ''
  const raw = fwd.split(',')[0]?.trim() || req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || ''
  return /^[\w.:-]+$/.test(raw) ? raw : ''
}

export async function findExistingAttempt(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  id: { email: string; phoneNormalized: string; ip: string; fingerprint: string },
) {
  const checks: { reason: string; column: string; value: string }[] = []
  if (id.email) checks.push({ reason: 'email', column: 'email', value: id.email })
  if (id.phoneNormalized) checks.push({ reason: 'phone', column: 'phone_normalized', value: id.phoneNormalized })
  if (id.fingerprint) checks.push({ reason: 'device', column: 'device_fingerprint', value: id.fingerprint })
  if (id.ip) checks.push({ reason: 'network', column: 'ip_address', value: id.ip })

  for (const c of checks) {
    const { data, error } = await supabase
      .from('interview_submissions')
      .select('id, reference, created_at')
      .eq(c.column, c.value)
      .limit(1)
      .maybeSingle()
    if (error) {
      // Never fail silently: a missing grant/column must be visible in logs.
      console.error(`findExistingAttempt: ${c.column} lookup failed`, error)
      continue
    }
    if (data) return { reason: c.reason, id: data.id, reference: data.reference, created_at: data.created_at }
  }
  return null
}
