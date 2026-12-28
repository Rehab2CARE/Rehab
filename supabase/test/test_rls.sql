-- Test van rollen en RLS. Uitvoeren na stub_supabase.sql + migraties, in een lokale Postgres.
\set ON_ERROR_STOP on
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select, insert, update, delete on storage.objects to authenticated;

insert into auth.users (id, email, raw_app_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'beheerder@test.be', '{}'),
  ('00000000-0000-0000-0000-00000000000b', 'camille@test.be', '{}'),
  ('00000000-0000-0000-0000-00000000000c', 'nieuw@test.be', '{}'),
  ('00000000-0000-0000-0000-00000000000d', 'patient@test.be', '{"rol":"patient"}');

-- Eerste beheerder zetten zoals in de README (als databankeigenaar)
update public.profielen set rol = 'beheerder' where email = 'beheerder@test.be';

do $$ begin
  assert (select count(*) from public.profielen) = 4, 'trigger maakt profielen';
  assert (select rol from public.profielen where email = 'nieuw@test.be') is null, 'nieuw account zonder rol';
  assert (select rol from public.profielen where email = 'patient@test.be') = 'patient', 'rol uit app_metadata';
  assert (select count(*) from public.knopen where niveau = 0) = 3, 'standaardstructuur: 3 onderdelen';
  assert (select count(*) from public.knopen where niveau = 2) > 20, 'standaardstructuur: categorieën';
end $$;

set role authenticated;

-- Beheerder maakt Camille therapeut
select set_config('test.uid', '00000000-0000-0000-0000-00000000000a', false);
update public.profielen set rol = 'therapeut' where email = 'camille@test.be';
do $$ begin
  assert (select count(*) from public.profielen) = 4, 'beheerder ziet alle profielen';
end $$;

-- Beheerder kan zichzelf niet degraderen
do $$ begin
  begin
    update public.profielen set rol = 'therapeut' where email = 'beheerder@test.be';
    raise exception 'FOUT: degraderen mocht';
  exception when others then
    if sqlerrm like 'FOUT%' then raise; end if;
  end;
end $$;

-- Therapeut: ziet knopen, maakt een fiche, maar kan geen rollen wijzigen
select set_config('test.uid', '00000000-0000-0000-0000-00000000000b', false);
do $$
declare cat uuid; n int;
begin
  assert (select count(*) from public.knopen) > 0, 'therapeut ziet knopen';
  assert (select count(*) from public.profielen) = 1, 'therapeut ziet enkel eigen profiel';
  select id into cat from public.knopen where niveau = 2 limit 1;
  insert into public.fiches (categorie_id, titel, soort, tekst) values (cat, 'Testfiche', 'tekst', 'Hallo');
  update public.profielen set rol = 'beheerder' where email = 'nieuw@test.be';
  get diagnostics n = row_count;
  assert n = 0, 'therapeut kan geen rollen wijzigen';
  insert into storage.objects (bucket_id, name) values ('fiches', 'x/test.pdf');
end $$;

-- Fiche in een onderdeel (niveau 0) mag niet
do $$
declare s uuid;
begin
  select id into s from public.knopen where niveau = 0 limit 1;
  begin
    insert into public.fiches (categorie_id, titel, soort, tekst) values (s, 'Fout', 'tekst', 'x');
    raise exception 'FOUT: fiche op niveau 0 mocht';
  exception when others then
    if sqlerrm like 'FOUT%' then raise; end if;
  end;
end $$;

-- Account zonder rol en patiënt: zien niets van het team
select set_config('test.uid', '00000000-0000-0000-0000-00000000000c', false);
do $$ begin
  assert (select count(*) from public.knopen) = 0, 'zonder rol: geen knopen';
  assert (select count(*) from public.fiches) = 0, 'zonder rol: geen fiches';
  assert (select count(*) from storage.objects) = 0, 'zonder rol: geen bestanden';
  begin
    insert into public.knopen (niveau, titel) values (0, 'Inbraak');
    raise exception 'FOUT: zonder rol kon invoegen';
  exception when others then
    if sqlerrm like 'FOUT%' then raise; end if;
  end;
end $$;

select set_config('test.uid', '00000000-0000-0000-0000-00000000000d', false);
do $$ begin
  assert (select count(*) from public.fiches) = 0, 'patiënt: geen fiches (fase 1)';
  assert (select count(*) from public.profielen) = 1, 'patiënt: enkel eigen profiel';
end $$;

-- Zonder aanmelding (anon): niets
reset role;
set role anon;
select set_config('test.uid', '', false);
do $$ begin
  begin
    perform count(*) from public.knopen;
    raise exception 'FOUT: anon kan knopen lezen';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Wissen van een regio wist ook categorieën en fiches (cascade)
do $$
declare r uuid;
begin
  select k.id into r from public.knopen k where niveau = 1 and exists (
    select 1 from public.knopen c join public.fiches f on f.categorie_id = c.id where c.ouder_id = k.id);
  delete from public.knopen where id = r;
  assert (select count(*) from public.fiches) = 0, 'cascade wist fiches';
end $$;

-- Signalen "gezien", eigen therapeut en weergavenaam (022)
insert into public.patienten (id, code, aangemaakt_door)
values ('00000000-0000-0000-0000-00000000000d', 'PT-TEST', '00000000-0000-0000-0000-00000000000b');
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-00000000000b', false);
select public.zet_weergavenaam('  Camille ');
do $$ begin
  assert (select therapeut_id from public.patienten) = auth.uid(), 'therapeut = wie de patiënt aanmaakte';
  assert (select count(*) from public.team_namen()) = 2, 'team ziet de namen van het team';
