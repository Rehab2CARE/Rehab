# Praktijkfiches

Eenvoudige web-app (PWA) om in de praktijk fiches aan patiënten te tonen op de iPad.
Werkt offline en kan op het beginscherm gezet worden.

Twee modi:
- **Lokaal** (als `js/config.js` leeg is): alles staat enkel op dit toestel, zoals vroeger.
- **Gedeeld** (met Supabase): elke collega meldt zich aan met een eigen account en het team deelt één verzameling fiches.
  Elk toestel houdt een offline kopie bij, dus tonen en doorsturen werkt ook zonder internet. Wijzigen kan enkel online.

## Gedeelde fiches instellen (Supabase, eenmalig)

1. Maak een account op https://supabase.com en kies **New project**. Naam: praktijkfiches.
   Kies een sterk databankwachtwoord (bewaar het). **Region: Frankfurt (eu-central-1)**.
2. **SQL Editor → New query**: plak de inhoud van `supabase/migraties/001_basis.sql` en klik **Run**.
   Doe daarna hetzelfde met `supabase/migraties/002_standaardstructuur.sql` (de standaardindeling).
3. **Authentication → Sign In / Providers**: zet **Allow new users to sign up** uit. Zo kan enkel wie uitgenodigd is binnen.
4. **Authentication → URL Configuration**: zet *Site URL* op `https://rehab2care.github.io/Rehab/`
   en voeg die ook toe bij *Redirect URLs* (plus `http://localhost:8765/` om lokaal te testen).
5. **Authentication → Users → Invite user**: nodig jezelf uit. Open de mail en kies een wachtwoord.
6. Maak jezelf beheerder: **SQL Editor**, vervang het e-mailadres en klik **Run**:
   ```sql
   update public.profielen set rol = 'beheerder' where email = 'jouw@adres.be';
   ```
7. **Project Settings → API**: kopieer de *Project URL* en de *anon / publishable key* naar `js/config.js`.
   Zet daar **nooit** de *service_role / secret* sleutel.
8. Verhoog `CACHE_VERSIE` in `sw.js` en zet de bestanden op GitHub. Open de app en meld je aan.
9. Stonden er al fiches op de iPad? **Beheer → Instellingen → Fiches van dit toestel kopiëren.**

### Collega's toevoegen
- Supabase → **Authentication → Users → Invite user** met het e-mailadres van de collega.
- De collega klikt op de link in de mail, kiest een wachtwoord en komt in de app op "Nog geen toegang".
- Jij (beheerder) gaat naar **Beheer → Instellingen → Gebruikers** en kiest bij die collega **Therapeut**.
- Iemand weghalen: zet de rol op **Geen toegang** (of verwijder het account in Supabase).

### Rollen
| Rol | Mag |
|---|---|
| Geen toegang | niets (nieuw account, wacht op de beheerder) |
| Therapeut | alle fiches bekijken, doorsturen en beheren |
| Beheerder | therapeut + rollen van anderen aanpassen |

De beveiliging zit in de databank zelf (Row Level Security): wie geen rol heeft, krijgt ook via een
andere weg geen fiches te zien. De bestanden staan in een privé-opslag (bucket `fiches`).

### Goed om te weten
- Het **gratis plan** van Supabase volstaat om te starten (1 GB bestanden). Een gratis project pauzeert na
  een week zonder gebruik; de fiches op de iPads blijven dan wel zichtbaar.
- Zodra er later (fase 3) **patiëntgegevens** in komen: overschakelen naar het betaalde plan (back-ups) en het
  privacy-luik afwerken (zie het plan).

## Patiënten en oefenprogramma's (fase 3)

> **Testfase.** Gebruik voorlopig enkel verzonnen testpatiënten. Voor echte patiënten: eerst beslissen over
> het betaalde Supabase-plan (back-ups) en kort GDPR-advies vragen.

### Eenmalig instellen in Supabase
1. **SQL Editor → New query**: plak `supabase/migraties/003_patienten_programmas.sql` en klik **Run**.
2. **Edge Functions → Deploy a new function → Via Editor**. Naam: `patient-account` (precies zo).
   Plak de inhoud van `supabase/functions/patient-account/index.ts` en klik **Deploy**.
   Zet **Verify JWT** uit. De functie kijkt zelf na of wie haar oproept aangemeld is als therapeut of beheerder.
   De geheime sleutel staat automatisch in Supabase; die hoef je nergens in te vullen.
