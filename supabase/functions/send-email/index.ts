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
  recipient_kind: 'external' | 'staff_account' | null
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
        // queued address without a profile/preference lookup. Staff aliases
        // deliberately stay in the profile-aware branch below so disabling
        // email notifications also stops copies to the second address.
        if (item.recipient_email && (item.recipient_kind === 'external' || !item.recipient_id)) {
          const emailHtml = buildEmailHtml({
            recipientName: item.recipient_name || 'Candidate',
            title: item.title,
            body: item.body,
            module: item.module,
            recordId: item.record_id,
            type: item.type,
            systemUrl: moduleUrlFor(appUrl, item.module, item.record_id),
            logoUrl
          })
          const emailText = buildEmailText({
            recipientName: item.recipient_name || 'Candidate',
            title: item.title,
            body: item.body,
            module: item.module,
            recordId: item.record_id,
            type: item.type,
            systemUrl: moduleUrlFor(appUrl, item.module, item.record_id),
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
          .select('email, full_name')
          .eq('id', item.recipient_id)
          .single()

        if (profileError) throw profileError
        // Formal HR warnings (and post-28-day weekly reminders) are always
        // delivered — they are queued unconditionally by the login-check RPC
        // precisely because they must reach the staff member.
        // Every staff notification is emailed to the primary address and
        // every registered secondary alias; no profile preference can stop it.
        if (!profile) {
          // Mark as sent (skip)
          await supabase.from('email_queue').update({ sent_at: new Date().toISOString() }).eq('id', item.id)
          continue
        }

        const recipientEmail = item.recipient_email || (profile as Profile).email
        const recipientName = item.recipient_name || (profile as Profile).full_name || 'Team Member'

        // Build email content
        const emailHtml = buildEmailHtml({
          recipientName,
          title: item.title,
          body: item.body,
          module: item.module,
          recordId: item.record_id,
          type: item.type,
          systemUrl: moduleUrlFor(appUrl, item.module, item.record_id),
          logoUrl
        })
        const emailText = buildEmailText({
          recipientName,
          title: item.title,
          body: item.body,
          module: item.module,
          recordId: item.record_id,
          type: item.type,
          systemUrl: moduleUrlFor(appUrl, item.module, item.record_id),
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
    settings: 'Settings',
    wallet: 'Wallet',
    work_log: 'Work Log',
    deals: 'Transactions & Deals',
    revenue: 'Revenue & Performance',
    attribution: 'Revenue Attribution',
    collections: 'Revenue Collection',
    commission: 'Commission Management',
    compensation: 'Compensation & Payroll',
    payroll: 'Compensation & Payroll',
    targets: 'Targets & KPIs',
    performance: 'Employee Performance',
    career: 'Career Progression',
    users: 'Staff & Roles',
    approvals: 'Audit & Approvals',
    audit: 'Audit Logs',
    revenue_settings: 'Commission Policies & Settings'
  }
  return module ? moduleLabels[module] || module : 'System'
}

function moduleUrlFor(appUrl: string, module: string | null, recordId: string | null): string {
  const paths: Record<string, string> = {
    tasks: recordId ? `/app/tasks/${recordId}` : '/app/tasks',
    inquiries: recordId ? `/app/inquiries/${recordId}` : '/app/inquiries',
    appointments: recordId ? `/app/appointments/${recordId}` : '/app/appointments',
    properties: recordId ? `/app/properties/${recordId}` : '/app/properties',
    outcomes: '/app/outcomes',
    followups: '/app/followups',
    escalations: '/app/escalations',
    training: '/app/training',
    onboarding: '/app/onboarding',
    website_inquiries: '/app/website-inquiries',
    contacts: '/app/contacts',
    investors: '/app/admin/investors',
    subscriptions: '/app/website/subscriptions',
    commission: '/app/my-performance/commission',
    collections: '/app/admin/revenue-collections',
    revenue: '/app/admin/performance',
    attribution: '/app/admin/revenue-attribution',
    deals: '/app/admin/deals',
    compensation: '/app/my-performance/statements',
    payroll: '/app/my-performance/statements',
    targets: '/app/my-performance/targets',
    performance: '/app/my-performance',
    career: '/app/my-performance/career',
    wallet: '/app/wallet',
    work_log: '/app/work-log',
    users: '/app/users',
    approvals: '/app/admin/revenue-audit',
    audit: '/app/audit-log',
    settings: '/app/settings',
    revenue_settings: '/app/admin/revenue-settings'
  }
  return `${appUrl}${(module && paths[module]) || '/app/notifications'}`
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
    interview_accepted: 'Interview Outcome — Account Setup',
    commission_payment_recorded: 'Commission Payment Recorded',
    commission_payment_reversed: 'Commission Payment Reversed',
    commission_eligible: 'Commission Calculated',
    commission_approval_required: 'Commission Awaiting Approval',
    commission_approved: 'Commission Approved',
    commission_rejected: 'Commission Rejected',
    commission_reversed: 'Commission Reversed',
    commission_disputed: 'Commission Disputed',
    commission_reversal_recorded: 'Commission Reversal Recorded',
    work_log_claim_submitted: 'Work Log / Payment Claim Submitted',
    revenue_collection_claimed: 'Payment Recorded — Awaiting Verification',
    revenue_collection_submitted: 'Payment Record Submitted',
    revenue_collection_verified: 'Payment Verified',
    revenue_collection_disputed: 'Payment Disputed',
    revenue_collection_reversed: 'Payment Reversed',
    compensation_record_added: 'Compensation Record Added',
    compensation_payment_recorded: 'Compensation Payment Recorded',
    compensation_record_approved: 'Compensation Record Approved',
    compensation_record_rejected: 'Compensation Record Rejected',
    compensation_agreement_submitted: 'Compensation Agreement Submitted',
    compensation_agreement_approved: 'Compensation Agreement Approved',
    compensation_agreement_rejected: 'Compensation Agreement Rejected',
    target_assigned: 'Target Assigned',
    target_updated: 'Target Updated',
    performance_review_recorded: 'Performance Review Recorded',
    performance_review_completed: 'Performance Review Completed',
    performance_review_updated: 'Performance Review Updated',
    career_review_submitted: 'Career Review Submitted',
    promotion_review_submitted: 'Promotion Review Submitted',
    promotion_approved: 'Promotion Approved',
    promotion_rejected: 'Promotion Not Approved',
    career_review_updated: 'Career Review Updated',
    deal_created: 'New Deal Created',
    deal_stage_changed: 'Deal Status Updated',
    attribution_submitted: 'Attribution Schedule Submitted',
    attribution_approved: 'Attribution Approved',
    attribution_rejected: 'Attribution Returned',
    invoice_issued: 'Invoice Issued',
    revenue_source_updated: 'Revenue Source Updated',
    approval_requested: 'Approval Requested',
    approval_request_submitted: 'Approval Request Submitted',
    approval_request_approved: 'Approval Request Approved',
    approval_request_rejected: 'Approval Request Rejected',
    staff_account_created: 'Staff Account Created',
    staff_profile_updated: 'Staff Profile Updated',
    staff_role_changed: 'Staff Role Updated',
    wallet_payment: 'Wallet Payment Recorded'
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

function buildEmailHtml({ recipientName, title, body, module, type, systemUrl }: EmailHtmlParams): string {
  const moduleLabel = moduleLabelFor(module)
  const typeLabel = typeLabelFor(type)
  const settingsUrl = systemUrl.includes('/app/')
    ? systemUrl.split('/app/')[0] + '/app/settings'
    : systemUrl
  const isHrWarning = type === 'hr_login_warning' || type === 'hr_login_warning_staff'
  const isLoginAlert = isHrWarning || type.startsWith('login_reminder')
  const alertStrip = isLoginAlert
    ? `<tr><td style="background-color: ${isHrWarning ? '#fbe9e9' : '#faf0dd'}; color: ${isHrWarning ? '#8f1d1d' : '#7c5c15'}; border-bottom: 1px solid ${isHrWarning ? '#eec9c9' : '#e8d5ae'}; padding: 12px 36px; text-align: center; font-family: Arial, Helvetica, sans-serif; font-size: 12px; font-weight: 700; letter-spacing: 0.04em;">${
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
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>Murivest</title>
</head>
<body style="margin:0;padding:0;background-color:#F2F1EC;-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(title)} — Murivest Internal Operations</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F2F1EC;">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;background-color:#FAF9F6;border:1px solid #E3E0D8;">
<tr><td style="background-color:#0E2A1C;padding:26px 36px;">
<div style="font-family:Georgia,'Times New Roman',serif;font-size:19px;letter-spacing:5px;color:#FAF9F6;">MURIVEST</div>
<div style="margin-top:7px;width:40px;height:2px;background-color:#B8956B;"></div>
<div style="margin-top:10px;font-family:Arial,Helvetica,sans-serif;font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#8FA295;">Internal Operations</div>
</td></tr>
${alertStrip}
<tr><td style="padding:36px;">
<h1 style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-size:21px;line-height:1.4;color:#1B4332;font-weight:normal;">${escapeHtml(title)}</h1>
<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.8;color:#33322D;"><p style="margin:0 0 16px;">${escapeHtml(recipientName)},</p>${body ? `<p style="margin:0 0 16px;">${escapeHtml(body).replace(/\n/g, '<br>')}</p>` : ''}</div>
<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#6B6B60;">${escapeHtml(moduleLabel)} &middot; ${escapeHtml(typeLabel)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:30px 0 10px;">
<tr><td style="background-color:#1B4332;">
<a href="https://murivest.com" style="display:inline-block;padding:14px 34px;font-family:Arial,Helvetica,sans-serif;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#FAF9F6;text-decoration:none;border:1px solid #1B4332;">MURIVEST</a>
</td></tr>
</table>
<p style="margin:4px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.7;color:#6B6B60;">This is an automated notification from Murivest Internal Operations.</p>
</td></tr>
<tr><td style="background-color:#F4F2EC;border-top:1px solid #E3E0D8;padding:24px 36px;">
<p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.75;color:#6B6B60;">
Murivest Group Ltd &middot; 4th Avenue Parklands, Diamond Plaza, Nairobi &middot; Principal offices: Nairobi &middot; London<br>
This message and any attachments are confidential and intended solely for the named recipient. If you have received it in error, please notify office@murivest.com and delete it; you must not disclose or use its contents.<br>
<a href="${escapeHtml(settingsUrl)}" style="color:#1B4332;text-decoration:underline;">Manage your notification preferences</a>
</p>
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