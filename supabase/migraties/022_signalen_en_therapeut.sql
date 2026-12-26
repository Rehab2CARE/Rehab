-- Praktijkfiches: signalen blijven staan tot het team ze gezien heeft, en elke patiënt heeft een eigen therapeut.
-- Plak dit in Supabase -> SQL Editor -> New query -> Run (na 021), VOOR je de nieuwe versie van de app online zet.
-- Je mag het meermaals uitvoeren. De vorige versie van de app blijft er gewoon mee werken.
--
-- 1. oefensessies.gezien_op / gezien_door: wie van het team het signaal van die dag gezien heeft, en wanneer.
--    Past de patiënt die dag nog aan, dan is ze opnieuw "niet gezien". Een patiënt kan dit zelf niet zetten.
-- 2. patienten.therapeut_id: wie de patiënt opvolgt (standaard wie hem aanmaakte).
-- 3. profielen.weergavenaam: de naam die patiënten lezen. Leeg = "je kinesitherapeut". Nooit het e-mailadres.

-- ---------- 1. Signalen: gezien ----------

alter table public.oefensessies add column if not exists gezien_op timestamptz;
alter table public.oefensessies add column if not exists gezien_door uuid references public.profielen (id) on delete set null;
alter table public.oefensessies add column if not exists gewijzigd timestamptz not null default now();

create or replace function public.bewaak_gezien()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.gezien_op := null;
    new.gezien_door := null;
    new.gewijzigd := now();
  elsif (new.patient_id, new.datum, new.gedaan, new.pijn, new.zwelling, new.stijfheid, new.goed, new.moeilijk)
    is distinct from (old.patient_id, old.datum, old.gedaan, old.pijn, old.zwelling, old.stijfheid, old.goed, old.moeilijk) then
    new.gezien_op := null; -- andere feedback: opnieuw te bekijken
    new.gezien_door := null;
    new.gewijzigd := now();
  else
    new.gewijzigd := old.gewijzigd;
    if new.gezien_op is distinct from old.gezien_op then
      if public.is_team() then
        new.gezien_door := case when new.gezien_op is null then null else auth.uid() end;
        new.gezien_op := case when new.gezien_op is null then null else now() end;
      else
        new.gezien_op := old.gezien_op;
      end if;
    end if;
    -- Leegmaken mag altijd (gebeurt als het account van de collega gewist wordt)
    if new.gezien_door is not null and not public.is_team() then new.gezien_door := old.gezien_door; end if;
  end if;
  return new;
end;
$$;

drop trigger if exists bewaak_gezien on public.oefensessies;
create trigger bewaak_gezien before insert or update on public.oefensessies
  for each row execute function public.bewaak_gezien();

-- ---------- 2. De eigen therapeut van een patiënt ----------

alter table public.patienten add column if not exists therapeut_id uuid references public.profielen (id) on delete set null;
update public.patienten set therapeut_id = aangemaakt_door where therapeut_id is null;

-- De Edge Function vult enkel aangemaakt_door in: dat is meteen de therapeut
create or replace function public.zet_therapeut()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.therapeut_id := coalesce(new.therapeut_id, new.aangemaakt_door);
  return new;
end;
$$;

drop trigger if exists zet_therapeut on public.patienten;
create trigger zet_therapeut before insert on public.patienten
  for each row execute function public.zet_therapeut();

-- ---------- 3. Namen ----------

alter table public.profielen add column if not exists weergavenaam text not null default '';

-- Je eigen weergavenaam aanpassen (enkel het team; andere velden van een profiel blijven dicht)
create or replace function public.zet_weergavenaam(nieuwe_naam text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_team() then raise exception 'not authorized'; end if;
  update public.profielen set weergavenaam = left(trim(coalesce(nieuwe_naam, '')), 60) where id = auth.uid();
end;
$$;

-- Namen van de collega's, enkel voor het team (profielen zelf blijven enkel leesbaar voor de beheerder)
create or replace function public.team_namen()
returns table (id uuid, naam text, weergavenaam text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.naam, p.weergavenaam from public.profielen p
  where public.is_team() and p.rol in ('therapeut', 'beheerder')
$$;

-- Voor de aangemelde patiënt: enkel de weergavenaam van zijn eigen therapeut ('' = niet ingesteld)
create or replace function public.mijn_therapeut()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select t.weergavenaam from public.patienten p join public.profielen t on t.id = p.therapeut_id
    where p.id = auth.uid() and t.rol in ('therapeut', 'beheerder')
  ), '')
$$;

revoke all on function public.zet_weergavenaam(text), public.team_namen(), public.mijn_therapeut() from public, anon;
grant execute on function public.zet_weergavenaam(text), public.team_namen(), public.mijn_therapeut() to authenticated;

-- Ter controle: elke patiënt met zijn therapeut
select p.code, t.naam as therapeut, t.weergavenaam from public.patienten p left join public.profielen t on t.id = p.therapeut_id order by p.aangemaakt;
