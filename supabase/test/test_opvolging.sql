-- Test van mijn_opvolging() (SQL 023). Uitvoeren na test_rls.sql, in een lokale Postgres.
\set ON_ERROR_STOP on
insert into public.patienten (id, code) values ('00000000-0000-0000-0000-00000000000d', 'PT-TESTOPV') on conflict (id) do nothing;
insert into public.protocollen (id, naam, instellingen) values ('t-opv', 'Test', '{"op_weg_naar": true, "verschuivingen": {"Geen": [0, 0], "Meniscus": [0, 4]}, "sportprofielen": [{"naam": "Veld", "lsi_fase8": 100}]}');
insert into public.protocol_fasen (id, protocol_id, nummer, titel, titel_patient, ondergrens_weken, wacht_patient) values
  ('00000000-0000-0000-0001-000000000001', 't-opv', 1, 'Een', 'Stappen', 2, ''), ('00000000-0000-0000-0001-000000000002', 't-opv', 2, 'Twee', 'Joggen', 13, 'na overleg');
insert into public.protocol_criteria (id, fase_id, volgorde, criterium, drempel, patient_tekst, thema, soort, doel_soort, doel_waarde, test_id) values
  ('00000000-0000-0000-0002-000000000001', '00000000-0000-0000-0001-000000000001', 0, 'Kracht', 'GEHEIM', 'Kracht', 'Kracht', 'doel', 'lsi', 80, 'quad-iso-60'),
  ('00000000-0000-0000-0002-000000000002', '00000000-0000-0000-0001-000000000001', 1, 'Sport', 'GEHEIM', 'Sport', 'Kracht', 'doel', 'lsi_sport', null, 'quad-iso-60'),
  ('00000000-0000-0000-0002-000000000003', '00000000-0000-0000-0001-000000000001', 2, 'Landen', 'GEHEIM', 'Landen', '', 'doel', 'symmetrie', 85, 'dl-landing'),
  ('00000000-0000-0000-0002-000000000004', '00000000-0000-0000-0001-000000000001', 3, 'Kuit', 'GEHEIM', 'Kuit', '', 'doel', 'gewicht', 1.7, 'soleus'),
  ('00000000-0000-0000-0002-000000000005', '00000000-0000-0000-0001-000000000001', 4, 'Tijd', 'GEHEIM', 'Tijd', '', 'tijd', '', null, null),
  ('00000000-0000-0000-0002-000000000006', '00000000-0000-0000-0001-000000000001', 5, 'RSI', 'GEHEIM', 'Gevoel', '', 'samen', '', null, null),
  ('00000000-0000-0000-0002-000000000008', '00000000-0000-0000-0001-000000000001', 6, 'Enkel', 'GEHEIM', 'Enkel', '', 'doel', 'verschil', 2, 'wblt'),
  ('00000000-0000-0000-0002-000000000007', '00000000-0000-0000-0001-000000000002', 0, 'Later', 'GEHEIM', 'VOLGENDE FASE', '', 'doel', '', null, null);
insert into public.patient_trajecten (id, patient_id, protocol_id, startdatum, zijde, ingreep, sportprofiel) values
  ('00000000-0000-0000-0003-000000000001', '00000000-0000-0000-0000-00000000000d', 't-opv', '2026-10-07', 'L', 'Meniscus', 'Veld');
insert into public.criterium_status (traject_id, criterium_id, status, notitie) values
  ('00000000-0000-0000-0003-000000000001', '00000000-0000-0000-0002-000000000001', 'voldaan', 'GEHEIM'),
  ('00000000-0000-0000-0003-000000000001', '00000000-0000-0000-0002-000000000006', 'voldaan', '');
insert into public.testmomenten (id, traject_id, datum, gewicht_kg) values
  ('00000000-0000-0000-0004-000000000001', '00000000-0000-0000-0003-000000000001', '2026-11-01', 80),
  ('00000000-0000-0000-0004-000000000002', '00000000-0000-0000-0003-000000000001', '2026-12-01', 80);
