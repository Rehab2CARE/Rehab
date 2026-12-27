-- Praktijkfiches: games per patiënt aan of uit.
-- Plak dit in Supabase -> SQL Editor -> New query -> Run (na 023). Je mag het meermaals uitvoeren.
-- Standaard uit. Het team zet het aan bij de patiënt; de patiënt leest enkel zijn eigen rij en kan niets wijzigen (RLS uit 003).

alter table public.patienten add column if not exists games boolean not null default false;

-- Ter controle: welke patiënten de games zien
select code, games from public.patienten order by aangemaakt;
