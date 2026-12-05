-- TEST DATABASE ONLY – applied by scripts/test-db.sh after the migrations.
-- Never run this on live.
--
-- The baseline has the LIVE push function's address and key hard-coded in
-- notifications_push(). In the test database we point it at the test project,
-- so a test notification can never call live.
-- (The placeholders are filled in by scripts/test-db.sh from .env.test.)

create or replace function public.notifications_push() returns trigger
  language plpgsql security definer set search_path to 'public' as $fn$
begin
  if not exists (select 1 from public.push_subscriptions where player_id = new.recipient_id) then return null; end if;
  begin
    perform net.http_post(
      url     := '__TEST_SUPABASE_URL__/functions/v1/send-push',
      body    := jsonb_build_object('notification_id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer __TEST_SUPABASE_ANON_KEY__'));
  exception when others then
    raise warning 'Push nicht angestoßen: %', sqlerrm;
  end;
  return null;
end $fn$;