insert into public.metingen (testmoment_id, test_id, links, rechts, dubbeltaak) values
  ('00000000-0000-0000-0004-000000000001', 'quad-iso-60', 159.2, 200, null),
  ('00000000-0000-0000-0004-000000000002', 'quad-iso-60', 50, 200, '{"spel": "x"}'),
  ('00000000-0000-0000-0004-000000000001', 'dl-landing', 1250, 1000, null),
  ('00000000-0000-0000-0004-000000000001', 'soleus', 1200, 1300, null),
  ('00000000-0000-0000-0004-000000000001', 'wblt', 8.55, 10.5, null);

set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-00000000000d', false);
do $$
declare o jsonb := public.mijn_opvolging()->0;
begin
  assert (o->>'totaal')::int = 5 and (o->>'voldaan')::int = 1, 'enkel doelen tellen mee';
  assert (o->'criteria'->0->>'waarde')::numeric = 79, 'LSI naar beneden afgerond, meting met dubbeltaak telt niet';
  assert (o->'criteria'->1->>'doel')::numeric = 100, 'doel volgens sportprofiel';
  assert (o->'criteria'->2->>'waarde')::numeric = 80, 'symmetrie: nooit meer dan 100 %';
  assert (o->'criteria'->3->>'waarde')::numeric = 1.5, 'veelvoud van het lichaamsgewicht';
  assert (o->'criteria'->6->>'waarde')::numeric = 2.0 and o->'criteria'->6->>'eenheid' = 'cm', 'verschil naar boven afgerond: 1,95 is niet zomaar 1,9';
  assert o->'stappen'->0->>'vanaf' = '2026-10-21' and o->'stappen'->1->>'vanaf' = '2027-02-03', 'datums met verschuiving door de ingreep';
  assert o::text not like '%GEHEIM%' and o::text not like '%VOLGENDE FASE%', 'geen drempels, notities of doelen van een andere fase';
  begin
    perform public.criterium_waarde('00000000-0000-0000-0003-000000000001', 'soleus', 'gewicht');
    assert false, 'criterium_waarde is niet rechtstreeks oproepbaar';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.patient_trajecten set zichtbaar = '{"testresultaten": false, "doel": false}' where id = '00000000-0000-0000-0003-000000000001';
set role authenticated;
do $$
declare o jsonb := public.mijn_opvolging()->0;
begin
  assert o->'criteria'->0->'waarde' = 'null'::jsonb and (o->'criteria'->0->>'doel')::numeric = 80, 'testresultaten uit: wel het doel, niet de meting';
  assert o->'stappen' = 'null'::jsonb, 'doel uit: geen traject';
end $$;
reset role;

-- Patiëntenmodus (025): het team krijgt precies wat de patiënt zelf krijgt; een patiënt en een onbekende niet
do $$
declare d uuid := '00000000-0000-0000-0000-00000000000d'; mijn jsonb; als jsonb; team uuid; ander uuid;
begin
  select id into team from public.profielen where rol in ('therapeut', 'beheerder') limit 1;
  assert team is not null, 'er is een teamlid voor deze test';
  perform set_config('test.uid', d::text, false);
  mijn := jsonb_build_object('opvolging', public.mijn_opvolging(), 'resultaten', public.mijn_testresultaten(), 'therapeut', public.mijn_therapeut());
  assert jsonb_array_length(mijn->'opvolging') > 0, 'de patiënt heeft een opvolging';
  perform set_config('test.uid', team::text, false);
  set local role authenticated;
  als := public.bekijk_als_patient(d);
  assert als = mijn, 'patiëntenmodus = wat de patiënt ziet';
  assert auth.uid() = team and public.is_team(), 'daarna weer de therapeut zelf';
  begin
    perform public.bekijk_als_patient(team);
    raise exception 'FOUT: patiëntenmodus voor iemand die geen patiënt is';
  exception when others then if sqlerrm like 'FOUT%' then raise; end if; end;
  assert auth.uid() = team, 'ook na een fout de therapeut zelf';
  perform set_config('test.uid', d::text, false);
  begin
    perform public.bekijk_als_patient(d);
    raise exception 'FOUT: een patiënt kon de patiëntenmodus gebruiken';
  exception when others then if sqlerrm like 'FOUT%' then raise; end if; end;
end $$;
reset role;
select 'opvolging: in orde' as resultaat;
