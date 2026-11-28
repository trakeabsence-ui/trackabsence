create table public.profile_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  institution_id uuid not null,
  session_reminders boolean not null default true,
  weekly_digest boolean not null default true,
  risk_alerts boolean not null default true,
  product_updates boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint profile_preferences_profile_fk
    foreign key (institution_id, user_id)
    references public.profiles(institution_id, id)
    on delete cascade
);

alter table public.profile_preferences enable row level security;

create policy profile_preferences_owner_select
  on public.profile_preferences for select to authenticated
  using (user_id = auth.uid() and institution_id = public.current_institution_id());

create policy profile_preferences_owner_insert
  on public.profile_preferences for insert to authenticated
  with check (user_id = auth.uid() and institution_id = public.current_institution_id());

create policy profile_preferences_owner_update
  on public.profile_preferences for update to authenticated
  using (user_id = auth.uid() and institution_id = public.current_institution_id())
  with check (user_id = auth.uid() and institution_id = public.current_institution_id());

grant select, insert, update on public.profile_preferences to authenticated;
