-- Fotos in der App: an Aufgaben, Meldungen, Events und Turnieren sowie ein Bild vom Club.
--
-- Die Bilder liegen in einem eigenen, nicht öffentlichen Speicher ("fotos"). Ein Foto sieht nur,
-- wer auch die Aufgabe, die Meldung oder das Event dazu sehen darf. Gäste und Spieler ohne
-- Mitarbeiter-Rolle sehen nichts davon.
-- Nur Ergänzungen, kann mehrfach laufen.

create table if not exists public.photos (
  id            uuid primary key default gen_random_uuid(),
  path          text not null unique check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),   -- <Person>/<Zufallsname>.jpg
  task_id       uuid references public.tasks(id)       on delete cascade,
  suggestion_id uuid references public.suggestions(id) on delete cascade,
  event_id      uuid references public.events(id)      on delete cascade,
  tour_event_id uuid references public.tour_events(id) on delete cascade,
  club          boolean not null default false,
  created_by    uuid references public.players(id) on delete set null,
  created_at    timestamptz not null default now(),
  constraint photos_belongs_somewhere check (club or num_nonnulls(task_id, suggestion_id, event_id, tour_event_id) >= 1)
);
create index if not exists photos_task_idx       on public.photos (task_id)       where task_id is not null;
create index if not exists photos_suggestion_idx on public.photos (suggestion_id) where suggestion_id is not null;
create index if not exists photos_event_idx      on public.photos (event_id)      where event_id is not null;
create index if not exists photos_tour_event_idx on public.photos (tour_event_id) where tour_event_id is not null;

alter table public.photos enable row level security;
revoke all on public.photos from anon, authenticated;
grant select, insert, delete on public.photos to authenticated;
grant all on public.photos to service_role;

-- Sehen: wie das, woran das Foto hängt. Meldungen prüft deren eigene Regel (Autor oder Manager).
drop policy if exists p_read on public.photos;
create policy p_read on public.photos for select to authenticated using (
  public.is_staff() and (
    club or tour_event_id is not null
    or (task_id is not null and public.can_see_task(task_id))
    or (event_id is not null and public.can_see_event(event_id))
    or (suggestion_id is not null and exists (select 1 from public.suggestions s where s.id = suggestion_id))
  ));

-- Hinzufügen: nur im eigenen Namen, nur an genau eine Sache, die man sehen darf.
-- Bilder für Events und Turniere setzen Manager, das Bild vom Club setzen Admins.
drop policy if exists p_insert on public.photos;
create policy p_insert on public.photos for insert to authenticated with check (
  public.is_staff() and created_by = public.me() and path like public.me()::text || '/%'
  and num_nonnulls(task_id, suggestion_id, event_id, tour_event_id) + club::int = 1
  and (
    (task_id is not null and public.can_see_task(task_id))
    or (suggestion_id is not null and exists (select 1 from public.suggestions s where s.id = suggestion_id))
    or ((event_id is not null or tour_event_id is not null) and public.is_manager())
    or (club and public.is_admin())
  ));

drop policy if exists p_delete on public.photos;
create policy p_delete on public.photos for delete to authenticated using (
  public.is_staff() and (created_by = public.me() or public.is_manager()));

-- Höchstens 10 Fotos pro Sache, damit der Speicher nicht vollläuft
create or replace function public.photos_limit() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if (select count(*) from public.photos p
      where (new.task_id is not null and p.task_id = new.task_id)
         or (new.suggestion_id is not null and p.suggestion_id = new.suggestion_id)
         or (new.event_id is not null and p.event_id = new.event_id)
         or (new.tour_event_id is not null and p.tour_event_id = new.tour_event_id)
         or (new.club and p.club)) >= 10 then
    raise exception 'Mehr als 10 Fotos gehen hier nicht. Lösche zuerst ein altes.';
  end if;
  return new;
end $$;
revoke all on function public.photos_limit() from public, anon, authenticated;
drop trigger if exists photos_limit on public.photos;
create trigger photos_limit before insert on public.photos for each row execute function public.photos_limit();

-- Wird aus einer Meldung eine Aufgabe, hängen ihre Fotos auch an der Aufgabe
create or replace function public.photos_follow_suggestion() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.task_id is not null and new.task_id is distinct from old.task_id then
    update public.photos set task_id = new.task_id where suggestion_id = new.id and task_id is null;
  end if;
  return new;
end $$;
revoke all on function public.photos_follow_suggestion() from public, anon, authenticated;
drop trigger if exists photos_follow_suggestion on public.suggestions;
create trigger photos_follow_suggestion after update on public.suggestions for each row execute function public.photos_follow_suggestion();

-- Speicher für die Dateien: nicht öffentlich, nur JPEG bis 3 MB (die App verkleinert vorher)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 3145728, array['image/jpeg'])
on conflict (id) do nothing;

-- Eine Datei sieht, wer ihren Eintrag in public.photos sieht (die Regel oben gilt auch hier) – und wer sie hochgeladen hat
drop policy if exists fotos_read on storage.objects;
create policy fotos_read on storage.objects for select to authenticated using (
  bucket_id = 'fotos' and public.is_staff() and (
    name like public.me()::text || '/%' or public.is_manager()
    or exists (select 1 from public.photos p where p.path = objects.name)));

drop policy if exists fotos_add on storage.objects;
create policy fotos_add on storage.objects for insert to authenticated with check (
  bucket_id = 'fotos' and public.is_staff() and name like public.me()::text || '/%');

drop policy if exists fotos_delete on storage.objects;
create policy fotos_delete on storage.objects for delete to authenticated using (
  bucket_id = 'fotos' and public.is_staff() and (name like public.me()::text || '/%' or public.is_manager()));