3. **SQL Editor**: plak `supabase/migraties/024_games_per_patient.sql` en klik **Run** (games per patiënt aan of uit).
4. **SQL Editor**: plak `supabase/migraties/025_bekijk_als_patient.sql` en klik **Run** (patiëntenmodus).

### Werken met patiënten
- Zet **Beheer** aan. Op het startscherm verschijnt de tegel **Patiënten** (patiëntgegevens zijn enkel in Beheer te zien,
  dus achter de pincode).
- **Patiënt toevoegen**: optioneel een voornaam of initialen. De app maakt een **patiëntcode** (bv. `PT-7K3M9Q`) en een
  **wachtwoord**, met een QR-code. Druk het kaartje af of noteer het: het wachtwoord is later niet meer te zien.
  Kwijt? **Nieuwe toegangscode** maakt een nieuw wachtwoord.
- **Programma maken**: tik in het programma op **+ Toevoegen**. Je komt op de startpagina en onderaan verschijnt een balk
  "Fiches kiezen voor …". Kies fiches met het ronde knopje **+** (in de mappen of via Zoeken) en tik **Toevoegen**:
  ze komen in het programma en je bent terug bij de patiënt. Een fiche die er al in staat, wordt niet dubbel toegevoegd.
  Vul per oefening sets, herhalingen, hoe vaak en een notitie in (wordt meteen bewaard).
- **Stopzetten** verbergt het programma voor de patiënt. **Patiënt verwijderen** wist het account en alle programma's.

### Patiëntenmodus: zien wat de patiënt ziet
- Tik op het startscherm (in Beheer) op **Patiëntenmodus** en kies een patiënt, of open een patiënt en tik op **Bekijk als patiënt**.
- Je krijgt hetzelfde scherm als die patiënt: Vandaag, oefeningen, kalender, vooruitgang, testresultaten en games. Onderaan staat een balk
  met de naam van de patiënt; met **Stoppen** ben je terug.
- Je kan alles openen, ook de vragen bij **Vandaag aanduiden**, maar er wordt niets bewaard.
- Dit werkt enkel met internet. Heb je een pincode, dan stopt de patiëntenmodus vanzelf samen met Beheer.

### De patiënt
- Scant de QR-code met zijn gsm (of typt de code en het wachtwoord in) en ziet het startscherm **Vandaag**:
  zijn fase, het oefenschema met zijn week (bv. **Quadricepsschema · Week 2–3**, tik op **+** voor de oefeningen), de oefeningen voor thuis
  uit het programma (met dosering en notitie) en de knop **Vandaag aanduiden**.
  Onderaan staan **Mijn oefeningen**, **Mijn oefenkalender**, **Mijn vooruitgang** en **Mijn testresultaten**.
  Na de eerste keer werkt het ook zonder internet.
- Een patiënt ziet **enkel** de fiches in zijn eigen actieve programma's. Dat wordt afgedwongen in de databank (RLS).
- Er worden geen mails naar patiënten gestuurd. Achter de code zit een intern adres (`…@patienten.praktijkfiches.invalid`).

## Protocollen (opvolging, stap 1)

Overzicht van de revalidatieprotocollen (VKB, enkelverstuiking) met hun fasen en criteria. Enkel voor het team, in **Beheer**.

### Eenmalig instellen in Supabase
1. **SQL Editor**: plak `supabase/migraties/004_protocollen.sql` en klik **Run** (de structuur).
2. **SQL Editor**: plak `local/protocollen/seed-protocollen.sql` en klik **Run** (de inhoud).
   Dit bestand staat bewust **niet** in de openbare repo: het is gemaakt uit je eigen werkboek met
   `python3 -I local/protocollen/bouw-seed.py`. Een protocol dat al bestaat, wordt overgeslagen.

### Protocollen staan in de map Revalidatieprotocols
- Elk protocol hoort bij een categorie, bv. **Revalidatieprotocols › Knie › VKB-reconstructie** (koppeling: SQL 011).
  Wat je daar aanpast, is meteen het protocol dat je patiënten volgen.
- **In Beheer** zie je in de categorie het protocol met zijn fasen, en daaronder de gewone fiches.
  - **+ Fase toevoegen** en **Naam wijzigen**. De laatste fase kan je wissen (in de fase), als geen patiënt ze nog volgt.
  - Categorie zonder protocol: **Protocol maken** (eigen fasen en criteria) of **Bestaand protocol koppelen**.
- **Zonder Beheer** (bv. een patiënt op de iPad in de praktijk) zie je "Zo verloopt je revalidatie": de fasen in
  patiënttaal (enkel goedgekeurde doelteksten), plus de fiches. Geen drempels of vakjargon.
