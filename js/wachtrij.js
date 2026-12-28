// Wachtrij voor de feedback van de patiënt: elke ingave wordt eerst op het toestel bewaard en dan pas verstuurd.
// Zo gaat er niets verloren zonder internet. Een ingave verdwijnt enkel uit de wachtrij als de server ze bewaard heeft
// (of als de patiënt zich afmeldt). Eén ingave per dag: een nieuwe versie van dezelfde dag vervangt de vorige.
// Ook de reeksen (gewicht en herhalingen, soort 'reeksen') gaan langs hier: één ingave per oefening per dag.
// Versturen kan enkel terwijl de app open staat (iOS laat dat niet toe op de achtergrond).

import { db } from './db.js';
import * as bron from './bron.js';

export const WACHTRIJ_SLEUTEL = 'mijnWachtrij';
let rij = []; // [{ nr, soort, velden }] (geen soort = feedback over een dag), kopie van wat in IndexedDB staat

export async function laadWachtrij() { rij = (await db.get(WACHTRIJ_SLEUTEL)) || []; }
const bewaar = () => db.put(WACHTRIJ_SLEUTEL, rij);

const soortVan = x => x.soort || 'sessie';
const plek = x => [soortVan(x), x.velden.datum, x.velden.schema_id, x.velden.oefening, x.velden.plaats].join('/');
export async function zetInWachtrij(velden, soort = 'sessie') {
  const nieuw = { nr: `${Date.now()}-${Math.random()}`, soort, velden };
  rij = [...rij.filter(x => plek(x) !== plek(nieuw)), nieuw];
  await bewaar();
}

// Dagen met iets dat nog niet verstuurd is; met een soort: enkel van die soort
export const nietVerstuurd = soort => [...new Set(rij.filter(x => !soort || soortVan(x) === soort).map(x => x.velden.datum))].sort();
export const wachtendeReeksen = () => rij.filter(x => soortVan(x) === 'reeksen').map(x => x.velden);

// Sessies van de server, met de ingaven die nog wachten erbovenop (nieuwste dag eerst)
export function samenvoegen(sessies, ingaven) {
  const dagen = new Set(ingaven.map(v => v.datum));
  return [...ingaven, ...sessies.filter(s => !dagen.has(s.datum))].sort((a, b) => b.datum.localeCompare(a.datum));
}
export const metWachtrij = sessies => samenvoegen(sessies, rij.filter(x => soortVan(x) === 'sessie').map(x => x.velden));

async function verstuurEen({ velden, soort }) {
  if (soort === 'reeksen') { await bron.bewaarReeksen(velden); return; }
  try { await bron.bewaarSessie(velden); }
  catch (e) {
    // Het programma kan intussen gewist zijn: de feedback zelf blijft belangrijk, dus zonder die koppeling proberen
    if (!velden.programma_id || !/toestemming|foreign key/i.test(e.message || '')) throw e;
    await bron.bewaarSessie({ ...velden, programma_id: null });
  }
}

async function verstuurAlles() {
  const verstuurd = [];
  for (const x of [...rij]) {
    if (!navigator.onLine) break;
    try { await verstuurEen(x); } catch { continue; /* blijft staan, later opnieuw */ }
    // Enkel deze versie weghalen: paste de patiënt de dag intussen aan, dan moet de nieuwe versie nog weg
    rij = rij.filter(y => y.nr !== x.nr);
    verstuurd.push({ soort: soortVan(x), velden: x.velden });
    await bewaar();
  }
  return verstuurd;
}

// Geeft de verstuurde ingaven terug ([{ soort, velden }]). Nooit twee keer tegelijk: een volgende oproep wacht op de vorige.
let lopend = Promise.resolve();
export function verstuurWachtrij() {
  const beurt = lopend.then(verstuurAlles);
  lopend = beurt.catch(() => {});
  return beurt;
}
