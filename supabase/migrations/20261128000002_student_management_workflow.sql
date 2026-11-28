-- ============================================================================
-- ClassTrack · 20261128000002 Student Management Workflow (Existing vs New)
-- 
-- 1. Updates handle_new_user() trigger to automatically link existing student
--    records (profile_id is null) when a student registers.
-- 2. rpc_search_student_to_enroll: Search for students by email/number within
--    institution (only role = 'student').
-- 3. rpc_enroll_existing_student: Enroll an existing student in a class.
-- 4. rpc_create_new_student: Create a new academic student record (profile_id = null)
--    and enroll them in a class, preventing teacher/admin emails.
-- ============================================================================

-- 1. UPDATE AUTH TRIGGER TO LINK EXISTING STUDENT RECORDS
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_inst uuid;
  v_role public.user_role;
  v_first text;
  v_last text;
  v_existing_student_id uuid;
begin
  v_inst := nullif(new.raw_app_meta_data ->> 'institution_id', '')::uuid;

  if v_inst is null then
    select i.id into v_inst
    from public.institutions i
    where i.deleted_at is null
    order by i.created_at, i.id
    limit 1;

    if v_inst is null then
      raise exception 'No active institution is configured for account registration';
    end if;

    if exists (
      select 1
      from public.institutions i
      where i.deleted_at is null and i.id <> v_inst
    ) then
      raise exception 'Account registration requires a trusted institution assignment';
    end if;
  elsif not exists (
    select 1
    from public.institutions i
    where i.id = v_inst and i.deleted_at is null
  ) then
    raise exception 'The assigned institution is not active';
  end if;

  if new.raw_app_meta_data ->> 'role' = 'admin' then
    v_role := 'admin';
  elsif new.raw_user_meta_data ->> 'role' = 'teacher' then
    v_role := 'teacher';
  else
    v_role := 'student';
  end if;

  v_first := coalesce(nullif(new.raw_user_meta_data ->> 'first_name', ''), 'New');
  v_last := coalesce(nullif(new.raw_user_meta_data ->> 'last_name', ''), 'User');

  insert into public.profiles (id, institution_id, role, first_name, last_name, email, status)
  values (
    new.id,
    v_inst,
    v_role,
    v_first,
    v_last,
    new.email,
    case when v_role = 'admin' then 'invited'::public.profile_status else 'active'::public.profile_status end
  )
  on conflict (id) do nothing;

  -- STUDENT LINKING / CREATION
  if v_role = 'student' then
    -- Check if an unlinked academic student record already exists for this email
    select s.id into v_existing_student_id
    from public.students s
    where s.institution_id = v_inst
      and lower(s.email) = lower(new.email)
      and s.deleted_at is null
      and s.profile_id is null
    order by s.created_at desc
    limit 1;

    if v_existing_student_id is not null then
      -- Securely link the existing academic record to the newly registered profile
      update public.students
      set profile_id = new.id,
          first_name = coalesce(nullif(first_name, ''), v_first),
          last_name = coalesce(nullif(last_name, ''), v_last),
          updated_at = now()
      where id = v_existing_student_id;
    else
      -- Insert a new student record only if not already linked
      insert into public.students (
        institution_id, profile_id, student_number, first_name, last_name, email, program, year_level
      )
      values (
        v_inst,
        new.id,
        'STU-' || substr(new.id::text, 1, 8),
        v_first,
        v_last,
        new.email,
        'BSc',
        1
      )
      on conflict (profile_id) do nothing;
    end if;
  end if;

  return new;
end $$;

