-- ============================================================================
-- ClassTrack · 20261128000003 Attendance Management, 3s QR Rotation & Session Spec
-- ============================================================================

-- 1. Ensure Realtime is enabled on attendance and sessions
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.attendance;
    alter publication supabase_realtime add table public.sessions;
  end if;
exception when others then
  null; -- Ignore if already added
end $$;

-- Drop functions before recreating with expanded OUT parameters / return types
drop function if exists public.rpc_issue_qr_token(uuid);
drop function if exists public.rpc_check_in(text);
drop function if exists public.rpc_current_session(uuid);
drop function if exists public.rpc_get_session_attendance_history(uuid);

-- 2. Dynamic QR Token Issuer (Strict 3-second token TTL)
create or replace function public.rpc_issue_qr_token(p_session_id uuid)
returns table (token text, expires_at timestamptz, code text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_session public.sessions;
  v_raw text;
  v_ttl int := 3; -- 3 seconds rotation as required
  v_expires timestamptz;
  v_short_code text;
begin
  select * into v_session from public.sessions where id = p_session_id;
  if not found then raise exception 'session_not_found' using errcode = 'P0002'; end if;
  if not public.can_manage_session(p_session_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_session.status <> 'live' or not v_session.qr_enabled then
    raise exception 'qr_unavailable' using errcode = 'P0001';
  end if;

  v_raw := encode(extensions.gen_random_bytes(24), 'hex'); -- 192 bits of cryptographic entropy
  v_expires := now() + make_interval(secs => v_ttl);
  v_short_code := upper(substring(v_raw from 1 for 8));

  insert into public.qr_tokens (institution_id, session_id, token_hash, issued_by, expires_at)
  values (v_session.institution_id, p_session_id,
          encode(extensions.sha256(convert_to(v_raw, 'UTF8')), 'hex'), auth.uid(), v_expires);

  -- Purge stale tokens older than 2 minutes
  delete from public.qr_tokens
   where session_id = p_session_id and expires_at < now() - interval '2 minutes';

  return query select v_raw, v_expires, v_short_code;
end $$;

-- 3. Check-In RPC with 2s Network Transit Grace Window & Strict Server Validation
create or replace function public.rpc_check_in(p_token text)
returns table (
  attendance_id uuid,
  status public.attendance_status,
  late_minutes int,
  checked_in_at timestamptz,
  session_id uuid,
  class_code text,
  class_title text
)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_now timestamptz := now();
  v_token public.qr_tokens;
  v_session public.sessions;
  v_inst public.institutions;
  v_student public.students;
  v_class public.classes;
  v_status public.attendance_status;
  v_late int := null;
  v_attendance_id uuid;
begin
  if p_token is null or length(btrim(p_token)) < 8 then
    raise exception 'invalid_or_expired_token' using errcode = 'P0001';
  end if;

  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  -- Match exact SHA-256 token hash (client token never trusted directly)
  -- 2-second grace period handles mobile network latency while preventing screenshot replay
  select * into v_token
  from public.qr_tokens
  where token_hash = encode(extensions.sha256(convert_to(btrim(p_token), 'UTF8')), 'hex')
    and expires_at > (v_now - interval '2 seconds')
  order by created_at desc
  for update skip locked;

  if not found then
    raise exception 'invalid_or_expired_token' using errcode = 'P0001';
  end if;

  select * into v_session from public.sessions where id = v_token.session_id;
  if not found or v_session.status <> 'live' or not v_session.qr_enabled then
    raise exception 'checkin_closed' using errcode = 'P0001';
  end if;

  select * into v_inst from public.institutions where id = v_session.institution_id;
  if v_now < v_session.starts_at - make_interval(mins => coalesce(v_inst.checkin_opens_minutes_before, 15))
     or v_now > v_session.ends_at + make_interval(mins => coalesce(v_inst.checkin_closes_minutes_after, 15)) then
    raise exception 'checkin_window_closed' using errcode = 'P0001';
  end if;

  -- Verify student exists and is actively enrolled in the session's class
  select st.* into v_student
  from public.students st
  join public.enrollments e on e.student_id = st.id
  where st.profile_id = auth.uid()
    and e.class_id = v_session.class_id
    and e.status = 'active'
    and e.deleted_at is null
    and st.deleted_at is null;

  if not found then
    raise exception 'not_enrolled' using errcode = '42501';
  end if;

  -- Prevent duplicate attendance
  if exists (
    select 1 from public.attendance
    where session_id = v_session.id and student_id = v_student.id
  ) then
    raise exception 'already_checked_in' using errcode = 'P0001';
  end if;

  -- Record token usage by this student to prevent token replay
  begin
    insert into public.qr_token_uses (institution_id, token_id, student_id)
    values (v_student.institution_id, v_token.id, v_student.id);
  exception when unique_violation then
    raise exception 'token_already_used' using errcode = 'P0001';
  end;

  -- Determine late status (server clock authority)
  if v_now <= v_session.starts_at + make_interval(mins => coalesce(v_inst.late_after_minutes, 5)) then
    v_status := 'present';
    v_late := null;
  else
    v_status := 'late';
    v_late := greatest(1, ceil(extract(epoch from (v_now - v_session.starts_at)) / 60)::int);
  end if;

  insert into public.attendance
    (institution_id, session_id, student_id, status, late_minutes, source, marked_by, marked_at)
  values
    (v_session.institution_id, v_session.id, v_student.id, v_status, v_late, 'qr', auth.uid(), v_now)
  returning id into v_attendance_id;

  select * into v_class from public.classes where id = v_session.class_id;

  return query select
    v_attendance_id,
    v_status,
    v_late,
    v_now,
    v_session.id,
    coalesce(v_class.code, ''),
    coalesce(v_class.title, '');
end $$;

-- 4. Current Session Detection with Africa/Casablanca Timezone & Overlapping Support
create or replace function public.rpc_current_session(p_teacher_id uuid default null)
returns table (
  session_id uuid,
  class_id uuid,
  class_code text,
  class_title text,
  starts_at timestamptz,
  ends_at timestamptz,
  room text,
  status public.session_status,
  is_live boolean
)
language sql stable security definer set search_path = public, pg_temp as $$
  select
    s.id as session_id,
    c.id as class_id,
    c.code as class_code,
    c.title as class_title,
    s.starts_at,
    s.ends_at,
    s.room,
    s.status,
    (s.status = 'live') as is_live
  from public.sessions s
  join public.classes c on c.id = s.class_id
  join public.institutions i on i.id = s.institution_id
  where s.institution_id = public.current_institution_id()
    and c.deleted_at is null
    and s.status in ('scheduled', 'live')
    and (
      s.status = 'live'
      or (
        now() between s.starts_at - make_interval(mins => coalesce(i.checkin_opens_minutes_before, 15))
                  and s.ends_at + make_interval(mins => coalesce(i.checkin_closes_minutes_after, 15))
      )
    )
    and (
      public.is_admin()
      or (public.is_teacher() and (s.teacher_id = auth.uid() or coalesce(p_teacher_id, auth.uid()) = auth.uid()))
    )
  order by
    case when s.status = 'live' then 0 else 1 end,
    s.starts_at asc;
$$;

-- 5. Session Attendance Audit History
create or replace function public.rpc_get_session_attendance_history(p_session_id uuid)
returns table (
  history_id bigint,
  attendance_id uuid,
  student_id uuid,
  student_name text,
  student_number text,
  actor_id uuid,
  actor_name text,
  action text,
  before_status text,
  after_status text,
  created_at timestamptz
)
language sql stable security definer set search_path = public, pg_temp as $$
  select
    h.id as history_id,
    h.attendance_id,
    h.student_id,
    (st.first_name || ' ' || st.last_name) as student_name,
    st.student_number,
    h.actor_id,
    coalesce(p.first_name || ' ' || p.last_name, 'System') as actor_name,
    h.action,
    (h.before_data ->> 'status') as before_status,
    (h.after_data ->> 'status') as after_status,
    h.created_at
  from public.attendance_history h
  join public.students st on st.id = h.student_id
  left join public.profiles p on p.id = h.actor_id
  where h.session_id = p_session_id
  order by h.created_at desc;
$$;

-- 6. Grant function permissions
grant execute on function public.rpc_issue_qr_token(uuid) to authenticated, service_role;
grant execute on function public.rpc_check_in(text) to authenticated, service_role;
grant execute on function public.rpc_current_session(uuid) to authenticated, service_role;
grant execute on function public.rpc_get_session_attendance_history(uuid) to authenticated, service_role;

-- 7. Schedule Rule Creator & Session Generator RPC
create or replace function public.rpc_create_schedule_session(
  p_class_id uuid,
  p_weekday smallint,
  p_start_time time,
  p_end_time time,
  p_room text default null
)
returns public.schedule_rules
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_inst uuid;
  v_class public.classes;
  v_cm_id uuid;
  v_module_id uuid;
  v_rule public.schedule_rules;
  v_term public.terms;
  v_from date;
  v_until date;
  v_now date := current_date;
  v_teacher_id uuid;
begin
  select * into v_class from public.classes where id = p_class_id;
  if not found then raise exception 'class_not_found' using errcode = 'P0002'; end if;

  v_inst := v_class.institution_id;
  v_teacher_id := coalesce(v_class.teacher_id, auth.uid());

  -- Ensure term dates
  select * into v_term from public.terms where institution_id = v_inst and is_active limit 1;
  if not found then
    select * into v_term from public.terms where institution_id = v_inst order by starts_on desc limit 1;
  end if;

  v_from := coalesce(v_term.starts_on, v_now);
  v_until := coalesce(v_term.ends_on, v_now + interval '120 days');

  -- Ensure class_modules row exists
  select id into v_cm_id from public.class_modules where class_id = p_class_id limit 1;
  if v_cm_id is null then
    select id into v_module_id from public.modules where institution_id = v_inst and owner_teacher_id = v_teacher_id limit 1;
    if v_module_id is null then
      select id into v_module_id from public.modules where institution_id = v_inst limit 1;
    end if;

    if v_module_id is null then
      insert into public.modules (institution_id, owner_teacher_id, code, title, credits, hours_total)
      values (v_inst, v_teacher_id, v_class.code, v_class.title, 3, 45)
      returning id into v_module_id;
    end if;

    insert into public.class_modules (institution_id, class_id, module_id)
    values (v_inst, p_class_id, v_module_id)
    on conflict (class_id, module_id) do update set id = class_modules.id
    returning id into v_cm_id;
  end if;

  -- Insert schedule rule
  insert into public.schedule_rules (
    institution_id, class_id, class_module_id, weekday,
    starts_at_time, ends_at_time, room, valid_from, valid_until,
    is_active, created_by
  ) values (
    v_inst, p_class_id, v_cm_id, p_weekday,
    p_start_time, p_end_time, coalesce(p_room, v_class.room), v_from, v_until,
    true, auth.uid()
  ) returning * into v_rule;

  -- Generate sessions for this class
  perform public.rpc_generate_sessions(p_class_id, v_from, v_until, false);

  return v_rule;
end $$;

grant execute on function public.rpc_create_schedule_session(uuid, smallint, time, time, text) to authenticated, service_role;
