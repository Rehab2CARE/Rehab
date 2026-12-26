// Verkeerslicht (groen – oranje – rood): hoe reageert de knie (of enkel) op de oefeningen?
// Gebaseerd op het "ACL Rehab Traffic Light System" (M. Hughes): kijk naar pijn en zwelling, en naar
// stijfheid (minder strekken of plooien), en hoe dat evolueert over 24–48 uur. De app kleurt enkel op basis van wat de patiënt zelf ingeeft;
// de kinesitherapeut beslist wat er met het programma gebeurt.
//
// Grenswaarden: hier aanpassen (klinische inhoud, te valideren door de kinesitherapeut).
export const GRENZEN = {
  pijnGroenMax: 3,  // pijn 0–3/10: groen
  pijnRoodMin: 6,   // pijn 6/10 of meer: rood (4–5 = oranje)
  venster: 2,       // ingaven die hoogstens zoveel dagen uit elkaar liggen, tellen als "blijft hangen"
  recent: 3,        // het verkeerslicht bovenaan tonen als de laatste feedback hoogstens zoveel dagen oud is
  terugkijk: 90     // zoveel dagen ver zoekt de app voor de therapeut naar signalen die nog niet gezien zijn
};

export const LICHT = {
  groen: { naam: 'Groen', kort: 'goed verdragen' },
  oranje: { naam: 'Oranje', kort: 'licht signaal' },
  rood: { naam: 'Rood', kort: 'te veel belasting' }
};

const dag = d => new Date(d + 'T00:00:00');
const dagenTussen = (a, b) => Math.round((dag(b) - dag(a)) / 86400000);

// Kleur van één ingave op zich, zonder te kijken naar de vorige dagen.
function basis(s) {
  const pijn = s.pijn;
  const zwelling = s.zwelling || '';
  const stijfheid = s.stijfheid || '';
  if (pijn == null && !zwelling && !stijfheid) return null;
  const redenen = [];
  let kleur = 'groen';
  if (pijn != null && pijn >= GRENZEN.pijnRoodMin) { kleur = 'rood'; redenen.push(`pijn ${pijn}/10`); }
  else if (pijn != null && pijn > GRENZEN.pijnGroenMax) { kleur = 'oranje'; redenen.push(`pijn ${pijn}/10`); }
  if (zwelling === 'meer') { if (kleur === 'groen') kleur = 'oranje'; redenen.push('meer zwelling'); }
  if (stijfheid === 'stijver') { if (kleur === 'groen') kleur = 'oranje'; redenen.push('stijver'); }
  return { kleur, redenen };
}

// Map datum → { kleur, redenen } voor alle ingaven met pijn of zwelling.
// Bovenop de kleur per dag: rood als een signaal blijft hangen (twee keer na elkaar oranje of erger
// binnen GRENZEN.venster dagen) of als de pijn drie ingaven na elkaar stijgt.
// Gemelde zwelling of stijfheid blijft oranje tot de patiënt beterschap meldt: "zoals de vorige keer" na "meer"
// (of niets invullen) betekent niet dat het weg is. Op zich wordt dat nooit rood.
export function kleuren(sessies) {
  const lijst = [...sessies].filter(s => basis(s)).sort((a, b) => a.datum.localeCompare(b.datum));
  const uit = new Map();
  let gezwollen = false, stijf = false;
  lijst.forEach((s, i) => {
    const b = basis(s);
    const v = lijst[i - 1];
    const vv = lijst[i - 2];
    const kort = (x, y) => x && dagenTussen(x.datum, y.datum) <= GRENZEN.venster;
    if (b.kleur === 'oranje' && kort(v, s) && basis(v).kleur !== 'groen') {
      b.kleur = 'rood'; b.redenen.push('blijft hangen');
    }
    if (b.kleur !== 'groen' && s.pijn != null && kort(v, s) && kort(vv, v) && v.pijn != null && vv.pijn != null
      && s.pijn > v.pijn && v.pijn > vv.pijn) {
      b.kleur = 'rood'; if (!b.redenen.includes('pijn stijgt')) b.redenen.push('pijn stijgt');
    }
    if (s.zwelling === 'meer') gezwollen = true;
    else if (['minder', 'geen'].includes(s.zwelling)) gezwollen = false;
    else if (gezwollen) b.redenen.push('zwelling nog niet beter');
    if (s.stijfheid === 'stijver') stijf = true;
    else if (s.stijfheid === 'beter') stijf = false;
    else if (stijf) b.redenen.push('stijfheid nog niet beter');
    if (b.kleur === 'groen' && (gezwollen || stijf)) b.kleur = 'oranje';
    uit.set(s.datum, b);
  });
  return uit;
}

// Laatste kleur (als die recent genoeg is), voor het verkeerslicht bovenaan.
export function huidigLicht(sessies, vandaag, venster = GRENZEN.recent) {
  const k = kleuren(sessies);
  const laatste = [...k.keys()].sort().pop();
  if (!laatste || dagenTussen(laatste, vandaag) > venster) return null;
  return { datum: laatste, ...k.get(laatste) };
}

// Signalen die het team nog niet gezien heeft (oranje of rood), nieuwste eerst: [{ id, datum, kleur, redenen }]
export function ongezien(sessies) {
  const k = kleuren(sessies);
  return sessies.filter(s => !s.gezien_op && k.has(s.datum) && k.get(s.datum).kleur !== 'groen')
    .map(s => ({ id: s.id, datum: s.datum, ...k.get(s.datum) })).sort((a, b) => b.datum.localeCompare(a.datum));
}

// Teksten voor de patiënt: beschrijvend, zonder behandeladvies.
export const DRINGEND = 'Dringend? Bel, en wacht niet op een reactie in de app.';
export function patientTekst(kleur, deel = 'knie', contact = 'je kinesitherapeut') {
  const je = `je ${deel}`;
  const Je = `Je ${deel}`;
  return {
    groen: { titel: `${Je} verdraagt de oefeningen goed`, uitleg: `Weinig of geen pijn (0–${GRENZEN.pijnGroenMax}/10), geen extra zwelling en niet stijver.` },
    oranje: { titel: `${Je} geeft een licht signaal`, uitleg: `Wat meer pijn (${GRENZEN.pijnGroenMax + 1}–${GRENZEN.pijnRoodMin - 1}/10), wat meer zwelling, of ${je} is stijver, of dat is nog niet beter. Kijk morgen opnieuw hoe ${je} reageert. Je kinesitherapeut leest mee, maar niet meteen. ${DRINGEND}` },
    rood: { titel: `${Je} krijgt te veel belasting`, uitleg: `Veel pijn (${GRENZEN.pijnRoodMin}/10 of meer), of pijn, zwelling of stijfheid die blijft hangen of toeneemt. Neem contact op met ${contact}. ${DRINGEND}` }
  }[kleur];
}

// Redenen in patiënttaal, bv. "pijn 4/10 · meer zwelling · al de tweede keer na elkaar"
export function redenenPatient(redenen) {
  const taal = { 'blijft hangen': 'al de tweede keer na elkaar', 'pijn stijgt': 'de pijn neemt toe', stijver: 'stijver dan de vorige keer',
    'zwelling nog niet beter': 'je meldde nog niet dat de zwelling beter is', 'stijfheid nog niet beter': 'je meldde nog niet dat de stijfheid beter is' };
  return redenen.map(r => taal[r] || r).join(' · ');
}
