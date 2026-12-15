// @ts-ignore Deno resolves URL imports; Node/TypeScript tooling may not.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
// @ts-ignore Deno resolves URL imports; Node/TypeScript tooling may not.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
// @ts-ignore Deno resolves URL imports; Node/TypeScript tooling may not.
import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface EmailQueueItem {
  id: string
  recipient_id: string | null
  // External recipients (e.g. interview candidates without an account yet):
  // when recipient_email is set it wins over the profile lookup.
  recipient_email: string | null
  recipient_name: string | null
  type: string
  title: string
  body: string | null
  module: string | null
  record_id: string | null
  created_at: string
}

interface Profile {
  id: string
  email: string
  full_name: string
  email_notifications: boolean
}

interface EmailHtmlParams {
  recipientName: string
  title: string
  body: string | null
  module: string | null
  recordId: string | null
  type: string
  systemUrl: string
  logoUrl: string
}

const getEnv = (name: string): string | undefined =>
  (globalThis as typeof globalThis & {
    Deno: { env: { get(name: string): string | undefined } }
  }).Deno.env.get(name)

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = getEnv('SUPABASE_URL')!
    const supabaseServiceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY')!
    const smtpHost = getEnv('SMTP_HOST')
    const smtpPort = Number(getEnv('SMTP_PORT') ?? '465')
    const smtpUser = getEnv('SMTP_USER')
    const smtpPass = getEnv('SMTP_PASS')
    const smtpSecure = getEnv('SMTP_SECURE')
    const senderName = getEnv('SMTP_SENDER_NAME') ?? 'Murivest Admin Operations'
    const appUrl = getEnv('APP_URL') || 'https://operations.murivest.com'
    // PNG (not WebP): Outlook desktop clients do not render WebP images.
    const logoUrl = `${appUrl}/icons/app-icon-192x192.png`

    if (!smtpHost || !smtpUser || !smtpPass) {
      console.error('SMTP_HOST / SMTP_USER / SMTP_PASS not configured')
      return new Response(JSON.stringify({ error: 'Email service not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Gmail rewrites the From header to the authenticated account, so the
    // sender address must be SMTP_USER or a verified "Send mail as" alias.
    const smtp = new SMTPClient({
      connection: {
        hostname: smtpHost,
        port: smtpPort,
        tls: smtpSecure ? smtpSecure !== 'false' : smtpPort === 465,
        auth: { username: smtpUser, password: smtpPass },
      },
    })

    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // Auth: notification-cron calls with the service-role key; app clients
    // flush the queue with the signed-in user's JWT. Reject anything else.
    const authHeader = req.headers.get('Authorization') ?? ''
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''
    let authorized = bearer.length > 0 && bearer === supabaseServiceKey
    if (!authorized && bearer) {
      const { data: { user } } = await supabase.auth.getUser(bearer)
      authorized = Boolean(user)
    }
    if (!authorized) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    // Get pending emails from queue
    const { data: queueItems, error: queueError } = await supabase
      .from('email_queue')
      .select('*')
      .is('sent_at', null)
      .order('created_at', { ascending: true })
      .limit(50)

    if (queueError) throw queueError
    if (!queueItems || queueItems.length === 0) {
      return new Response(JSON.stringify({ sent: 0, message: 'No pending emails' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      })
    }

    let sentCount = 0
    const errors: string[] = []

    for (const item of queueItems as EmailQueueItem[]) {
      try {
        // External recipient (candidate emails): deliver directly to the
        // queued address without a profile/preference lookup.
        if (item.recipient_email) {
          const emailHtml = buildEmailHtml({
            recipientName: item.recipient_name || 'Candidate',
            title: item.title,
            body: item.body,
            module: item.module,
            recordId: item.record_id,
            type: item.type,
            systemUrl: `${appUrl}/app/${item.module}`,
            logoUrl
          })
          const emailText = buildEmailText({
            recipientName: item.recipient_name || 'Candidate',
            title: item.title,
            body: item.body,
            module: item.module,
            recordId: item.record_id,
            type: item.type,
            systemUrl: `${appUrl}/app/${item.module}`,
            logoUrl
          })
          await smtp.send({
            from: `${senderName} <${smtpUser}>`,
            to: item.recipient_email,
            subject: `[Murivest] ${item.title}`,
            html: emailHtml,
            content: emailText,
          })
          await supabase.from('email_queue').update({ sent_at: new Date().toISOString() }).eq('id', item.id)
          sentCount++
          await new Promise(r => setTimeout(r, 100))
          continue
        }

        // Get recipient profile
        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('email, full_name, email_notifications')
          .eq('id', item.recipient_id)
          .single()

        if (profileError) throw profileError
        // Formal HR warnings (and post-28-day weekly reminders) are always
        // delivered — they are queued unconditionally by the login-check RPC
        // precisely because they must reach the staff member.
        const isMandatoryAlert = item.type === 'hr_login_warning' || item.type === 'login_reminder_weekly'
        if (!profile || (!profile.email_notifications && !isMandatoryAlert)) {
          // Mark as sent (skip)
          await supabase.from('email_queue').update({ sent_at: new Date().toISOString() }).eq('id', item.id)
          continue
        }

        const recipientEmail = (profile as Profile).email
        const recipientName = (profile as Profile).full_name || 'Team Member'

        // Build email content
        const emailHtml = buildEmailHtml({
          recipientName,
          title: item.title,
          body: item.body,
          module: item.module,
          recordId: item.record_id,
          type: item.type,
          systemUrl: `${appUrl}/app/${item.module}`,
          logoUrl
        })
        const emailText = buildEmailText({
          recipientName,
          title: item.title,
          body: item.body,
          module: item.module,
          recordId: item.record_id,
          type: item.type,
          systemUrl: `${appUrl}/app/${item.module}`,
          logoUrl
        })

        // Send via SMTP
        await smtp.send({
          from: `${senderName} <${smtpUser}>`,
          to: recipientEmail,
          subject: `[Murivest] ${item.title}`,
          html: emailHtml,
          content: emailText,
        })

        // Mark as sent
        await supabase.from('email_queue').update({ sent_at: new Date().toISOString() }).eq('id', item.id)
        sentCount++

        // Small delay to avoid rate limits
        await new Promise(r => setTimeout(r, 100))

      } catch (err: any) {
        console.error(`Failed to send email ${item.id}:`, err)
        errors.push(`${item.id}: ${err.message}`)
      }
    }

    await smtp.close()

    return new Response(JSON.stringify({ 
      sent: sentCount, 
      failed: errors.length,
      errors: errors.length > 0 ? errors : undefined
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  } catch (err: any) {
    console.error('Edge function error:', err)
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function moduleLabelFor(module: string | null): string {
  const moduleLabels: Record<string, string> = {
    inquiries: 'Inquiries',
    calls: 'Call Log',
    appointments: 'Appointments',
    followups: 'Follow-ups',
    tasks: 'Tasks',
    properties: 'Properties',
    correspondence: 'Correspondence',
    escalations: 'Escalations',
    daily_reports: 'Daily Reports',
    outcomes: 'Outcome Briefs',
    training: 'Training Academy',
    onboarding: 'Engagement Form & Onboarding',
    notifications: 'Notifications',
    settings: 'Settings'
  }
  return module ? moduleLabels[module] || module : 'System'
}

function typeLabelFor(type: string): string {
  const typeLabels: Record<string, string> = {
    new_inquiry: 'New Inquiry Received',
    task_assigned: 'Task Assigned',
    task_comment: 'New Task Comment',
    task_overdue: 'Task Overdue',
    task_deadline: 'Task Deadline Approaching',
    escalation_created: 'New Escalation',
    escalation_assigned: 'Escalation Assigned',
    escalation_resolved: 'Escalation Resolved',
    appointment_reminder: 'Appointment Scheduled',
    appointment_updated: 'Appointment Update',
    followup_due: 'Follow-up Due',
    followup_overdue: 'Follow-up Overdue',
    daily_report_submitted: 'Daily Report Submitted',
    property_review_completed: 'Property Review Completed',
    property_correction_requested: 'Property Correction Requested',
    outcome_assigned: 'Outcome Brief Assigned',
    outcome_started: 'Work Started on Outcome Brief',
    outcome_submitted: 'Outcome Submitted for Verification',
    outcome_reviewed: 'Outcome Brief Reviewed',
    outcome_update: 'Progress Update on Outcome Brief',
    outcome_cancelled: 'Outcome Brief Cancelled',
    training_assigned: 'New Training Assigned',
    training_completed: 'Training Module Completed',
    deal_revenue_verified: 'Deal Revenue Verified',
    deal_revenue_reversed: 'Deal Attribution Reversed',
    onboarding_verified: 'Engagement Form Verified',
    onboarding_rejected: 'Engagement Form Returned for Correction',
    login_reminder: 'Login Reminder',
    login_reminder_weekly: 'Weekly Login Reminder',
    login_reminder_weekly_2: 'Second Login Reminder',
    hr_login_warning: 'HR Warning — Login Required',
    hr_login_warning_staff: 'HR Warning Issued to Staff Member',
    md_audit_create: 'Record Created',
    md_audit_edit: 'Record Updated',
    md_audit_archive: 'Record Archived',
    md_audit_delete: 'Deletion Requested',
    interview_received: 'Application Received — Assessment Result',
    interview_submission: 'New Interview Accelerator Result',
    interview_rejected: 'Interview Outcome',
    interview_accepted: 'Interview Outcome — Account Setup'
  }
  return typeLabels[type] || type.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())
}

function buildEmailText({ recipientName, title, body, module, type, systemUrl }: EmailHtmlParams): string {
  const lines = [
    `Dear ${recipientName},`,
    '',
    title,
    body ? `\n${body}` : '',
    '',
    `Module: ${moduleLabelFor(module)}`,
    `Type: ${typeLabelFor(type)}`,
    '',
    'Open in Murivest Internal Operations:',
    systemUrl,
    '',
    '— Murivest Group Ltd (confidential, internal use only)',
  ]
  // Quoted-printable transports encode leading/trailing spaces as "=20",
  // which some mail clients display literally — strip line-edge whitespace.
  return lines.join('\n').split('\n').map((l) => l.trim()).join('\n')
}

function buildEmailHtml({ recipientName, title, body, module, type, systemUrl, logoUrl }: EmailHtmlParams): string {
  const moduleLabel = moduleLabelFor(module)
  const typeLabel = typeLabelFor(type)
  const settingsUrl = systemUrl.includes('/app/')
    ? systemUrl.split('/app/')[0] + '/app/settings'
    : systemUrl
  const isHrWarning = type === 'hr_login_warning' || type === 'hr_login_warning_staff'
  const isLoginAlert = isHrWarning || type.startsWith('login_reminder')
  const alertStrip = isLoginAlert
    ? `<tr><td style="background-color: ${isHrWarning ? '#fee2e2' : '#dbeafe'}; color: ${isHrWarning ? '#991b1b' : '#1e40af'}; padding: 12px 32px; text-align: center; font-size: 13px; font-weight: 700; letter-spacing: 0.03em;">${
        isHrWarning
          ? 'HR DEPARTMENT — FORMAL WARNING: PLEASE LOG IN TO MURIVEST INTERNAL OPERATIONS IMMEDIATELY'
          : 'MURIVEST INTERNAL OPERATIONS — PLEASE LOG IN AND STAY UPDATED'
      }</td></tr>`
    : ''

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #e8eef5; font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Arial, sans-serif; color: #1e293b;">
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0;">${escapeHtml(title)} — Murivest Internal Operations</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #e8eef5; padding: 24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width: 600px; max-width: 100%; background-color: #ffffff; border: 1px solid #d7e1ee; border-radius: 10px; overflow: hidden;">
        <!-- Header -->
        <tr><td style="background-color: #eff6ff; border-bottom: 3px solid #2563eb; padding: 26px 32px; text-align: center;">
          <img src="${escapeHtml(logoUrl)}" width="52" height="52" alt="Murivest" style="display: block; margin: 0 auto 10px; width: 52px; height: 52px; border: 0;">
          <div style="font-size: 20px; font-weight: 700; letter-spacing: 0.22em; color: #1e3a8a;">MURIVEST</div>
          <div style="margin-top: 4px; font-size: 11px; letter-spacing: 0.18em; text-transform: uppercase; color: #5b8cc4;">Internal Operations</div>
        </td></tr>
        ${alertStrip}
        <!-- Content -->
        <tr><td style="padding: 30px 34px 0;">
          <p style="margin: 0 0 18px; font-size: 16px; line-height: 1.5; color: #334155;">Dear ${escapeHtml(recipientName)},</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr><td style="background-color: #eff6ff; border-left: 4px solid #2563eb; border-radius: 0 8px 8px 0; padding: 20px 22px;">
              <h2 style="margin: 0 0 10px; font-size: 19px; line-height: 1.35; font-weight: 700; color: #1e3a8a;">${escapeHtml(title)}</h2>
              ${body ? `<p style="margin: 0; font-size: 15px; line-height: 1.65; color: #334155;">${escapeHtml(body).replace(/\n/g, '<br>')}</p>` : ''}
            </td></tr>
          </table>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top: 22px; font-size: 13px;">
            <tr>
              <td style="padding: 9px 0; border-bottom: 1px solid #e2e8f0; color: #64748b; text-transform: uppercase; letter-spacing: 0.08em; font-size: 11px; font-weight: 600; width: 130px;">Module</td>
              <td style="padding: 9px 0; border-bottom: 1px solid #e2e8f0; color: #1e293b; font-weight: 600;">${escapeHtml(moduleLabel)}</td>
            </tr>
            <tr>
              <td style="padding: 9px 0; color: #64748b; text-transform: uppercase; letter-spacing: 0.08em; font-size: 11px; font-weight: 600;">Type</td>
              <td style="padding: 9px 0; color: #1e293b; font-weight: 600;">${escapeHtml(typeLabel)}</td>
            </tr>
          </table>
        </td></tr>
        <!-- Call to action -->
        <tr><td align="center" style="padding: 28px 34px 4px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius: 8px; background-color: #2563eb;">
            <a href="${escapeHtml(systemUrl)}" style="display: inline-block; padding: 14px 34px; font-size: 15px; font-weight: 600; color: #ffffff; text-decoration: none; border-radius: 8px;">View in Murivest System</a>
          </td></tr></table>
        </td></tr>
        <tr><td style="padding: 18px 34px 30px; text-align: center;">
          <p style="margin: 0; font-size: 12px; line-height: 1.6; color: #64748b;">
            This is an automated notification from Murivest Internal Operations.<br>
            <a href="${escapeHtml(settingsUrl)}" style="color: #2563eb; text-decoration: underline;">Manage your notification preferences</a>
          </p>
        </td></tr>
        <!-- Footer -->
        <tr><td style="background-color: #f1f5f9; border-top: 1px solid #dbe4f0; padding: 16px 32px; text-align: center;">
          <p style="margin: 0; font-size: 11px; line-height: 1.6; letter-spacing: 0.06em; color: #64748b;">MURIVEST GROUP LTD &mdash; CONFIDENTIAL<br>Internal use only. Do not forward without authorization.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>
  `.trim()
  // Strip per-line leading/trailing whitespace: quoted-printable transports
  // encode those spaces as "=20", which some mail clients display literally.
  return html.split('\n').map((l) => l.trim()).filter(Boolean).join('')
}