-- Praktijkfiches: criteria per thema, met cijfer en doel voor de patiënt, en het hele traject met vroegste datums.
-- Plak dit in Supabase -> SQL Editor -> New query -> Run (na 022), VOOR je de nieuwe versie van de app online zet.
-- Je mag het meermaals uitvoeren. De vorige versie van de app blijft er gewoon mee werken.
--
-- 1. protocol_criteria: thema, soort (doel / tijd / samen) en het cijfer dat de patiënt ziet.
--    Enkel "doel" telt mee in "x van y". "tijd" = de datum, "samen" = wat je met de patiënt bespreekt.
-- 2. protocol_fasen.wacht_patient: extra voorwaarde bij de datum, in patiënttaal.
-- 3. protocollen.instellingen.op_weg_naar = true: de criteria van een fase zijn de voorwaarden om met die fase te starten.
--    De patiënt leest dan "Op weg naar: …" en de ondergrens hoort bij de huidige fase, niet bij de volgende.
-- 4. mijn_opvolging() geeft de patiënt dit alles. Drempeltekst, testmethode en notities blijven dicht.
-- De inhoud (thema's, doelen, zinnen) staat in een apart, niet-openbaar bestand.

alter table public.protocol_criteria add column if not exists thema text not null default '';
alter table public.protocol_criteria add column if not exists soort text not null default 'doel';
alter table public.protocol_criteria add column if not exists doel_soort text not null default '';
alter table public.protocol_criteria add column if not exists doel_waarde numeric;
alter table public.protocol_criteria drop constraint if exists criteria_soort;
alter table public.protocol_criteria add constraint criteria_soort check (soort in ('doel', 'tijd', 'samen'));
-- lsi: aangedaan t.o.v. gezond in % · lsi_sport: idem, doel volgens het sportprofiel · symmetrie: laagste t.o.v. hoogste zijde in %
-- verschil: verschil tussen beide zijden in de eenheid van de test, lager is beter (doel 2 = minder dan 2 cm)
-- waarde: de meting zelf (aangedane zijde) · gewicht: kracht in N als veelvoud van het lichaamsgewicht · per_kg: meting per kg
alter table public.protocol_criteria drop constraint if exists criteria_doel_soort;
alter table public.protocol_criteria add constraint criteria_doel_soort
  check (doel_soort in ('', 'lsi', 'lsi_sport', 'symmetrie', 'verschil', 'waarde', 'gewicht', 'per_kg'));

alter table public.protocol_fasen add column if not exists wacht_patient text not null default '';

insert into public.tests (id, groep, naam, naam_patient, eenheid, soort, lsi_omgekeerd, per_kg, doel_lsi, doel_waarde, lager_beter, opties, volgorde) values
  ('sl-hops-voor',   'Functioneel', 'Herhaalde single-leg forward hops', 'Sprongetjes vooruit op één been', 'herh.', 'lr', false, false, 90, null, false, '{}', 56),
  ('sl-hops-omhoog', 'Functioneel', 'Herhaalde single-leg verticale hops', 'Sprongetjes omhoog op één been', 'herh.', 'lr', false, false, 90, null, false, '{}', 57),
  ('step-holds',     'Functioneel', 'Step and holds', 'Stap en stilstaan', 'herh.', 'enkel', false, false, null, 30, false, '{}', 58)
on conflict (id) do nothing;

-- Laatste gewone meting (zonder dubbeltaak) als één getal. Percentages naar beneden afgerond: 79,6 % is nog geen 80 %.
create or replace function public.criterium_waarde(p_traject uuid, p_test text, p_doel_soort text)
returns numeric
language sql
stable
set search_path = public
as $$
  select case
      when p_doel_soort in ('lsi', 'lsi_sport') then floor(case when x.lsi_omgekeerd then g / nullif(a, 0) else a / nullif(g, 0) end * 100)
      when p_doel_soort = 'symmetrie' then floor(least(a, g) / nullif(greatest(a, g), 0) * 100)
      when p_doel_soort = 'verschil' then ceil(abs(g - a) * 10) / 10
      when p_doel_soort = 'waarde' then a
      when p_doel_soort = 'gewicht' then trunc(a / nullif(kg * 9.81, 0), 1)
      when p_doel_soort = 'per_kg' then trunc(a / nullif(kg, 0), 1)
    end
  from (
    select m.test_id, tm.gewicht_kg as kg, tm.datum,
      case when m.waarde is not null then m.waarde when t.zijde = 'L' then m.links when t.zijde = 'R' then m.rechts end as a,
      case when t.zijde = 'L' then m.rechts when t.zijde = 'R' then m.links end as g
    from metingen m
    join testmomenten tm on tm.id = m.testmoment_id
    join patient_trajecten t on t.id = tm.traject_id
    where tm.traject_id = p_traject and m.test_id = p_test and m.dubbeltaak is null
  ) y join tests x on x.id = y.test_id
  where a is not null
  order by y.datum desc
  limit 1
$$;
-- Enkel voor gebruik binnen mijn_opvolging()
revoke all on function public.criterium_waarde(uuid, text, text) from public, anon, authenticated;

create or replace function public.mijn_opvolging()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(rij order by rij->>'aangemaakt'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'traject_id', t.id,
      'aangemaakt', t.aangemaakt,
      'protocol', p.naam,
      'protocol_id', t.protocol_id,
      'op_weg_naar', coalesce((p.instellingen->>'op_weg_naar')::boolean, false),
      'week', case when t.startdatum is null then null else floor((current_date - t.startdatum)::numeric / 7)::int end,
      'schemas', t.schemas,
      'fase', t.huidige_fase,
      'aantal_fasen', (select count(*) from protocol_fasen x where x.protocol_id = t.protocol_id),
      'fase_sinds', (select max(v.vrijgegeven) from traject_fasen v where v.traject_id = t.id and v.nummer = t.huidige_fase),
      'zichtbaar', z.zichtbaar,
      'titel', case when (z.zichtbaar->>'doel')::boolean then f.titel_patient end,
      'doel', case when (z.zichtbaar->>'doel')::boolean then f.doel_patient end,
      -- Alle fasen: titel en vroegste datum. Nooit de criteria van een andere fase dan de huidige.
      'stappen', case when (z.zichtbaar->>'doel')::boolean then (
        select jsonb_agg(jsonb_build_object(
          'nummer', x.nummer, 'titel', x.titel_patient, 'wacht', x.wacht_patient,
          'vanaf', t.startdatum + round((x.ondergrens_weken
            + coalesce((p.instellingen->'verschuivingen'->coalesce(nullif(t.ingreep, ''), 'Geen')->>(x.nummer - 1))::numeric, 0)) * 7)::int
        ) order by x.nummer)
        from protocol_fasen x where x.protocol_id = t.protocol_id
      ) end,
      'criteria', case when (z.zichtbaar->>'criteria')::boolean then (
        select coalesce(jsonb_agg(jsonb_build_object(
          'tekst', c.patient_tekst, 'voldaan', coalesce(s.status = 'voldaan', false), 'thema', c.thema, 'soort', c.soort
        ) || case when c.doel_soort = '' or d.doel is null then '{}'::jsonb else jsonb_build_object(
          'doel', d.doel, 'doel_soort', c.doel_soort, 'eenheid', coalesce(x.eenheid, ''), 'lager_beter', coalesce(x.lager_beter, false),
          'waarde', case when (z.zichtbaar->>'testresultaten')::boolean then criterium_waarde(t.id, c.test_id, c.doel_soort) end
        ) end order by c.volgorde), '[]'::jsonb)
        from protocol_criteria c
        left join criterium_status s on s.criterium_id = c.id and s.traject_id = t.id
        left join tests x on x.id = c.test_id
        cross join lateral (select case when c.doel_soort = 'lsi_sport' then (
          select (sp->>'lsi_fase8')::numeric from jsonb_array_elements(p.instellingen->'sportprofielen') sp where sp->>'naam' = t.sportprofiel limit 1
        ) else c.doel_waarde end as doel) d
        where c.fase_id = f.id and c.patient_tekst <> '' and coalesce(s.status, '') <> 'nvt'
      ) end,
      'voldaan', case when (z.zichtbaar->>'criteria')::boolean then (
        select count(*) from protocol_criteria c join criterium_status s on s.criterium_id = c.id and s.traject_id = t.id
        where c.fase_id = f.id and c.patient_tekst <> '' and c.soort = 'doel' and s.status = 'voldaan'
      ) end,
      'totaal', case when (z.zichtbaar->>'criteria')::boolean then (
        select count(*) from protocol_criteria c left join criterium_status s on s.criterium_id = c.id and s.traject_id = t.id
        where c.fase_id = f.id and c.patient_tekst <> '' and c.soort = 'doel' and coalesce(s.status, '') <> 'nvt'
      ) end
    ) as rij
    from patient_trajecten t
    join protocollen p on p.id = t.protocol_id
    join protocol_fasen f on f.protocol_id = t.protocol_id and f.nummer = t.huidige_fase
    cross join lateral (
      select jsonb_build_object(
        'oefeningen', coalesce((t.zichtbaar->>'oefeningen')::boolean, (f.zichtbaar->>'oefeningen')::boolean, true),
        'doel', coalesce((t.zichtbaar->>'doel')::boolean, (f.zichtbaar->>'doel')::boolean, true),
        'criteria', coalesce((t.zichtbaar->>'criteria')::boolean, (f.zichtbaar->>'criteria')::boolean, true),
        'testresultaten', coalesce((t.zichtbaar->>'testresultaten')::boolean, (f.zichtbaar->>'testresultaten')::boolean, false)
      ) as zichtbaar
    ) z
    where t.patient_id = auth.uid() and t.actief
  ) s
$$;

revoke all on function public.mijn_opvolging() from public, anon;
grant execute on function public.mijn_opvolging() to authenticated;

-- Ter controle: het aantal criteria per protocol en soort
select f.protocol_id, c.soort, count(*) from public.protocol_criteria c join public.protocol_fasen f on f.id = c.fase_id group by 1, 2 order by 1, 2;