-- 2. SEARCH FOR STUDENTS TO ENROLL (AUTHORIZATION-PROTECTED, ONLY ROLE = 'student')
create or replace function public.rpc_search_student_to_enroll(
  p_institution_id uuid,
  p_search text,
  p_class_id uuid default null
)
returns table (
  student_id uuid,
  profile_id uuid,
  student_number text,
  first_name text,
  last_name text,
  email text,
  program text,
  year_level int,
  already_enrolled boolean,
  current_class_name text,
  has_account boolean
)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_term text;
begin
  -- Caller must belong to institution
  if not (
    public.is_admin()
    or (public.is_teacher() and public.current_institution_id() = p_institution_id)
  ) then
    raise exception 'Unauthorized to search students';
  end if;

  v_term := trim(lower(p_search));
  if length(v_term) < 2 then
    return;
  end if;

  return query
  with candidate_students as (
    -- 1. Existing academic records in public.students
    select
      st.id as st_id,
      st.profile_id as st_profile_id,
      st.student_number as st_number,
      st.first_name as st_first,
      st.last_name as st_last,
      st.email as st_email,
      st.program as st_program,
      st.year_level as st_year,
      (st.profile_id is not null) as st_has_account
    from public.students st
    where st.institution_id = p_institution_id
      and st.deleted_at is null
      and (
        lower(st.email) = v_term
        or lower(st.email) like v_term || '%'
        or lower(st.student_number) = v_term
        or lower(st.student_number) like v_term || '%'
        or lower(st.first_name || ' ' || st.last_name) like '%' || v_term || '%'
      )

    union

    -- 2. Profiles that are students but don't have a student record yet
    select
      null::uuid as st_id,
      p.id as st_profile_id,
      ('STU-' || substr(p.id::text, 1, 8)) as st_number,
      p.first_name as st_first,
      p.last_name as st_last,
      p.email as st_email,
      'General' as st_program,
      1 as st_year,
      true as st_has_account
    from public.profiles p
    where p.institution_id = p_institution_id
      and p.deleted_at is null
      and p.status = 'active'
      and p.role = 'student'  -- STRICT: NEVER TEACHER OR ADMIN
      and (
        lower(p.email) = v_term
        or lower(p.email) like v_term || '%'
        or lower(p.first_name || ' ' || p.last_name) like '%' || v_term || '%'
      )
      and not exists (
        select 1 from public.students st2
        where st2.institution_id = p_institution_id
          and (st2.profile_id = p.id or lower(st2.email) = lower(p.email))
          and st2.deleted_at is null
      )
  )
  select
    cs.st_id as student_id,
    cs.st_profile_id as profile_id,
    cs.st_number as student_number,
    cs.st_first as first_name,
    cs.st_last as last_name,
    cs.st_email as email,
    cs.st_program as program,
    cs.st_year as year_level,
    coalesce(
      exists (
        select 1 from public.enrollments e
        where e.student_id = cs.st_id
          and e.class_id = p_class_id
          and e.status = 'active'
          and e.deleted_at is null
      ),
      false
    ) as already_enrolled,
    (
      select c.title
      from public.enrollments e2
      join public.classes c on c.id = e2.class_id
      where e2.student_id = cs.st_id
        and e2.status = 'active'
        and e2.deleted_at is null
      limit 1
    ) as current_class_name,
    cs.st_has_account as has_account
  from candidate_students cs
  limit 15;
end;
$$;

grant execute on function public.rpc_search_student_to_enroll(uuid, text, uuid) to authenticated;