- Een protocol zonder map (bv. als de categorie gewist werd) vind je via **Patiënten → Alle protocollen**.

### Werken met protocollen
- Open in de map het protocol → kies een fase.
- **Zichtbaar voor de patiënt**: vinkjes voor oefeningen, doel en uitleg, criteria en voortgang, testresultaten.
  Dit is de standaard voor de fase; per patiënt aanpassen komt in stap 2.
- **Wat de patiënt leest**: titel en doel in patiënttaal. **Wijzigen** of **Goedkeuren**.
- **Standaardoefeningen**: **+ Toevoegen** werkt zoals bij een programma (kiesbalk onderaan). Vul de dosering in.
- **Criteria**: drempel, evidentieniveau, bron, wat je doet bij niet halen, en de patiënttekst.
  Teksten met het label **concept** zijn voorstellen: lees ze na en keur ze goed (één per één of allemaal samen).
- **De app is de bron van je protocollen.** Je Excel-werkboek werd één keer ingelezen; aanpassingen doe je voortaan in de app:
  - **Fasegegevens wijzigen**: klinische titel, wanneer, biologische ondergrens (weken), scope en opmerkingen.
  - **Criterium wijzigen**: criterium, drempel, testmethode, evidentieniveau, bron, bij niet halen en patiënttekst.
  - **+ Criterium toevoegen**, **▲ ▼** om de volgorde te wijzigen, **Wissen** (ook de afvinkingen bij patiënten verdwijnen).
  - Een gewijzigde drempel past de patiënttekst niet vanzelf aan: kijk die zelf na.

## Opvolging per patiënt (stap 2)

### Eenmalig instellen in Supabase
- **SQL Editor**: plak `supabase/migraties/005_trajecten.sql` en klik **Run**.

### Werken met de opvolging
- Open een patiënt (in **Beheer → Patiënten**). In het paneel **Opvolging** tik je **Protocol toewijzen**:
  kies het protocol, vul de operatie- of letseldatum in, de zijde en (bij VKB) graft, meniscus (zijde en type letsel),
  bijkomende ingreep en sportprofiel. De meniscuslijsten staan bij de instellingen van het protocol (SQL 008).
- De app toont de **huidige fase**, de **fasebalk** en wanneer de volgende fase **ten vroegste** kan
  (ondergrens + verschuiving door de bijkomende ingreep).
- **Fase vrijgeven**: jij beslist. Ligt de ondergrens nog niet achter de patiënt, dan krijg je een waarschuwing.
  Bij elke fase zet de app een **oefenprogramma** klaar met de standaardoefeningen van die fase; dat programma kan je
  daarna voor deze patiënt aanpassen. Het programma van de vorige fase wordt stopgezet (niet gewist).
- **Terug naar de vorige fase** kan ook; het programma van die fase wordt dan opnieuw actief.
- **Zichtbaar voor deze patiënt**: per onderdeel de standaard van de fase volgen, of aan/uit zetten voor deze patiënt.
- De patiënt ziet bovenaan **Vandaag** een donkere band met "Fase 2 van 8", de titel en het doel in patiënttaal.
  In **Mijn vooruitgang** staat waar hij naartoe werkt (de criteria in patiënttaal), in **Mijn oefeningen** zijn oefeningen, telkens enkel als dat zichtbaar staat.
  Drempels, testmethodes en je opmerkingen ziet een patiënt nooit (de databank geeft enkel patiëntteksten door).

## Criteria afvinken (stap 3)

