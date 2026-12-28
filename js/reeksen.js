// Gewicht en herhalingen (of seconden) per reeks, bij de oefeningen van een oefenschema (tabel oefenreeksen, SQL 026).
// De patiënt noteert op de pagina van de oefening, de therapeut in het paneel van het schema bij de opvolging.
// Of een oefening zwaarder mag, ziet enkel de therapeut: die beslist.

import { kleuren } from './verkeerslicht.js';
import { vandaag, datumKort } from './sessies.js';

const MAX_REEKSEN = 12;
const getal = n => String(n).replace('.', ',');

export const reeksSleutel = r => [r.schema_id, r.oefening, r.plaats].join('/');
export const reeksenVoor = (rijen, sleutel) => rijen.filter(r => reeksSleutel(r) === sleutel).sort((a, b) => b.datum.localeCompare(a.datum));

// Nieuwe rijen bovenop de bestaande (zelfde oefening en dag = vervangen)
export function reeksenSamen(rijen, nieuw) {
  const id = r => `${reeksSleutel(r)}/${r.datum}`;
  const weg = new Set(nieuw.map(id));
  return [...nieuw, ...rijen.filter(r => !weg.has(id(r)))];
}

// Bv. "20 kg × 12, 12, 10" of "20 kg × 12 · 22,5 kg × 10" of "45, 40 seconden"
export function reeksTekst(r) {
  const eenheid = r.eenheid === 'seconden' ? ' seconden' : ' keer';
  const kg = r.reeksen.map(x => x.gewicht ?? null);
  if (kg.every(g => g === kg[0])) return `${kg[0] == null ? '' : `${getal(kg[0])} kg × `}${r.reeksen.map(x => x.aantal).join(', ')}${eenheid}`;
  return r.reeksen.map(x => `${x.gewicht == null ? 'zonder gewicht' : `${getal(x.gewicht)} kg`} × ${x.aantal}`).join(' · ') + eenheid;
}

// Houdoefeningen in seconden; "12 keer aanspannen, telkens 8 seconden" telt in keren
const eenheidVan = o => /seconden/i.test(o.volume || '') && !/telkens/i.test(o.volume) ? 'seconden' : 'keer';

// Verzwaren: twee sessies na elkaar (zelfde stap en gewicht) alles gehaald, en een rustige knie: sinds de eerste van
// die twee enkel groene feedback, met daarbij een volledige ingave (ook zwelling en stijfheid) na de dag van de laatste.
// rijen = van één oefening, nieuwste eerst. Geeft 'ja', 'knie' (gehaald, maar de knie is niet rustig of niet gekend) of null.
export function magZwaarder(rijen, blokId, sessies) {
  const top = r => Math.max(...r.reeksen.map(x => x.gewicht || 0));
  let lijst = rijen.filter(r => r.blok === blokId);
  const twee = l => l.length > 1 && l[0].gehaald && l[1].gehaald && top(l[0]) === top(l[1]);
  if (!twee(lijst)) return null;
  // Vandaag genoteerd: de dag erna is nog niet gekend. Waren de twee sessies ervoor ook goed, dan tellen die.
  if (lijst[0].datum === vandaag() && twee(lijst.slice(1))) lijst = lijst.slice(1);
  const licht = kleuren(sessies);
  const sinds = sessies.filter(s => s.datum >= lijst[1].datum && licht.has(s.datum));
  const rustig = sinds.every(s => licht.get(s.datum).kleur === 'groen')
    && sinds.some(s => s.datum > lijst[0].datum && s.pijn != null && s.zwelling && s.stijfheid);
  return rustig ? 'ja' : 'knie';
}

export const reeksenBezig = () => !!document.querySelector('.reeks-form'); // niet hertekenen terwijl iemand invult

