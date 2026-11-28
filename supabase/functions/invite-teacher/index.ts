import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return respond({ error: 'Authentication is required.' }, 401)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond({ error: 'The invitation service is not configured.' }, 500)
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: userData, error: authError } = await userClient.auth.getUser(authorization.slice(7))
  if (authError || !userData.user) return respond({ error: 'The current session is invalid.' }, 401)

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: actor, error: actorError } = await adminClient
    .from('profiles')
    .select('id, institution_id, role, status')
    .eq('id', userData.user.id)
    .maybeSingle()

  if (actorError) return respond({ error: actorError.message }, 500)
  if (!actor || actor.role !== 'admin' || actor.status !== 'active') {
    return respond({ error: 'Only an active institution administrator can invite teachers.' }, 403)
  }

  const { data: institutions, error: institutionError } = await adminClient
    .from('institutions')
    .select('id')
    .is('deleted_at', null)
    .limit(2)

  if (institutionError) return respond({ error: institutionError.message }, 500)
  if (institutions.length !== 1 || institutions[0].id !== actor.institution_id) {
    return respond(
      { error: 'Teacher invitations require institution-aware auth provisioning for this multi-institution database.' },
      409,
    )
  }

  let input: {
    firstName?: string
    lastName?: string
    email?: string
    departmentId?: string
    title?: string | null
  }
  try {
    input = await request.json()
  } catch {
    return respond({ error: 'A valid JSON request body is required.' }, 400)
  }

  const firstName = input.firstName?.trim()
  const lastName = input.lastName?.trim()
  const email = input.email?.trim().toLowerCase()
  const departmentId = input.departmentId
  const title = input.title?.trim() || null

  if (!firstName || firstName.length > 80 || !lastName || lastName.length > 80) {
    return respond({ error: 'First and last names are required and must be 80 characters or fewer.' }, 400)
  }
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return respond({ error: 'A valid email address is required.' }, 400)
  }
  if (!departmentId) return respond({ error: 'A department is required.' }, 400)
  if (title && title.length > 120) return respond({ error: 'Job title must be 120 characters or fewer.' }, 400)

  const { data: department, error: departmentError } = await adminClient
    .from('departments')
    .select('id')
    .eq('id', departmentId)
    .eq('institution_id', actor.institution_id)
    .maybeSingle()

  if (departmentError) return respond({ error: departmentError.message }, 500)
  if (!department) return respond({ error: 'The selected department was not found.' }, 400)

  const { data: existingProfile, error: existingProfileError } = await adminClient
    .from('profiles')
    .select('id')
    .eq('institution_id', actor.institution_id)
    .ilike('email', email)
    .maybeSingle()

  if (existingProfileError) return respond({ error: existingProfileError.message }, 500)
  if (existingProfile) return respond({ error: 'An account with this email already exists.' }, 409)

  const { data: inviteData, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(email, {
    data: { role: 'teacher', first_name: firstName, last_name: lastName },
  })

  if (inviteError) return respond({ error: inviteError.message }, 400)
  if (!inviteData.user) return respond({ error: 'The invitation did not create an account.' }, 500)

  const { error: metadataError } = await adminClient.auth.admin.updateUserById(inviteData.user.id, {
    app_metadata: { ...inviteData.user.app_metadata, institution_id: actor.institution_id, role: 'teacher' },
  })
  const { error: profileError } = await adminClient
    .from('profiles')
    .update({ department_id: departmentId, title })
    .eq('id', inviteData.user.id)
    .eq('institution_id', actor.institution_id)

  if (metadataError || profileError) {
    await adminClient.auth.admin.deleteUser(inviteData.user.id)
    return respond({ error: metadataError?.message ?? profileError?.message ?? 'Could not finish teacher provisioning.' }, 500)
  }

  return respond({ ok: true })
})
