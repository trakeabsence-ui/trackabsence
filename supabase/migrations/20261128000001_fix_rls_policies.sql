-- ============================================================================
-- ClassTrack · 20261128000001 Fix RLS self-referential subqueries & terms
-- ============================================================================

-- 1. CLASSES
drop policy if exists classes_select on public.classes;
create policy classes_select on public.classes for select to authenticated
  using (
    institution_id = public.current_institution_id()
    and deleted_at is null
    and (
      public.is_admin()
      or (public.is_teacher() and teacher_id = auth.uid())
      or exists (
        select 1 from public.class_modules cm
        join public.modules m on m.id = cm.module_id
        where cm.class_id = classes.id
          and m.owner_teacher_id = auth.uid()
          and m.deleted_at is null
          and public.is_teacher()
      )
      or exists (
        select 1 from public.enrollments e
        join public.students st on st.id = e.student_id
        where e.class_id = classes.id
          and st.profile_id = auth.uid()
          and e.status = 'active'
          and e.deleted_at is null
          and st.deleted_at is null
      )
    )
  );

drop policy if exists classes_update on public.classes;
create policy classes_update on public.classes for update to authenticated
  using (
    institution_id = public.current_institution_id()
    and deleted_at is null
    and (public.is_admin() or (public.is_teacher() and teacher_id = auth.uid()))
  )
  with check (
    institution_id = public.current_institution_id()
    and (public.is_admin() or (public.is_teacher() and teacher_id = auth.uid()))
  );

-- 2. MODULES
drop policy if exists modules_select on public.modules;
create policy modules_select on public.modules for select to authenticated
  using (
    institution_id = public.current_institution_id()
    and deleted_at is null
    and (
      public.is_admin()
      or (public.is_teacher() and owner_teacher_id = auth.uid())
      or exists (
        select 1 from public.class_modules cm
        where cm.module_id = modules.id
          and public.can_view_class(cm.class_id)
      )
    )
  );

drop policy if exists modules_update on public.modules;
create policy modules_update on public.modules for update to authenticated
  using (
    institution_id = public.current_institution_id()
    and deleted_at is null
    and (public.is_admin() or (public.is_teacher() and owner_teacher_id = auth.uid()))
  )
  with check (
    institution_id = public.current_institution_id()
    and (public.is_admin() or (public.is_teacher() and owner_teacher_id = auth.uid()))
  );

-- 3. STUDENTS
drop policy if exists students_select on public.students;
create policy students_select on public.students for select to authenticated
  using (
    institution_id = public.current_institution_id()
    and deleted_at is null
    and (
      public.is_admin()
      or public.is_teacher()
      or profile_id = auth.uid()
    )
  );

-- 4. SESSIONS
drop policy if exists sessions_select on public.sessions;
create policy sessions_select on public.sessions for select to authenticated
  using (
    institution_id = public.current_institution_id()
    and (
      public.is_admin()
      or (public.is_teacher() and teacher_id = auth.uid())
      or public.can_view_class(class_id)
    )
  );

-- 5. TERMS: ALLOW AUTHENTICATED TEACHERS TO INSERT TERMS IF NEEDED
drop policy if exists terms_insert on public.terms;
create policy terms_insert on public.terms for insert to authenticated
  with check (
    institution_id = public.current_institution_id()
    and (public.is_admin() or public.is_teacher())
  );

grant insert on public.terms to authenticated;

-- 6. RPC TO ENSURE AN ACTIVE TERM EXISTS AUTOMATICALLY
create or replace function public.rpc_ensure_active_term(p_institution_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_term record;
begin
  -- 1. Check if an active term already exists
  select id, institution_id, name, starts_on, ends_on, is_active
  into v_term
  from public.terms
  where institution_id = p_institution_id and is_active = true and deleted_at is null
  limit 1;

  if found then
    return to_jsonb(v_term);
  end if;

  -- 2. Fallback to any latest term
  select id, institution_id, name, starts_on, ends_on, is_active
  into v_term
  from public.terms
  where institution_id = p_institution_id and deleted_at is null
  order by starts_on desc
  limit 1;

  if found then
    update public.terms set is_active = true where id = v_term.id;
    v_term.is_active := true;
    return to_jsonb(v_term);
  end if;

  -- 3. Auto-provision default academic term
  insert into public.terms (institution_id, name, starts_on, ends_on, is_active)
  values (
    p_institution_id,
    'Semester 1 ' || to_char(current_date, 'YYYY') || '–' || to_char(current_date + interval '1 year', 'YYYY'),
    current_date - interval '30 days',
    current_date + interval '120 days',
    true
  )
  returning id, institution_id, name, starts_on, ends_on, is_active
  into v_term;

  return to_jsonb(v_term);
end;
$$;

grant execute on function public.rpc_ensure_active_term(uuid) to authenticated;

-- 7. AUTO-SEED ACTIVE TERM FOR EXISTING INSTITUTIONS WITHOUT AN ACTIVE TERM
insert into public.terms (institution_id, name, starts_on, ends_on, is_active)
select id, 'Semester 1 ' || to_char(current_date, 'YYYY') || '–' || to_char(current_date + interval '1 year', 'YYYY'), current_date - interval '30 days', current_date + interval '120 days', true
from public.institutions
where deleted_at is null
  and not exists (
    select 1 from public.terms t where t.institution_id = institutions.id and t.is_active = true
  );