// Vorige keer + knop om vandaag te noteren. bewaar(rij) geeft true terug als het bewaard is.
export function reeksenVak(box, { ctx, o, basis, rijen, bewaar }) {
  const { esc } = ctx;
  const eigen = reeksenVoor(rijen, reeksSleutel(basis));
  const nu = eigen.find(r => r.datum === vandaag());
  const vorige = eigen.find(r => r.datum < vandaag());
  const regel = (kop, r) => `<p class="reeks-regel"><b>${kop}:</b> ${esc(reeksTekst(r))}${r.gehaald ? ' · alles gehaald' : ''}</p>`;
  box.innerHTML = `
    ${vorige ? regel(`Vorige keer (${datumKort(vorige.datum)})`, vorige) : ''}
    ${nu ? regel('Vandaag', nu) : ''}
    <button type="button" class="knop knop-plat" data-reeks-open>${nu ? 'Vandaag aanpassen' : 'Vandaag noteren'}</button>`;
  box.querySelector('[data-reeks-open]').addEventListener('click', () => formulier());

  function formulier() {
    const eenheid = eenheidVan(o);
    const start = nu || vorige;
    const rij = (n, x) => `<div class="reeks-rij" role="group" aria-label="Reeks ${n}"><span>Reeks ${n}</span>
      <label>Gewicht (kg)<input type="number" inputmode="decimal" step="any" min="0" max="500" data-kg value="${x?.gewicht ?? ''}"></label>
      <label>${eenheid === 'seconden' ? 'Seconden' : 'Aantal keer'}<input type="number" inputmode="numeric" step="1" min="0" max="999" data-aantal value="${nu ? x?.aantal ?? '' : ''}" placeholder="${nu ? '' : x?.aantal ?? ''}"></label></div>`;
    const naam = `gehaald-${basis.oefening}-${basis.plaats}`;
    box.innerHTML = `<form class="reeks-form" novalidate>
      ${vorige ? regel(`Vorige keer (${datumKort(vorige.datum)})`, vorige) : ''}
      <div data-rijen>${(start?.reeksen || [null, null, null]).map((x, i) => rij(i + 1, x)).join('')}</div>
      <p class="hulp">Zonder gewicht? Laat dat vak leeg. Een reeks die je niet deed, laat je ook leeg.</p>
      <button type="button" class="knop knop-plat klein" data-erbij>+ Reeks</button>
      <fieldset class="keuzeknoppen"><legend>Alle reeksen en herhalingen gehaald zoals gevraagd?</legend>
        ${[['ja', 'Ja'], ['nee', 'Nee']].map(([w, t]) => `<label class="keuzeknop"><input type="radio" name="${esc(naam)}" value="${w}" ${nu && nu.gehaald === (w === 'ja') ? 'checked' : ''}><span>${t}</span></label>`).join('')}
      </fieldset>
      <div class="knoppen"><button type="submit" class="knop knop-hoofd">Bewaren</button>
        <button type="button" class="knop knop-plat" data-weg>Annuleren</button></div>
    </form>`;
    const form = box.querySelector('form'), lijst = box.querySelector('[data-rijen]');
    const erbij = box.querySelector('[data-erbij]');
    erbij.addEventListener('click', () => {
      const n = lijst.children.length;
      const kg = lijst.lastElementChild.querySelector('[data-kg]').value;
      lijst.insertAdjacentHTML('beforeend', rij(n + 1, kg === '' ? null : { gewicht: Number(kg) }));
      erbij.disabled = n + 1 >= MAX_REEKSEN;
    });
    box.querySelector('[data-weg]').addEventListener('click', () => reeksenVak(box, { ctx, o, basis, rijen, bewaar }));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if ([...form.querySelectorAll('input')].some(el => !el.checkValidity())) { ctx.melding('Kijk de getallen na: enkel gewone, positieve getallen.'); return; }
      const reeksen = [...lijst.children].map(r => ({ kg: r.querySelector('[data-kg]').value, aantal: r.querySelector('[data-aantal]').value }))
        .filter(x => x.aantal !== '').map(x => ({ gewicht: x.kg === '' ? null : Number(x.kg), aantal: Number(x.aantal) }));
      if (!reeksen.length) { ctx.melding(`Vul minstens één reeks in: ${eenheid === 'seconden' ? 'de seconden' : 'het aantal keer'}.`); return; }
      const gehaald = form.querySelector('input[type=radio]:checked')?.value;
      if (!gehaald) { ctx.melding('Duid nog aan of alles gehaald is.'); return; }
      const knop = form.querySelector('[type=submit]');
      knop.disabled = true;
      const rijNieuw = { ...basis, datum: vandaag(), eenheid, reeksen, gehaald: gehaald === 'ja' };
      if (await bewaar(rijNieuw)) reeksenVak(box, { ctx, o, basis, rijen: reeksenSamen(rijen, [rijNieuw]), bewaar });
      else knop.disabled = false;
    });
    lijst.querySelector(start ? '[data-aantal]' : '[data-kg]').focus();
  }
}
