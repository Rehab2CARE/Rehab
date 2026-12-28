-- Praktijkfiches: patiëntenmodus. Het team bekijkt de app zoals één patiënt ze ziet.
-- Plak dit in Supabase -> SQL Editor -> New query -> Run (na 024). Je mag het meermaals uitvoeren.
--
-- Gebruikt dezelfde functies als de patiënt (mijn_opvolging, mijn_testresultaten, mijn_therapeut), zodat beide nooit
-- uit elkaar lopen. Enkel lezen: binnen deze ene oproep is auth.uid() even de patiënt, daarna weer de therapeut.

create or replace function public.bekijk_als_patient(patient uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  sub_voor text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  claims_voor text := coalesce(current_setting('request.jwt.claims', true), '');
  uit jsonb;
begin
  if not public.is_team() then raise exception 'not authorized'; end if;
  if not exists (select 1 from public.patienten p where p.id = patient) then raise exception 'not authorized'; end if;

  perform set_config('request.jwt.claim.sub', patient::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', patient, 'role', 'authenticated')::text, true);
  if auth.uid() is distinct from patient then raise exception 'patiëntenmodus: wisselen lukte niet'; end if;

  uit := jsonb_build_object(
    'opvolging', public.mijn_opvolging(),
    'resultaten', public.mijn_testresultaten(),
    'therapeut', public.mijn_therapeut());

  perform set_config('request.jwt.claim.sub', sub_voor, true);
  perform set_config('request.jwt.claims', claims_voor, true);
  return uit;
end;
$$;

revoke all on function public.bekijk_als_patient(uuid) from public, anon;
grant execute on function public.bekijk_als_patient(uuid) to authenticated;