### Eenmalig instellen in Supabase
- **SQL Editor**: plak `supabase/migraties/007_criteriumstatus.sql` en klik **Run**.
- Doe hetzelfde met `supabase/migraties/023_criteria_patient.sql` (thema's, cijfers en vroegste datums voor de patiënt).
  Doe dit **voor** je versie 58 van de app online zet: zonder deze stap kan de app de protocollen niet laden.
- Daarna, enkel voor VKB: plak `inhoud-vkb-patient.sql` (patiëntteksten, thema's en doelen per criterium).
  Dit bestand staat bewust **niet** in de openbare repo, net als de andere protocolinhoud.
  Het voegt ook fase 1 en 2 samen (acht fasen in plaats van negen) en kan je maar één keer uitvoeren.

### Werken met criteria
- In het paneel **Opvolging** van een patiënt zie je de voortgang ("5 van 7 voldaan") en tik je **Criteria bijhouden**.
- **✓ Alle doelen voldaan** zet alle doelen van de fase in één keer op Voldaan, met de datum van vandaag. De knop staat in het paneel
  **Opvolging** (huidige fase) en in **Criteria bijhouden** (elke fase). N.v.t., tijd en "samen bespreken" blijven zoals ze zijn.
  Staat er iets op Niet voldaan, dan vraagt de app eerst of dat ook mag. **Ongedaan maken** kan tot 10 minuten daarna,
  zolang je zelf geen criterium aanpast. De volgende fase komt niet vanzelf vrij.
- Per criterium: **Voldaan**, **Niet voldaan** of **N.v.t.**, met de datum (standaard vandaag) en een notitie voor het team.
  Bij **Niet voldaan** toont de app wat je volgens het protocol doet bij niet halen. Met **✕** wis je de status.
- Bovenaan kies je een andere fase om ook vroegere fasen na te kijken.
- Bij **Fase vrijgeven** zegt de app hoeveel criteria nog niet voldaan zijn. Jij beslist.
- De patiënt ziet (als criteria zichtbaar staan) hoeveel doelen behaald zijn en een vinkje bij wat behaald is.
  N.v.t. telt niet mee en wordt niet getoond. Je notities ziet een patiënt nooit.
- Een cijfer vinkt een doel **niet** vanzelf af: jij zet het criterium op **Voldaan**.

### Wat de patiënt ziet in Mijn vooruitgang
- **Doelen per thema** (Rustige knie, Beweeglijkheid, Kracht …), enkel van de huidige fase.
- **Zijn cijfer naast het doel**, bv. 68 % met een streepje bij 80 %. Het cijfer is de laatste gekoppelde meting en is enkel
  zichtbaar als ook **Testresultaten** voor die patiënt aan staat. Zonder meting staat er "nog geen meting".
- **Dit bespreken we samen**: bv. vragenlijsten. Die tellen niet mee als doel.
- **Jouw traject**: alle fasen met "ten vroegste vanaf", berekend uit de operatiedatum, de ondergrens en de bijkomende ingreep.
- Bij VKB heet een fase **"Op weg naar: …"**: de activiteit (bv. joggen) mag pas als de doelen van die fase behaald zijn.
  De ondergrens hoort dan bij de **huidige** fase, en daarop controleert de app ook bij **Fase vrijgeven**.
- Aanpassen: **Protocollen → fase → Criterium wijzigen** (thema, soort, cijfer en doel) en **Fasegegevens wijzigen**
  (ondergrens en een extra voorwaarde, bv. "na 3 weken joggen").

## Testresultaten en LSI (stap 4)

### Eenmalig instellen in Supabase
- **SQL Editor**: plak `supabase/migraties/009_testresultaten.sql` en klik **Run**.
  Dit maakt de testlijst (48 tests uit de meetformulieren van het werkboek) en koppelt criteria aan de juiste test.

### Werken met testresultaten
- Paneel **Opvolging** bij een patiënt → **+ Testmoment**: datum, lichaamsgewicht (voor de waarden per kg) en een notitie.
- Per test vul je **links en rechts** in (of één waarde, bv. IKDC, of een keuze, bv. stroke test). Alles wordt meteen bewaard.
  De app berekent de **LSI** (aangedaan ÷ gezond × 100; bij de 6 m timed hop en time to stabilization omgekeerd)
  en de waarde **per kg**. Groen = in de doelzone, oranje = nog niet. Een leeg veld wist de meting.
  De aangedane zijde komt uit de opvolging: vul die in, anders kan de LSI niet berekend worden.
- **Grafieken**: bij tests met links en rechts toont de grafiek de **absolute waarden van beide benen** (aangedaan = volle lijn,
  gezond = stippellijn), zodat vooruitgang zichtbaar is, ook als beide benen sterker worden. Eronder staat de **LSI** als balk
  met het doel, en in de tabel per datum. Tests met één waarde (bv. IKDC) tonen een doelzone.
- **Criteria bijhouden**: bij een criterium dat aan een test gekoppeld is, zie je meteen de laatste meting.
  De koppeling pas je aan via **Protocollen → fase → Criterium wijzigen → Gekoppelde meting**.
- De patiënt ziet zijn grafieken (in patiënttaal, bv. "Kracht voorkant bovenbeen"). **Testresultaten staan standaard aan**
  (SQL 010); per fase of per patiënt kan je ze uitzetten. Positieve uitleg ("van 69 % naar 81 %. Goed bezig!"), geen notities.
- De grafieken gebruiken Chart.js 4.4.4 (MIT), lokaal meegeleverd in `js/vendor/`, dus ook offline.

## Patiëntscherm in stroken

Bij een patiënt (in Beheer) staat de **Opvolging** altijd bovenaan. Daaronder staan tegels voor de andere stroken:
een strook gaat pas open als je op de tegel tikt (nog eens tikken = dicht, één tegel tegelijk). De app onthoudt welke
tegel open stond, zodat je na bv. een testmoment op dezelfde plek terugkomt.
1. **Opvolging**: protocol, fasebalk, ondergrens, criteria en fase vrijgeven.
2. **Opvolgnotities**: je eigen notities per sessie, enkel zichtbaar voor jou (zie hieronder).
3. **Testresultaten**: per test de laatste meting, de LSI in kleur en het verloop ten opzichte van de vorige meting,
   met **+ Testmoment** en **Grafieken**.
4. **Oefenprogramma's**: actieve programma's bovenaan en **+ Nieuw programma**.
5. **Oefensessies**: de feedback van de patiënt (zie hieronder).

## Opvolgnotities (enkel voor jou)

### Eenmalig instellen in Supabase
- **SQL Editor**: plak `supabase/migraties/020_opvolgnotities.sql` en klik **Run**.

### Hoe het werkt
- In de strook **Opvolgnotities** typ je een notitie, kies je de datum (standaard vandaag) en tik je **Notitie bewaren**.
  De nieuwste notitie staat bovenaan; met **Wijzigen** of **✕** pas je een notitie aan of wis je ze.
- **Enkel de schrijver ziet een notitie.** De databank geeft ze niet door aan collega's, aan de beheerder of aan de patiënt.
  Wordt een patiënt verwijderd, dan verdwijnen ook zijn notities.
- Dit zijn gezondheidsgegevens: voor echte patiënten hoort dit bij het GDPR-advies.

## Oefenkalender met feedback van de patiënt

### Eenmalig instellen in Supabase
- **SQL Editor**: plak `supabase/migraties/013_oefensessies.sql` en klik **Run**.
- Doe hetzelfde met `supabase/migraties/021_pijnregel.sql` (zet de pijnregel van een al aangepast oefenschema gelijk).
- Doe hetzelfde met `supabase/migraties/022_signalen_en_therapeut.sql` (signalen "Gezien" en de eigen therapeut).
  Doe dit **voor** je versie 57 van de app online zet.

### Hoe het werkt
- De patiënt tikt op het startscherm op **Vandaag aanduiden**. In **Mijn oefenkalender** (5 weken, terug te bladeren)
  kan hij ook een vorige dag kiezen, als hij het vergat. Hij kiest de dag en duidt aan: **Ja, alles gedaan**, **Ja, een deel**
  of **Nee, niet geoefend**, met feedback: pijn (0–10), zwelling, wat ging goed, wat was moeilijk.
  Er is niets vooraf ingevuld. Heeft hij geoefend, dan moet hij een pijnscore kiezen; bij **Nee, niet geoefend** hoeft dat niet.
  Zwelling, stijfheid en de tekstvakken zijn optioneel. Heeft hij een oefenschema, dan zijn zwelling en stijfheid na het oefenen wel verplicht.
  Eén ingave per dag; een dag kan hij nog aanpassen. Geen reeks of druk om elke dag te oefenen.
- Jij ziet in de strook **Oefensessies** dezelfde kalender (✓ alles, ◐ een deel, ✕ niet), het aantal dagen geoefend en de
  gemiddelde pijn van de laatste 14 dagen, een **signaal** bij oranje of rood, een pijngrafiek en de feedback.
- **Zonder internet:** de feedback wordt op het toestel bewaard en de patiënt ziet "Nog niet verstuurd". Versturen gebeurt vanzelf
  zodra hij internet heeft **en de app open staat**. Tot dan zie jij die feedback (en een signaal) niet.
  Afmelden met onverstuurde feedback kan enkel na een waarschuwing, want dan gaat ze verloren.
- **Verkeerslicht:** pijn 0–3/10 is groen, 4–5 is oranje, vanaf 6 rood. Meer zwelling of stijver is minstens oranje.
  Dat blijft oranje tot de patiënt beterschap meldt ("minder" of "geen" zwelling, "soepeler"). "Zoals de vorige keer" of niets invullen volstaat niet.
  Twee keer na elkaar oranje (binnen 2 dagen) of pijn die blijft stijgen, wordt ook rood.
- **Signalen in de patiëntenlijst:** patiënten met een oranje of rood signaal dat nog niemand gezien heeft, staan bovenaan
  **Patiënten** (rood eerst), met de datum en de reden. Tik erop en je ziet meteen de oefensessies. Op het startscherm (in Beheer)
  toont de tegel Patiënten het aantal. Een signaal blijft staan tot iemand van het team bij de oefensessies op **Gezien** tikt
  (de app kijkt 90 dagen terug), ook als de patiënt nadien groene feedback geeft. Past de patiënt die dag nog aan, dan komt het terug.
  Je krijgt geen melding: open de app om de signalen te zien. De patiënt leest dat je niet meteen meeleest en dat hij bij iets dringends moet bellen.
- **Contact bij rood:** de patiënt leest "Neem contact op met" en de naam van zijn eigen therapeut. Dat is wie de patiënt aanmaakte;
  een collega neemt over met **Ik volg deze patiënt op** bij de patiënt. Elke therapeut stelt zijn naam één keer in via
  **Instellingen → Naam voor patiënten**. Zonder naam staat er "je kinesitherapeut".
  Er is geen mailknop: `CONTACT_EMAIL` in `js/config.js` is bewust leeg, want dat bestand is openbaar.
- De grenzen staan bovenaan `js/verkeerslicht.js`; de pijnregel in het oefenschema ("hoogstens 3 op 10") hoort daarbij.
- Dit zijn gezondheidsgegevens die de patiënt zelf ingeeft: voor echte patiënten hoort dit bij het GDPR-advies.

## Quadricepsschema: stap per stap vrijgeven

### Eenmalig instellen in Supabase
- **SQL Editor**: plak `supabase/migraties/026_oefenreeksen.sql` en klik **Run** (gewicht en herhalingen per reeks).
  Doe dit **voor** je versie 62 van de app online zet. `018` en `019` blijven ook nodig, zoals voorheen.

### Hoe het werkt
- Het schema bestaat uit stappen. De patiënt ziet één stap, en gaat pas verder als jij de volgende **vrijgeeft**. Dat gebeurt niet vanzelf.
- Bij de patiënt, onder **Opvolging**, zie je de huidige stap en wat je best nakijkt: de week (de vroegste datum), de doelen van de fase,
  de laatste feedback van de patiënt (hoogstens 3 dagen oud) en de voorwaarden van die stap.
- **Volgende stap vrijgeven** kan pas als de week bereikt is **en** de patiënt na het oefenen zelf aanduidde dat er geen extra pijn,
  zwelling of stijfheid is (groen, alles ingevuld, van na de dag waarop je de huidige stap vrijgaf). Staan er nog doelen open, dan
  waarschuwt de app; jij beslist. **Eén stap terug** kan altijd.
- **Andere stap kiezen** gebruik je als een patiënt later instapt of na een bijkomende ingreep. Daar kan je ook het schema verbergen.
  Koos je nog niets, dan ziet de patiënt stap 1, ook als de operatie al langer geleden is.
- In **Schema bekijken** staat het schema als tabel zoals in het artikel: de week links, dan oefening, frequentie, intensiteit, volume en
  progressie. De weken staan dichtgeklapt onder elkaar: tik op een week om de oefeningen te zien, en op
  **Deze week aanpassen** om ze te wijzigen. Met **Therapeut** en **Patiënt** wissel je tussen
  vaktaal en patiënttaal. Tik op de naam van een oefening voor de uitleg (en, bij één week, de knoppen om te wijzigen).
- De patiënt ziet bij **Mijn oefeningen** dezelfde tabel in patiënttaal, enkel voor de stap die jij vrijgaf. Ook daar komen de oefeningen pas na een tik op de week.
- De voorwaarden pas je aan via **Schema bekijken → Weken en voorwaarden wijzigen**. De startvoorwaarden zijn een voorstel, na te kijken.
- **Video per oefening:** open het schema en tik op **Video's**. Plak per oefening de link van YouTube (ook een short of een verborgen video;
  een privévideo werkt niet). De patiënt ziet bij de oefening **Bekijk de video**. De video laadt pas als hij daarop tikt en heeft internet nodig.
  Vanaf dan ziet YouTube (Google) dat dit toestel de video bekijkt: neem dat mee in het privacyadvies.
- **Gewicht en herhalingen:** de patiënt noteert ze per reeks onderaan de oefening (**Vandaag noteren**), ook zonder internet. Jij doet dat bij
  de patiënt onder **Gewicht en herhalingen**. Eén ingave per oefening per dag; noteren jullie allebei, dan blijft de laatste staan.
  Je ziet de vorige keer en **Mag zwaarder** als de patiënt twee keer na elkaar met hetzelfde gewicht alles haalde en de knie daarna rustig bleef
  (volledige, groene feedback van na die dag). De patiënt ziet die melding niet.
- **Let op bij deze patiënt:** volgens graft en bijkomende ingreep toont de app, enkel aan jou, oefeningen die te belastend kunnen zijn.
  Meniscusherstel: belaste buiging voorbij 90°. Patella- of quadricepspees: diep belast buigen en zwaar volledig strekken.
  Hamstringgraft: hamstringoefeningen in open keten, tot en met week 6. De app leest de hoeken uit de vaktekst van de oefening. Ze blokkeert niets: jij beslist.

## Opbouw

**Onderdeel → Regio → Categorie → Fiches**

- Onderdelen: Oefenfiches, Informatiefiches, Revalidatieprotocols
- Regio's: Lage rug, Heup, Knie, Enkel
- Categorieën: zelf aan te maken per regio
- Fiches: PDF, foto/afbeelding, video, of een tekst die je in de app schrijft

Daarnaast is er een vast onderdeel **Games** met spelletjes (concentratie, reactie, geheugen).

## Games

De spellen staan niet in Beheer, want het zijn kleine programma's en geen fiches.

- De lijst met spellen staat in `data/games.json` (titel, korte uitleg, bestand).
- Een spel zonder bestand (`"bestand": null`) verschijnt als **Binnenkort**.
- De spelbestanden zelf komen in de map `games/`.
- Een nieuw spel ook toevoegen aan de lijst in `sw.js`, zodat het zonder internet werkt.
- **Per patiënt aan of uit**: open de patiënt (Beheer → Patiënten) en vink **Games voor deze patiënt** aan. Standaard uit (SQL 024).
- **Patiënten** met die schakelaar aan vinden de spellen onderaan **Vandaag**, bij **Games**, op gsm en iPad. Ze krijgen er een eigen uitleg en het advies
  om zittend of rustig staand te spelen. Hun scores worden niet bewaard.
- Een spel opent schermvullend onder de bovenbalk. Met **Terug** ga je terug naar de lijst.

## Aanpassen in de app (zonder code)

Tik rechtsboven op **Beheer**. Dan kan je:

- onderdelen, regio's en categorieën toevoegen, hernoemen, verschuiven (◀ ▶) en wissen;
- in een categorie bestanden toevoegen (meerdere tegelijk) of een tekstfiche schrijven;
- fiches hernoemen, een korte omschrijving geven, verschuiven en wissen;
- via **Instellingen** een back-up maken en terugzetten.

Tik opnieuw op **Beheer** om terug naar de patiëntweergave te gaan (enkel bekijken).

## Zoeken, favorieten en laatst bekeken

- **Zoeken:** het zoekvak bovenaan het startscherm zoekt in de titel, de omschrijving, de map en de tekst van tekstfiches.
  Hoofdletters en accenten maken niet uit ("een" vindt ook "één").
- **Favorieten:** tik op **☆ Favoriet** in een geopende fiche. Je favorieten staan onderaan het startscherm.
  In de gedeelde modus heeft elke collega zijn eigen favorieten, op al zijn toestellen.
- **Laatst bekeken:** de laatste 8 geopende fiches, onderaan het startscherm. Dit geldt per toestel.

## Fiches verplaatsen en video

- **Verplaatsen:** in **Beheer** staat onder elke fiche **Naar…**. Kies de nieuwe categorie.
- **Video:** voeg een filmpje (mp4 of mov) toe via **Bestanden toevoegen**. Het speelt af in de app.
  In de gedeelde modus mag een bestand hoogstens 50 MB zijn (limiet van het gratis plan). Elk toestel bewaart
  een kopie, dus veel grote video's nemen plaats in op de iPad en in de gratis opslag van 1 GB.

## Fiches doorsturen naar een patiënt

- Tik op het ronde knopje **+** op een fiche (of **Kiezen om te verzenden** in een geopende fiche). Het wordt een **✓**.
- Kies zo meerdere fiches, ook uit verschillende onderdelen en categorieën.
- Rechtsonder verschijnt **Verzenden** met het aantal. Tik erop, controleer de lijst en tik **Verzenden**.
- Het deelvenster van de iPad opent: kies Mail, WhatsApp, Berichten of AirDrop.
- PDF's en foto's gaan mee zoals ze zijn. Een tekstfiche wordt automatisch een PDF.
- Na het verzenden is de selectie weer leeg.
- Er gaat niets via een server: de bestanden gaan rechtstreeks van de iPad naar de gekozen app.

## Pincode op Beheer

Zet in **Instellingen → Pincode voor Beheer** een code van 4 tot 8 cijfers.

- Beheer vraagt dan eerst de pincode.
- Beheer gaat vanzelf dicht na 5 minuten zonder aanraken, of als je de app verlaat.
- De app start altijd in de patiëntweergave.
- De code zelf wordt niet bewaard, enkel een versleutelde vorm (hash). Ze zit niet in de back-up.
- Het is een kinderslot, geen echte beveiliging: de fiches zelf zijn voor iedereen zichtbaar.

**Pincode vergeten?** Er is geen achterdeur.
- App op het beginscherm: verwijder het icoon van het beginscherm (dat wist de gegevens van die app) en zet de app opnieuw op het beginscherm.
- In Safari zelf: wis de websitegegevens (Instellingen → Apps → Safari → Geavanceerd → Websitegegevens).

In de gedeelde modus haal je daarna alles opnieuw op door je aan te melden. In de lokale modus zet je je laatste back-up terug.
Let op: de app op het beginscherm en dezelfde website in Safari hebben **elk hun eigen opslag**.

## Aanpassen in de bestanden

| Wat | Waar |
|---|---|
| Standaardstructuur bij de eerste start (onderdelen, regio's, standaardcategorie) | `data/structuur.json` |
| Kleuren, lettergrootte, knopgrootte | bovenaan `css/style.css` (`:root`) |
| Lijst met spellen | `data/games.json` |
| Werking van de schermen | `js/app.js` |
| Fiches kiezen en doorsturen, tekst naar PDF | `js/delen.js` |
| Pincode: aantal cijfers, minuten tot Beheer vanzelf dichtgaat | bovenaan het pincodeblok in `js/app.js` (`PIN_MIN`, `PIN_MAX`, `AUTO_SLOT_MIN`) |
| Opslag op het toestel | `js/db.js` |
| Koppeling met Supabase (adres en sleutel) | `js/config.js` |
| Alle contact met Supabase | `js/bron.js` |
| Gedeelde fiches ophalen (offline kopie) | `js/sync.js` |
| Patiënten, oefenprogramma's, patiëntscherm ("Vandaag") en de kiesbalk | `js/patienten.js` |
| Protocollen, fasen en criteria | `js/protocollen.js` |
| Testmomenten, LSI en grafieken | `js/testen.js` |
| Oefenkalender en feedback van de patiënt | `js/sessies.js` |
| Feedback bewaren en later versturen | `js/wachtrij.js` |
| Signaal bij de oefenkalender (pijn, zwelling, stijfheid) | `js/verkeerslicht.js` |
| Opvolgnotities (enkel voor de schrijver) | `js/notities.js` |
| Oefenschema's: de stap die je vrijgeeft, met de week als vroegste datum (startinhoud in `data/schema-quadriceps.json`) | `js/schemas.js` |
| Patiëntaccounts maken, nieuwe toegangscode, verwijderen (draait in Supabase) | `supabase/functions/patient-account/index.ts` |
| Databank: tabellen, rollen en beveiliging | `supabase/migraties/` |

`data/structuur.json` wordt enkel gebruikt bij de allereerste start of na **Instellingen → Alles wissen**.
Wat je daarna in Beheer verandert, staat op het toestel zelf.

Na een wijziging aan een app-bestand: verhoog `CACHE_VERSIE` in `sw.js`, anders blijft de iPad de oude versie tonen.

## Belangrijk

- **Back-up (lokale modus):** de fiches staan enkel op de iPad. Maak regelmatig een back-up (Instellingen) en bewaar die in Bestanden of iCloud.
- **Zet de app op het beginscherm** (Safari → Deel → Zet op beginscherm). Safari kan anders na een tijd ongebruikte websitegegevens wissen.
- Geen patiëntgegevens: de app bevat enkel algemene fiches.

## Lokaal testen op de Mac

```bash
python3 -m http.server 8765
```

Open daarna http://localhost:8765

### Automatische tests

```bash
pip install playwright && python3 -m playwright install chromium   # eenmalig
python3 -m http.server 8765 &
python3 test/test_app.py         # hele app: lokale en gedeelde modus (met nagebootste server)
python3 test/test_bron_echt.py   # echte Supabase-bibliotheek tegen nagebootste server
python3 test/test_patient.py     # patiëntweergave op gsm en iPad
python3 test/test_criteria.py    # criteria per thema, cijfers, vroegste datums en fase vrijgeven
```

De databankregels (rollen en RLS) testen kan in een lokale Postgres: `supabase/test/stub_supabase.sql`,
daarna de migraties, daarna `supabase/test/test_rls.sql` en `supabase/test/test_opvolging.sql`.
