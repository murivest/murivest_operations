import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    
    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // Auth: the hosted schedule calls with the service-role key; the
    // operations app also triggers this opportunistically on open (throttled)
    // with the signed-in user's JWT. Anything else is rejected.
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

    const results: Record<string, number> = {}

    // 1. Check overdue tasks
    const { data: overdueTasks, error: taskError } = await supabase
      .rpc('check_overdue_tasks')
    if (taskError) console.error('Overdue tasks check failed:', taskError)
    else results.overdueTasks = 1

    // 2. Check due/overdue follow-ups
    const { data: dueFollowups, error: followupError } = await supabase
      .rpc('check_due_followups')
    if (followupError) console.error('Due follow-ups check failed:', followupError)
    else results.dueFollowups = 1

    // 3. Check appointment reminders (24h)
    const { data: apptReminders, error: apptError } = await supabase
      .rpc('check_appointment_reminders')
    if (apptError) console.error('Appointment reminders check failed:', apptError)
    else results.appointmentReminders = 1

    // 4. Staff app-activity accountability: reminders at 3d / 7d / 14d with no
    //    app interaction and the formal HR warning at 21d (also scheduled daily
    //    via pg_cron - running it here too is idempotent thanks to staff_login_alerts).
    const { error: loginError } = await supabase.rpc('run_staff_login_checks')
    if (loginError) console.error('Staff login checks failed:', loginError.message)
    else results.staffLoginChecks = 1

    // 4b. Social posting: morning reminder to the assigned associate listing
    //     platforms still missing this week (deduped to once per day in SQL;
    //     also queues the email + device push via notifications/push_queue).
    const { error: socialError } = await supabase.rpc('run_social_posting_reminders')
    if (socialError) console.error('Social posting reminders failed:', socialError.message)
    else results.socialPostingReminders = 1

    // 4c. Recurring operations reminders: tasks, outcomes and targets
    //     (due tomorrow / due today / overdue and target period milestones).
    //     Creates notifications, which automatically queue email + device push.
    const { data: recurringCount, error: recurringError } = await supabase.rpc('run_recurring_reminders')
    if (recurringError) console.error('Recurring reminders failed:', recurringError.message)
    else results.recurringReminders = Number(recurringCount ?? 0)

    // 5. Process email queue (trigger send-email function)
    // We'll call the send-email function via HTTP
    const sendEmailUrl = `${supabaseUrl}/functions/v1/send-email`
    const emailResponse = await fetch(sendEmailUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${supabaseServiceKey}`,
        'Content-Type': 'application/json'
      }
    })
    const emailResult = await emailResponse.json()
    results.emailsSent = emailResult.sent || 0

    // 6. Process device push queue (trigger send-push function) so task,
    // outcome, inquiry etc. reminders land in the OS notification bar/shade
    // on staff phones/computers, like social-media app notifications.
    try {
      const pushResponse = await fetch(`${supabaseUrl}/functions/v1/send-push`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${supabaseServiceKey}`,
          'Content-Type': 'application/json'
        }
      })
      const pushResult = await pushResponse.json()
      results.pushSent = pushResult.sent || 0
    } catch (pushErr) {
      console.error('Push dispatch failed:', pushErr)
    }

    return new Response(JSON.stringify({ 
      success: true, 
      results,
      timestamp: new Date().toISOString()
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })

  } catch (err) {
    console.error('Cron function error:', err)
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    })
  }
})