end $$;
select set_config('test.uid', '00000000-0000-0000-0000-00000000000d', false);
do $$ begin
  assert (select count(*) from public.patienten) = 1 and (select not games from public.patienten), 'patiënt leest enkel zijn eigen rij; games standaard uit (024)';
  update public.patienten set games = true;
  assert (select not games from public.patienten), 'patiënt kan de games niet zelf aanzetten';
  assert public.mijn_therapeut() = 'Camille', 'patiënt leest de weergavenaam van zijn therapeut';
  assert (select count(*) from public.team_namen()) = 0, 'patiënt ziet geen teamnamen';
  begin
    perform public.zet_weergavenaam('Inbraak');
    raise exception 'FOUT: patiënt kon weergavenaam zetten';
  exception when others then
    if sqlerrm like 'FOUT%' then raise; end if;
  end;
  insert into public.oefensessies (patient_id, pijn, gezien_op) values (auth.uid(), 8, now());
  update public.oefensessies set gezien_op = now(), gezien_door = auth.uid();
  assert (select gezien_op is null and gezien_door is null from public.oefensessies), 'patiënt kan een signaal niet op gezien zetten';
end $$;
select set_config('test.uid', '00000000-0000-0000-0000-00000000000b', false);
update public.oefensessies set gezien_op = '2000-01-01';
do $$ begin
  assert (select gezien_op > '2020-01-01' and gezien_door = auth.uid() from public.oefensessies), 'databank zet zelf wie en wanneer';
end $$;
select set_config('test.uid', '00000000-0000-0000-0000-00000000000d', false);
insert into public.oefensessies (patient_id, pijn) values (auth.uid(), 8) on conflict (patient_id, datum) do update set pijn = excluded.pijn;
do $$ begin assert (select gezien_op is not null from public.oefensessies), 'zelfde feedback opnieuw verstuurd: blijft gezien'; end $$;
update public.oefensessies set gezien_op = null;
do $$ begin assert (select gezien_op is not null from public.oefensessies), 'patiënt kan gezien niet wissen'; end $$;
update public.oefensessies set pijn = 9;
do $$ begin assert (select gezien_op is null from public.oefensessies), 'aangepaste feedback: opnieuw niet gezien'; end $$;
select set_config('test.uid', '00000000-0000-0000-0000-00000000000b', false);
update public.oefensessies set gezien_op = now();

-- Reeksen (026): de patiënt schrijft en leest enkel de eigen rijen, het team alles, zonder rol niets
reset role;
insert into public.patienten (id, code, naam) values ('00000000-0000-0000-0000-00000000000a', 'PT-ANDER1', 'Ander');
insert into public.oefenreeksen (patient_id, schema_id, oefening, datum, reeksen) values
  ('00000000-0000-0000-0000-00000000000a', 'quadriceps', 'slr', '2026-01-01', '[{"gewicht":null,"aantal":10}]');
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-00000000000d', false);
do $$ declare n int; begin
  assert (select count(*) = 0 from public.oefenreeksen), 'patiënt ziet geen reeksen van een ander';
  insert into public.oefenreeksen (patient_id, schema_id, oefening, reeksen) values (auth.uid(), 'quadriceps', 'slr', '[{"gewicht":1.5,"aantal":12}]')
    on conflict (patient_id, schema_id, oefening, plaats, datum) do update set reeksen = excluded.reeksen;
  insert into public.oefenreeksen (patient_id, schema_id, oefening, reeksen, gehaald) values (auth.uid(), 'quadriceps', 'slr', '[{"gewicht":2,"aantal":12}]', true)
    on conflict (patient_id, schema_id, oefening, plaats, datum) do update set reeksen = excluded.reeksen, gehaald = excluded.gehaald;
  assert (select count(*) = 1 and bool_and(gehaald) from public.oefenreeksen), 'zelfde dag en oefening: aangepast, niet dubbel';
  begin
    insert into public.oefenreeksen (patient_id, schema_id, oefening, reeksen) values ('00000000-0000-0000-0000-00000000000a', 'quadriceps', 'laq', '[{"aantal":1}]');
    raise exception 'FOUT: patiënt schrijft bij een ander';
  exception when insufficient_privilege then null; end;
  begin
    update public.oefenreeksen set patient_id = '00000000-0000-0000-0000-00000000000a';
    raise exception 'FOUT: patiënt verplaatst een rij naar een ander';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.oefenreeksen (patient_id, schema_id, oefening, reeksen) values (auth.uid(), 'quadriceps', 'laq', '{"a":1}');
    raise exception 'FOUT: reeksen moet een lijst zijn';
  exception when check_violation then null; end;
  begin
    insert into public.oefenreeksen (patient_id, schema_id, oefening, reeksen) values (auth.uid(), 'quadriceps', 'laq', '[]');
    raise exception 'FOUT: lege lijst';
  exception when check_violation then null; end;
  delete from public.oefenreeksen; get diagnostics n = row_count;
  assert n = 0, 'patiënt wist geen reeksen';
end $$;
select set_config('test.uid', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin assert (select count(*) = 2 from public.oefenreeksen), 'team ziet alle reeksen'; end $$;
reset role;
delete from public.patienten where code = 'PT-ANDER1';
do $$ begin assert (select count(*) = 1 from public.oefenreeksen), 'patiënt gewist: reeksen mee gewist'; end $$;

reset role;
select set_config('test.uid', '', false);
delete from auth.users where email = 'camille@test.be'; -- account van de collega gewist: niets blokkeert
do $$ begin
  assert (select therapeut_id is null from public.patienten), 'patiënt zonder therapeut';
  assert (select gezien_op is not null and gezien_door is null from public.oefensessies), 'gezien blijft staan';
end $$;

select 'ALLE RLS-TESTS GESLAAGD' as resultaat;
