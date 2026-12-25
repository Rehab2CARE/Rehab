-- Praktijkfiches: pijnregel in de oefenschema's gelijk zetten met het verkeerslicht (groen 0-3, oranje 4-5, rood vanaf 6).
-- Plak dit in Supabase -> SQL Editor -> New query -> Run (na 020). Je mag het meermaals uitvoeren.
--
-- Enkel nodig als het schema al in de app aangepast werd (dan staat het in de tabel oefenschemas).
-- Staat er geen rij, dan verandert dit niets en gebruikt de app de tekst uit data/schema-<id>.json.
-- Enkel deze ene zin wijzigt; de oorspronkelijke vaktekst en je andere aanpassingen blijven staan.

update public.oefenschemas
set inhoud = replace(inhoud::text, 'hoogstens 2 à 4 op 10', 'hoogstens 3 op 10')::jsonb
where inhoud::text like '%hoogstens 2 à 4 op 10%';
