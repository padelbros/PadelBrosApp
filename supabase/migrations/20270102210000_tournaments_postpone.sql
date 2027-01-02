-- Turniere: ein Spiel zurückstellen oder vorziehen, zum Beispiel wenn jemand noch im anderen Turnier spielt
--   * tour_move_match ohne Feld (p_court = null): Das laufende Spiel wartet wieder, das nächste rückt auf das Feld nach.
--   * Ein wartendes Spiel auf ein belegtes Feld gesetzt: Das Spiel dort wartet dann, die beiden tauschen ihren Platz in der Reihe.
--     Vorher blieb das andere Spiel ohne Feld auf „läuft“ stehen.
-- Gleiche Funktion, gleiche Rechte. Kann mehrmals laufen.
create or replace function public.tour_move_match(p_match uuid, p_key uuid, p_court uuid, p_cancel boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare m public.tour_matches; o public.tour_matches; v_who text; v_name text; v_ids uuid[]; v_pos int[];
begin
  select * into m from public.tour_matches where id = p_match; v_who := public.tour_lead_ok(m.event_id, p_key);
  perform 1 from public.tour_events where id = m.event_id for update;
  select * into m from public.tour_matches where id = p_match;
  if m.status not in ('laeuft', 'wartet', 'strittig') then raise exception 'Dieses Spiel ist schon vorbei.'; end if;
  if p_cancel then
    if m.kind not in ('runde', 'gruppe', 'liga') then raise exception 'Ein KO-Spiel braucht ein Ergebnis.'; end if;
    update public.tour_matches set status = 'abgebrochen', finished_at = now() where id = m.id;
    perform public.tour_say_log(m.event_id, m.tournament_id, v_who, coalesce(m.court || ': ', '') || 'Spiel ohne Wertung beendet');
  elsif p_court is null then                                 -- später spielen: hinter die wartenden Spiele derselben Runde
    if m.status <> 'laeuft' or m.kind = 'runde' then raise exception 'Dieses Spiel lässt sich nicht verschieben.'; end if;
    select array_agg(x.id order by x.pos, x.id), array_agg(x.pos) into v_ids, v_pos from public.tour_matches x
    where x.phase_id = m.phase_id and x.status = 'wartet' and x.a is not null and x.b is not null and x.kind = m.kind and coalesce(x.ko_round, 0) = coalesce(m.ko_round, 0);
    if v_ids is null then
      select array_agg(x.id order by x.pos, x.id), array_agg(x.pos) into v_ids, v_pos from public.tour_matches x
      where x.phase_id = m.phase_id and x.status = 'wartet' and x.a is not null and x.b is not null;
    end if;
    if v_ids is null then raise exception 'Es wartet kein anderes Spiel.'; end if;
    update public.tour_matches x set pos = n.p
    from (select i.id, q.p from unnest(v_ids || m.id) with ordinality i(id, r)
          join (select p, row_number() over (order by p) as r from unnest(v_pos || m.pos) p) q using (r)) n
    where x.id = n.id;
    update public.tour_matches set status = 'wartet', court_id = null, court = null, started_at = null where id = m.id;
    perform public.tour_say_log(m.event_id, m.tournament_id, v_who, coalesce(m.court || ': ', '') || 'Spiel zurückgestellt');
  else
    select name into v_name from public.tour_courts where id = p_court;
    if v_name is null then raise exception 'Dieses Feld gibt es nicht.'; end if;
    if m.a is null or m.b is null then raise exception 'Für dieses Spiel stehen noch nicht beide Teams fest.'; end if;
    select * into o from public.tour_matches where event_id = m.event_id and court_id = p_court and status = 'laeuft' and id <> m.id limit 1;
    if o.id is not null and m.status = 'wartet' then         -- das Spiel dort wartet dann
      if o.kind = 'runde' then raise exception 'Auf diesem Feld läuft noch ein anderes Turnier.'; end if;
      update public.tour_matches set status = 'wartet', court_id = null, court = null, started_at = null,
        pos = case when o.phase_id = m.phase_id then greatest(o.pos, m.pos) else pos end where id = o.id;
      if o.phase_id = m.phase_id then update public.tour_matches set pos = least(o.pos, m.pos) where id = m.id; end if;
    elsif o.id is not null then                              -- Feldtausch
      update public.tour_matches set court_id = m.court_id, court = m.court where id = o.id;
    end if;
    update public.tour_matches set court_id = p_court, court = v_name, status = 'laeuft', started_at = coalesce(started_at, now()) where id = m.id;
    perform public.tour_say_log(m.event_id, m.tournament_id, v_who, coalesce(m.court, 'Spiel') || ' → ' || v_name);
  end if;
  perform public.tour_assign(m.tournament_id);
  if o.tournament_id is distinct from m.tournament_id and o.id is not null then perform public.tour_assign(o.tournament_id); end if;
  perform public.tour_touch(m.event_id);
end $$;