-- 3. ENROLL AN EXISTING STUDENT (CASE A)
create or replace function public.rpc_enroll_existing_student(
  p_institution_id uuid,
  p_class_id uuid,
  p_student_id uuid default null,
  p_profile_id uuid default null
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_student_id uuid := p_student_id;
  v_enrollment_id uuid;
  v_existing_profile record;
  v_result jsonb;
begin
  if not (public.is_admin() or public.can_manage_class(p_class_id)) then
    raise exception 'Unauthorized to enroll students in this class';
  end if;

  -- If student record doesn't exist yet, but profile_id is given (Case A: registered student without academic record)
  if v_student_id is null and p_profile_id is not null then
    select * into v_existing_profile
    from public.profiles
    where id = p_profile_id
      and institution_id = p_institution_id
      and role = 'student'
      and deleted_at is null;

    if not found then
      raise exception 'Student profile not found or user is not a student';
    end if;

    select id into v_student_id
    from public.students
    where institution_id = p_institution_id
      and (profile_id = p_profile_id or lower(email) = lower(v_existing_profile.email))
      and deleted_at is null
    limit 1;

    if v_student_id is null then
      insert into public.students (
        institution_id, profile_id, student_number, first_name, last_name, email, program, year_level
      )
      values (
        p_institution_id,
        p_profile_id,
        'STU-' || substr(p_profile_id::text, 1, 8),
        v_existing_profile.first_name,
        v_existing_profile.last_name,
        v_existing_profile.email,
        'BSc',
        1
      )
      returning id into v_student_id;
    else
      update public.students
      set profile_id = p_profile_id
      where id = v_student_id and profile_id is null;
    end if;
  end if;

  if v_student_id is null then
    raise exception 'Valid student identifier is required for enrollment';
  end if;

  -- Check if already actively enrolled in this class
  if exists (
    select 1 from public.enrollments
    where class_id = p_class_id
      and student_id = v_student_id
      and status = 'active'
      and deleted_at is null
  ) then
    raise exception 'Student is already actively enrolled in this class';
  end if;

  -- A student can have at most one active class enrollment in this institution
  -- Move previous active enrollment to dropped
  update public.enrollments
  set status = 'dropped', updated_at = now()
  where student_id = v_student_id
    and status = 'active'
    and deleted_at is null;

  -- Insert new active enrollment
  insert into public.enrollments (institution_id, class_id, student_id, status)
  values (p_institution_id, p_class_id, v_student_id, 'active')
  on conflict (class_id, student_id)
  do update set status = 'active', deleted_at = null
  returning id into v_enrollment_id;

  select jsonb_build_object(
    'enrollment_id', v_enrollment_id,
    'student_id', st.id,
    'student_number', st.student_number,
    'first_name', st.first_name,
    'last_name', st.last_name,
    'email', st.email,
    'class_id', p_class_id
  ) into v_result
  from public.students st
  where st.id = v_student_id;

  return v_result;
end;
$$;

grant execute on function public.rpc_enroll_existing_student(uuid, uuid, uuid, uuid) to authenticated;

-- 4. CREATE NEW STUDENT RECORD AND ENROLL (CASE B)
create or replace function public.rpc_create_new_student(
  p_institution_id uuid,
  p_class_id uuid,
  p_first_name text,
  p_last_name text,
  p_email text,
  p_student_number text default null,
  p_program text default 'BSc',
  p_year_level int default 1
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_student_number text;
  v_student_id uuid;
  v_enrollment_id uuid;
  v_clean_email text;
  v_result jsonb;
begin
  if not (public.is_admin() or public.can_manage_class(p_class_id)) then
    raise exception 'Unauthorized to create students for this class';
  end if;

  v_clean_email := lower(trim(p_email));

  if v_clean_email = '' then
    raise exception 'Student email is required';
  end if;

  -- RULE: Ensure email does NOT belong to a teacher or administrator
  if exists (
    select 1 from public.profiles
    where institution_id = p_institution_id
      and lower(email) = v_clean_email
      and role in ('teacher', 'admin')
      and deleted_at is null
  ) then
    raise exception 'This email belongs to a teacher or administrator and cannot be registered as a student.';
  end if;

  -- Check if student with this email already exists
  select id into v_student_id
  from public.students
  where institution_id = p_institution_id
    and lower(email) = v_clean_email
    and deleted_at is null;

  if v_student_id is not null then
    raise exception 'A student with this email already exists. Please use "Add Existing Student" to enroll them.';
  end if;

  -- Student number: generate if not supplied
  v_student_number := trim(coalesce(nullif(p_student_number, ''), 'STU-' || to_char(current_date, 'YYYY') || '-' || substr(md5(random()::text), 1, 6)));

  if exists (
    select 1 from public.students
    where institution_id = p_institution_id
      and lower(student_number) = lower(v_student_number)
      and deleted_at is null
  ) then
    raise exception 'A student with student number % already exists.', v_student_number;
  end if;

  -- Insert student record with profile_id = NULL
  insert into public.students (
    institution_id,
    profile_id,
    student_number,
    first_name,
    last_name,
    email,
    program,
    year_level
  )
  values (
    p_institution_id,
    null,
    v_student_number,
    trim(p_first_name),
    trim(p_last_name),
    v_clean_email,
    coalesce(nullif(trim(p_program), ''), 'BSc'),
    coalesce(p_year_level, 1)
  )
  returning id into v_student_id;

  -- Enroll in the selected class
  insert into public.enrollments (institution_id, class_id, student_id, status)
  values (p_institution_id, p_class_id, v_student_id, 'active')
  returning id into v_enrollment_id;

  select jsonb_build_object(
    'student_id', st.id,
    'enrollment_id', v_enrollment_id,
    'student_number', st.student_number,
    'first_name', st.first_name,
    'last_name', st.last_name,
    'email', st.email,
    'program', st.program,
    'year_level', st.year_level,
    'class_id', p_class_id
  ) into v_result
  from public.students st
  where st.id = v_student_id;

  return v_result;
end;
$$;

grant execute on function public.rpc_create_new_student(uuid, uuid, text, text, text, text, text, int) to authenticated;
