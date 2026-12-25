// Wachtrij voor de feedback van de patiënt: elke ingave wordt eerst op het toestel bewaard en dan pas verstuurd.
// Zo gaat er niets verloren zonder internet. Een ingave verdwijnt enkel uit de wachtrij als de server ze bewaard heeft
// (of als de patiënt zich afmeldt). Eén ingave per dag: een nieuwe versie van dezelfde dag vervangt de vorige.
// Versturen kan enkel terwijl de app open staat (iOS laat dat niet toe op de achtergrond).

import { db } from './db.js';
import * as bron from './bron.js';

export const WACHTRIJ_SLEUTEL = 'mijnWachtrij';
let rij = []; // [{ nr, velden }], kopie van wat in IndexedDB staat

export async function laadWachtrij() { rij = (await db.get(WACHTRIJ_SLEUTEL)) || []; }
const bewaar = () => db.put(WACHTRIJ_SLEUTEL, rij);

export async function zetInWachtrij(velden) {
  rij = [...rij.filter(x => x.velden.datum !== velden.datum), { nr: `${Date.now()}-${Math.random()}`, velden }];
  await bewaar();
}

export const nietVerstuurd = () => rij.map(x => x.velden.datum).sort();

// Sessies van de server, met de ingaven die nog wachten erbovenop (nieuwste dag eerst)
export function samenvoegen(sessies, ingaven) {
  const dagen = new Set(ingaven.map(v => v.datum));
  return [...ingaven, ...sessies.filter(s => !dagen.has(s.datum))].sort((a, b) => b.datum.localeCompare(a.datum));
}
export const metWachtrij = sessies => samenvoegen(sessies, rij.map(x => x.velden));

async function verstuurEen(velden) {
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
    try { await verstuurEen(x.velden); } catch { continue; /* blijft staan, later opnieuw */ }
    // Enkel deze versie weghalen: paste de patiënt de dag intussen aan, dan moet de nieuwe versie nog weg
    rij = rij.filter(y => y.nr !== x.nr);
    verstuurd.push(x.velden);
    await bewaar();
  }
  return verstuurd;
}

// Geeft de verstuurde ingaven terug. Nooit twee keer tegelijk: een volgende oproep wacht op de vorige.
let lopend = Promise.resolve();
export function verstuurWachtrij() {
  const beurt = lopend.then(verstuurAlles);
  lopend = beurt.catch(() => {});
  return beurt;
}
