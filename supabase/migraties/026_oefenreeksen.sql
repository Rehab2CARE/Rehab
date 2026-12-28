-- Praktijkfiches: gewicht en herhalingen (of seconden) per reeks noteren bij de oefeningen van een oefenschema.
-- Plak dit in Supabase -> SQL Editor -> New query -> Run (na 025), VOOR je versie 62 van de app online zet.
-- Je mag het meermaals uitvoeren. De vorige versie van de app blijft er gewoon mee werken.
--
-- Eén rij per patiënt, oefening en dag. De patiënt leest en schrijft enkel zijn eigen rijen; het team kan alles.
-- plaats: dezelfde oefening kan in één stap zowel thuis (licht) als in de praktijk (voluit) staan.
-- reeksen: [{"gewicht": 20, "aantal": 12}, ...], gewicht in kg of null (zonder gewicht).
-- gehaald: alle gevraagde herhalingen gehaald. Twee keer na elkaar, met een rustige knie, is het sein om te verzwaren.

create table if not exists public.oefenreeksen (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patienten (id) on delete cascade,
  schema_id text not null check (length(schema_id) between 1 and 60),
  blok text not null default '' check (length(blok) <= 60),
  oefening text not null check (length(oefening) between 1 and 60),
  plaats text not null default 'thuis' check (plaats in ('thuis', 'praktijk')),
  datum date not null default current_date,
  eenheid text not null default 'keer' check (eenheid in ('keer', 'seconden')),
  reeksen jsonb not null,
  gehaald boolean not null default false,
  gewijzigd timestamptz not null default now()
);
alter table public.oefenreeksen drop constraint if exists oefenreeksen_reeksen;
alter table public.oefenreeksen add constraint oefenreeksen_reeksen check (
  case when jsonb_typeof(reeksen) = 'array' then jsonb_array_length(reeksen) between 1 and 12 else false end
  and length(reeksen::text) <= 1000);
create unique index if not exists oefenreeksen_dag on public.oefenreeksen (patient_id, schema_id, oefening, plaats, datum);
create index if not exists oefenreeksen_patient on public.oefenreeksen (patient_id, datum desc);

alter table public.oefenreeksen enable row level security;

drop policy if exists "oefenreeksen: team" on public.oefenreeksen;
create policy "oefenreeksen: team" on public.oefenreeksen
  for all to authenticated using (public.is_team()) with check (public.is_team());

drop policy if exists "oefenreeksen: eigen lezen" on public.oefenreeksen;
create policy "oefenreeksen: eigen lezen" on public.oefenreeksen
  for select to authenticated using (patient_id = auth.uid());

drop policy if exists "oefenreeksen: eigen bewaren" on public.oefenreeksen;
create policy "oefenreeksen: eigen bewaren" on public.oefenreeksen
  for insert to authenticated with check (patient_id = auth.uid());

drop policy if exists "oefenreeksen: eigen aanpassen" on public.oefenreeksen;
create policy "oefenreeksen: eigen aanpassen" on public.oefenreeksen
  for update to authenticated using (patient_id = auth.uid()) with check (patient_id = auth.uid());

revoke all on public.oefenreeksen from anon;
grant select, insert, update, delete on public.oefenreeksen to authenticated;
grant select, insert, update, delete on public.oefenreeksen to service_role;
