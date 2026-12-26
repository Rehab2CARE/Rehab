// Koppeling met Supabase (gedeelde fiches voor het team).
// Vul in uit Supabase → Project Settings → API (zie README, "Supabase instellen").
// Leeg laten = de app werkt zoals vroeger: alles enkel lokaal op dit toestel.
//
// De "anon"/"publishable" sleutel mag publiek in de app staan: de beveiliging zit in de databank (RLS).
// Zet hier NOOIT de "service_role"/"secret" sleutel.
export const SUPABASE = {
  // Mailadres voor de knop bij een rood licht, voor alle patiënten hetzelfde. Leeg = geen mailknop.
  // De naam bij een rood licht is die van de eigen therapeut (in de app: Instellingen → Naam voor patiënten).
  // Let op: dit bestand is openbaar. Een mailadres hier kan spam opleveren.
  CONTACT_EMAIL: '',
  URL: 'https://ozryhokmgushmlonnbdk.supabase.co',
  ANON_KEY: 'sb_publishable_J19653Q7pxExBRhT0334bA_YdhCUUEE',
  // Interne adressen achter de patiëntcodes (er wordt nooit naar gemaild). Gelijk houden met de Edge Function.
  PATIENT_DOMEIN: 'patienten.praktijkfiches.invalid'
};
