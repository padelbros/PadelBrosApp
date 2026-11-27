-- Verfügbarkeit: Mitarbeiter markieren offene Schichten, die sie übernehmen könnten.
-- Availability: workers mark the open shifts they could work.
--
-- One row = "this person can work this shift". The app shows workers only open, future shifts;
-- the policies below enforce the same, so nobody can mark a shift that is taken or over.
-- The planner's view of this data comes in a later step.
-- Only adds things; safe to run twice.

create table if not exists public.shift_availability (
  shift_id   uuid not null references public.shifts(id)  on delete cascade,
  player_id  uuid not null references public.players(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (shift_id, player_id)
);
create index if not exists shift_availability_player_idx on public.shift_availability (player_id);

alter table public.shift_availability enable row level security;

-- Workers see their own marks; the shift planner sees everyone's.
drop policy if exists "avail_read" on public.shift_availability;
create policy "avail_read" on public.shift_availability for select to authenticated
  using (player_id = public.me() or public.is_planner());

-- Only for yourself, only if you work shifts, only on a shift that is still open and hasn't started.
drop policy if exists "avail_insert" on public.shift_availability;
create policy "avail_insert" on public.shift_availability for insert to authenticated
  with check (
    player_id = public.me()
    and (public.is_staff() or public.is_planner())
    and exists (select 1 from public.shifts s where s.id = shift_id and s.player_id is null and s.starts_at > now())
  );

-- You can always take your own mark back.
drop policy if exists "avail_delete" on public.shift_availability;
create policy "avail_delete" on public.shift_availability for delete to authenticated
  using (player_id = public.me());

-- No update policy: a mark is either there or not.
revoke all on public.shift_availability from anon;
grant select, insert, delete on public.shift_availability to authenticated;
