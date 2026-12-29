// Oefenschema's die meegaan met de weken na de operatie (eerst: het quadricepsschema).
//
// De klinische inhoud staat niet in de code. Ze komt uit de tabel oefenschemas in Supabase (aanpasbaar in de app,
// zie 019_oefenschemas_bewerken.sql). Zolang een schema daar niet staat, of zonder verbinding en zonder kopie,
// gebruikt de app de startinhoud uit data/schema-<id>.json.
// Welk blok (stap) de patiënt ziet: week én doelen. De week is de vroegste datum; een volgende stap opent pas als de
// therapeut ze vrijgeeft (kolom patient_trajecten.schemas, zie 018_oefenschemas.sql):
//   {} = de eerste stap · {"quadriceps": {"blok": "week-4-6", "sinds": "2026-12-28"}} = die stap · {"quadriceps": {"uit": true}} = verborgen
//
//   Therapeut:  #/schema/<id>                       alle weken, dichtgeklapt
//               #/schema/<id>/<blok-id>             één week, met aanpassen
//   Patiënt:    #/schema/<id>/<oefening-nr>          één oefening uit het huidige blok

import * as bron from './bron.js';
import { db } from './db.js';
import { youtubeVideo, videoHtml, initVideo } from './video.js';
import { huidigLicht, LICHT } from './verkeerslicht.js';
import { reeksenVak, reeksenVoor, reeksSleutel, reeksTekst, reeksenSamen, magZwaarder } from './reeksen.js';
import { datumKort } from './sessies.js';

export const SCHEMA_IDS = ['quadriceps'];
let geladen = null; // [{ ...inhoud, id, _bron: 'databank' | 'bestand', _bijgewerkt }]
let ctx = null;
const $ = sel => document.querySelector(sel);

export function initSchemas(hulp) {
  ctx = hulp;
  initVideo(hulp.melding);
  // Onthouden welke weken open staan, zodat ze open blijven na het bijwerken of na terugkeren ('toggle' borrelt niet op: capture)
  document.addEventListener('toggle', e => {
    const week = e.target.dataset?.week;
    if (week) openWeken[e.target.open ? 'add' : 'delete'](week);
  }, true);
}

// Rijen uit de databank, met een kopie op het toestel voor offline gebruik
async function rijenUitBron() {
  try {
    const rijen = await bron.oefenschemas();
    await db.put('oefenschemas', rijen);
    return rijen;
  } catch {
    try { return (await db.get('oefenschemas')) || []; } catch { return []; }
  }
}

async function uitBestand(id) {
  const res = await fetch(`data/schema-${id}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Schema ${id} niet gevonden.`);
  return res.json();
}

// Een schema dat in de app bewaard werd vóór versie 62 heeft nog geen voorwaarden: neem die van de startinhoud
async function metVoorwaarden(id, blokken) {
  if (blokken.every(b => b.voorwaarden)) return blokken;
  let start = [];
  try { start = (await uitBestand(id)).blokken; } catch { /* offline: dan zonder voorwaarden */ }
  return blokken.map(b => b.voorwaarden ? b : { ...b, voorwaarden: start.find(x => x.id === b.id)?.voorwaarden });
}

// vers = opnieuw ophalen (na een wijziging, of als de patiënt de app opent)
export async function laadSchemas({ vers = false } = {}) {
  if (geladen && !vers) return geladen;
  const rijen = await rijenUitBron();
  const uit = [];
  for (const id of SCHEMA_IDS) {
    const rij = rijen.find(r => r.id === id);
    if (rij?.inhoud?.blokken) {
      uit.push({ ...rij.inhoud, blokken: await metVoorwaarden(id, rij.inhoud.blokken), id, _bron: 'databank', _bijgewerkt: rij.bijgewerkt });
      continue;
    }
    try { uit.push({ ...(await uitBestand(id)), id, _bron: 'bestand' }); } catch { /* offline en nog niet bewaard */ }
  }
  geladen = uit;
  return uit;
}

export async function laadSchema(id, opties) {
  const s = (await laadSchemas(opties)).find(x => x.id === id);
  if (!s) throw new Error(`Schema ${id} niet gevonden.`);
  return s;
}

// Het blok dat bij een week hoort (week 0 = de eerste week na de operatie)
export function blokVoorWeek(schema, week) {
  if (week == null || week < 0) return null;
  return schema.blokken.find(b => week >= b.van && (b.tot == null || week < b.tot)) || null;
}

// Wat de patiënt ziet: { blok, wijze: 'vrij' | 'start' | 'uit' | 'geen-datum' | 'voor-operatie' }
// 'start' = de therapeut gaf nog niets vrij: de patiënt blijft op de eerste stap, hoeveel weken er ook voorbij zijn.
export function huidigBlok(schema, week, instelling) {
  if (instelling?.uit) return { blok: null, wijze: 'uit' };
  if (instelling?.blok) {
    const b = schema.blokken.find(x => x.id === instelling.blok);
    if (b) return { blok: b, wijze: 'vrij' };
  }
  if (week == null) return { blok: null, wijze: 'geen-datum' };
  if (week < 0) return { blok: null, wijze: 'voor-operatie' };
  return { blok: schema.blokken[0] || null, wijze: 'start' };
}

export const hoortBij = (schema, protocolId) => (schema.protocollen || []).includes(protocolId);

function doseringRegels(o) {
  return [o.frequentie, o.intensiteit, o.volume, o.hoek, o.bereik, o.opmerking].filter(Boolean);
}

// Thuis of in de praktijk: een regel in een blok kan de standaard van de oefening overschrijven
export const plaatsVan = (schema, o) => o.plaats || schema.oefeningen[o.oefening]?.plaats || 'thuis';

// Oefeningen van een blok, opgesplitst in thuis en in de praktijk (met het nummer binnen het blok)
function perPlaats(schema, blok) {
  const lijst = blok.oefeningen.map((o, i) => ({ o, i, def: schema.oefeningen[o.oefening] || {} }));
  return { thuis: lijst.filter(x => plaatsVan(schema, x.o) !== 'praktijk'), praktijk: lijst.filter(x => plaatsVan(schema, x.o) === 'praktijk') };
}

// ---------- Patiënt ----------

// Kaart van één oefening (startscherm "Vandaag")
const schemaKaart = (schema, esc) => ({ o, i, def }) => `
    <li><a class="kaart" href="#/schema/${encodeURIComponent(schema.id)}/${i}">
      <span class="kaart-titel">${esc(def.naam || o.vak.naam)}</span>
      <span class="kaart-dosering">${esc([o.frequentie, o.volume].filter(Boolean).join(' · '))}</span>
      ${o.hoek ? `<span class="kaart-notitie">${esc(o.hoek)}</span>` : ''}
      ${youtubeVideo(def.video) ? '<span class="kaart-notitie">▶ Met video</span>' : ''}
    </a></li>`;

// Enkel de oefeningen voor thuis (startscherm "Vandaag")
export const thuisKaarten = (schema, blok, esc) => perPlaats(schema, blok).thuis.map(schemaKaart(schema, esc)).join('');

// Tabel zoals in het artikel (Solie, bijlage A): de week links, dan oefening, hoe vaak, hoe zwaar, hoeveel en progressie.
// taal = 'patient' of 'vak'. naam({ o, i, def }, tekst) geeft de aantikbare naam, uitleg(...) de uitklapbare inhoud (optioneel).
const KOPPEN = {
  patient: ['Oefening', 'Hoe vaak', 'Hoe zwaar', 'Hoeveel', 'Moeilijker maken'],
  vak: ['Oefening', 'Frequentie', 'Intensiteit', 'Volume', 'Progressie']
};
function schemaTabel(schema, blok, taal, esc, { naam, uitleg }) {
  const koppen = KOPPEN[taal];
  const { thuis, praktijk } = perPlaats(schema, blok);
  const lijst = taal === 'patient' ? [...thuis, ...praktijk] : [...thuis, ...praktijk].sort((a, c) => a.i - c.i);
  if (!lijst.length) return '';
  const rij = x => {
    const { o, def } = x;
    const v = o.vak || {};
    const praktijk = plaatsVan(schema, o) === 'praktijk';
    const [titel, onder, ...cellen] = taal === 'vak'
      ? [v.naam || def.naam || '', [], v.frequentie, v.intensiteit, v.volume, v.progressie]
      : [def.naam || v.naam || '', [o.hoek, o.bereik, o.opmerking].filter(Boolean), o.frequentie, o.intensiteit, o.volume, o.progressie];
    const open = uitleg && uitleg(blok, x);
    return `<tr class="st-rij">
        <td class="st-naam">${naam(blok, x, `${esc(titel)}${youtubeVideo(def.video) ? ' <span class="st-video" title="Met video">▶<span class="sr-only"> met video</span></span>' : ''}`)}
          <span class="label ${praktijk ? 'label-praktijk' : 'label-aan'}">${praktijk ? 'Praktijk' : 'Thuis'}</span>
          ${onder.map(r => `<span class="st-onder">${esc(r)}</span>`).join('')}</td>
        ${cellen.map((c, n) => `<td data-kop="${koppen[n + 1]}">${esc(c || '')}</td>`).join('')}
      </tr>${open ? `<tr class="st-uitleg" ${open.open ? '' : 'hidden'}><td colspan="5">${open.html}</td></tr>` : ''}`;
  };
  return `<table class="schema-tabel">
    <thead><tr><th scope="col"><span class="sr-only">Week</span></th>${koppen.map(k => `<th scope="col">${k}</th>`).join('')}</tr></thead>
    <tbody data-blok="${esc(blok.id)}">${lijst.map(rij).join('').replace('<tr class="st-rij">',
      `<tr class="st-rij"><th scope="rowgroup" class="st-week" rowspan="${lijst.length * (uitleg ? 2 : 1)}"><span>${esc(blok.titel)}</span></th>`)}</tbody>
  </table>`;
}

// Een week als balk: de oefeningen worden pas zichtbaar na een tik op de week. extra = wat er onder de tabel komt.
const openWeken = new Set();
function weekBalk(schema, blok, taal, esc, opties, { onder = '', extra = '' } = {}) {
  const sleutel = `${schema.id}/${blok.id}`;
  const { thuis, praktijk } = perPlaats(schema, blok);
  const n = thuis.length + praktijk.length;
  return `<details class="week-balk" data-week="${esc(sleutel)}" ${openWeken.has(sleutel) ? 'open' : ''}>
      <summary><span class="week-titel">${esc(blok.titel)}</span>
        <span class="hulp">${[onder && esc(onder), `${n} oefening${n === 1 ? '' : 'en'}`].filter(Boolean).join(' · ')}</span></summary>
      ${schemaTabel(schema, blok, taal, esc, opties)}${extra}
    </details>`;
}

export function patientSectie(schema, blok, esc) {
  return `
    <section class="programma schema" data-schema="${esc(schema.id)}">
      <h2>${esc(schema.titel)}</h2>
      <p class="schema-stap">Stap ${schema.blokken.indexOf(blok) + 1} van ${schema.blokken.length}</p>
      ${schema.uitleg ? `<p class="programma-opmerking">${esc(schema.uitleg)}</p>` : ''}
      <p class="hulp">Tik op je week om de oefeningen te zien, en op een oefening voor de uitleg. Maak ze pas moeilijker als je kinesitherapeut zegt dat het mag.</p>
      ${weekBalk(schema, blok, 'patient', esc, { naam: (b, x, tekst) => `<a class="st-knop" href="#/schema/${encodeURIComponent(schema.id)}/${x.i}">${tekst}</a>` })}
      ${schema.pijnregel ? `<p class="hulp schema-pijn">${esc(schema.pijnregel)}</p>` : ''}
    </section>`;
}

// Inhoud van één oefening (patiënttaal), zonder naam als kop leeg is. Gebruikt door de patiënt én in het overzicht van de therapeut.
export function oefeningHtml(schema, o, esc, { kop = 'h1' } = {}) {
  const def = schema.oefeningen[o.oefening] || {};
  const praktijk = plaatsVan(schema, o) === 'praktijk';
  return `
    ${kop ? `<${kop}>${esc(def.naam || o.vak.naam)}</${kop}>` : ''}
    <p><span class="label ${praktijk ? 'label-praktijk' : 'label-aan'}">${praktijk ? 'Samen met je kine in de praktijk' : 'Thuis'}</span></p>
    <div class="dosering-groot schema-dosering">
      ${doseringRegels(o).map((r, n) => n === 0 ? `<b>${esc(r)}</b>` : `<span>${esc(r)}</span>`).join('')}
    </div>
    ${videoHtml(def.video, def.naam || o.vak.naam, esc)}
    ${def.uitvoering?.length ? `<h2 class="schema-kop">Zo doe je het</h2><ol class="schema-stappen">${def.uitvoering.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    ${o.progressie ? `<h2 class="schema-kop">Moeilijker maken</h2><p>Als je kinesitherapeut zegt dat het mag: ${esc(o.progressie.charAt(0).toLowerCase() + o.progressie.slice(1))}</p>` : ''}`;
}

export function patientOefening(schema, blok, nr, esc) {
  const o = blok.oefeningen[nr];
  if (!o) return null;
  const vorige = nr > 0 ? nr - 1 : null;
  const volgende = nr < blok.oefeningen.length - 1 ? nr + 1 : null;
  const link = (n, tekst) => n == null ? '<span></span>' : `<a class="knop knop-plat" href="#/schema/${encodeURIComponent(schema.id)}/${n}">${tekst}</a>`;
  return `
    <div class="viewer schema-oefening">
      ${oefeningHtml(schema, o, esc)}
      <section id="mijn-reeksen"><h2 class="schema-kop">Wat deed je?</h2><div class="reeks-vak"></div></section>
      ${schema.pijnregel ? `<p class="hulp schema-pijn">${esc(schema.pijnregel)}</p>` : ''}
      <div class="viewer-nav">${link(vorige, '‹ Vorige oefening')}${link(volgende, 'Volgende oefening ›')}</div>
      <div class="patient-voet"><a class="knop knop-plat" href="#/oefenen">‹ Terug naar je oefeningen</a></div>
    </div>`;
}

// ---------- Therapeut: paneel bij de opvolging van een patiënt ----------

const vandaag = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dagTekst = d => new Date(d + 'T00:00:00').toLocaleDateString('nl-BE', { day: 'numeric', month: 'long', year: 'numeric' });

// Oefeningen die bij déze patiënt mogelijk te belastend zijn, volgens graft en bijkomende ingreep. Enkel voor de therapeut.
// De hoeken komen uit de vaktekst van de regel ("45–120+° knieflexie"), dus een aanpassing in de app telt meteen mee.
const HAMSTRING_WEKEN = 6; // hamstringgraft: opletten met hamstringoefeningen in open keten tot en met deze week
export function aandacht(schema, blok, t, week) {
  if (!blok) return [];
  const heeft = (tekst, re) => re.test(tekst || '');
  const allo = heeft(t.graft, /allo/i);
  const hamstring = !allo && heeft(t.graft, /hamstring|\bHT\b|semitend|gracilis/i);
  const strekpees = !allo && heeft(t.graft, /patella|bot-pees|\bB?P?TB\b|quadriceps|\bQT\b/i);
  const meniscus = heeft(t.ingreep, /menisc|ramp|wortel/i) && heeft(t.ingreep, /herstel|hecht|transplant/i);
  const lijst = blok.oefeningen.map(o => {
    const vak = o.vak?.naam || '';
    const m = vak.match(/(\d+)(?:\s*[–-]\s*(\d+))?(\+)?\s*°/);
    const tot = m ? Number(m[2] || m[1]) : 0;
    return {
      naam: `${schema.oefeningen[o.oefening]?.naam || vak}${plaatsVan(schema, o) === 'praktijk' ? '' : ' (thuis)'}`,
      diep: !/OKC/.test(vak) && (tot > 90 || (tot === 90 && !!m?.[3]) || o.oefening === 'split-squat'),
      strek: !!m && Number(m[1]) === 0 && !/BFR/.test(vak),
      hamstring: /hamstring/i.test(`${vak} ${o.vak?.progressie || ''}`)
    };
  });
  const namen = soort => [...new Set(lijst.filter(x => x[soort]).map(x => x.naam))];
  const uit = [];
  const voeg = (soort, tekst) => { const n = namen(soort); if (n.length) uit.push({ tekst, oefeningen: n }); };
  if (meniscus) voeg('diep', `${t.ingreep}: geen belaste buiging voorbij 90° in de beschermde periode.`);
  if (strekpees) {
    voeg('diep', `Graft ${t.graft}: opletten met diep belast buigen.`);
    voeg('strek', `Graft ${t.graft}: opletten met zwaar volledig strekken.`);
  }
  if (hamstring && (week == null || week <= HAMSTRING_WEKEN)) voeg('hamstring', `Graft ${t.graft}: opletten met hamstringoefeningen in open keten in de eerste 5 à 6 weken, ook als opbouw.`);
  return uit;
}

// Laatste feedback na het oefenen in deze stap: enkel een volledige, groene ingave opent de volgende stap.
function knieKlaar(sessies, licht, sinds) {
  if (!licht) return { ok: false, tekst: 'Nog geen feedback van de patiënt in de laatste 3 dagen' };
  const s = sessies.find(x => x.datum === licht.datum);
  const kop = `Laatste feedback (${dagTekst(licht.datum)}): ${LICHT[licht.kleur].naam.toLowerCase()}`;
  if (licht.kleur !== 'groen') return { ok: false, tekst: `${kop}${licht.redenen.length ? `, ${licht.redenen.join(', ')}` : ''}` };
  if (s.gedaan === 'niet') return { ok: false, tekst: `${kop}, maar de patiënt oefende die dag niet` };
  if (s.pijn == null || !s.zwelling || !s.stijfheid) return { ok: false, tekst: `${kop}, maar pijn, zwelling of stijfheid is niet ingevuld` };
  if (sinds && s.datum <= sinds) return { ok: false, tekst: `${kop}, maar nog geen feedback sinds deze stap vrijgegeven is` };
  return { ok: true, tekst: `${kop}, geen extra pijn, zwelling of stijfheid` };
}

// doelen = voortgang van de huidige fase: { fase, voldaan, totaal }
export async function schemaPanelen(box, t, herlaad, doelen) {
  const { esc } = ctx;
  const schemas = (await laadSchemas()).filter(s => hoortBij(s, t.protocol_id));
  if (!schemas.length) { box.innerHTML = ''; return; }
  let licht = null, lichtGekend = true, sessies = [], rijen = [], reeksFout = '';
  await Promise.all([
    bron.sessiesVan(t.patient_id).then(r => { sessies = r; licht = huidigLicht(r, vandaag()); }).catch(() => { lichtGekend = false; }),
    bron.reeksenVan(t.patient_id).then(r => { rijen = r; }).catch(e => {
      reeksFout = /oefenreeksen|does not exist|schema cache/i.test(e.message || '') ? 'Voer eerst 026_oefenreeksen.sql uit in Supabase.' : (e.message || 'Er liep iets mis.');
    })
  ]);
  const weken = t.startdatum ? Math.floor((Date.now() - new Date(t.startdatum + 'T00:00:00').getTime()) / (7 * 864e5)) : null;
  const openDoelen = doelen ? doelen.totaal - doelen.voldaan : 0;
  const stap = (s, b) => `stap ${s.blokken.indexOf(b) + 1} van ${s.blokken.length}: ${b.titel}`;
  const stand = s => {
    const nu = huidigBlok(s, weken, (t.schemas || {})[s.id]);
    const i = s.blokken.indexOf(nu.blok);
    return { ...nu, vorige: s.blokken[i - 1], volgende: i < 0 ? null : s.blokken[i + 1], auto: blokVoorWeek(s, weken) };
  };

  box.innerHTML = schemas.map(s => {
    const inst = (t.schemas || {})[s.id];
    const { blok, wijze, vorige, volgende, auto } = stand(s);
    const ziet = blok ? `<b>${esc(stap(s, blok))}</b>${wijze === 'vrij' && inst.sinds ? ` · vrijgegeven op ${dagTekst(inst.sinds)}` : ''}`
      : wijze === 'uit' ? 'niets (verborgen)'
      : wijze === 'geen-datum' ? 'niets: er is geen operatiedatum ingevuld' : 'niets: de operatie is nog niet voorbij';
    const teVroeg = volgende && weken != null && weken < volgende.van;
    const nog = teVroeg ? volgende.van - weken : 0;
    const knie = lichtGekend ? knieKlaar(sessies, licht, wijze === 'vrij' ? inst.sinds : null) : { ok: false, tekst: 'De feedback van de patiënt kon niet opgehaald worden' };
    const meldingen = (b, kop) => { const a = aandacht(s, b, t, weken); return a.length ? `<div class="schema-aandacht"><b>${kop}</b><ul>${a.map(x => `<li>${esc(x.tekst)}<br><span class="hulp">${esc(x.oefeningen.join(' · '))}</span></li>`).join('')}</ul></div>` : ''; };
    const regel = (ok, tekst) => `<li class="${ok ? 'ok' : 'nog'}">${tekst}</li>`;
    return `
      <div class="paneel schema-paneel">
        <h2>${esc(s.titel_therapeut || s.titel)}${s.status === 'concept' ? ' <span class="label label-concept">concept</span>' : ''}</h2>
        <p>De patiënt ziet: ${ziet}${weken != null && auto && auto !== blok && wijze !== 'uit' ? `<br><span class="hulp">Volgens de datum (week ${weken}) kan hij ten vroegste aan ${esc(stap(s, auto))} zitten.</span>` : ''}</p>
        ${meldingen(blok, 'Let op bij deze patiënt, in deze stap')}
        ${blok ? `<details class="schema-reeksen" data-reeksen="${esc(s.id)}"><summary>Gewicht en herhalingen</summary><div></div></details>` : ''}
        ${volgende ? `
        <h3 class="schema-plaats">Voor je ${esc(stap(s, volgende))} vrijgeeft</h3>
        <ul class="schema-voorwaarden">
          ${weken == null ? regel(false, 'Er is geen operatiedatum ingevuld: kijk de week zelf na.')
            : regel(!teVroeg, `Ten vroegste vanaf week ${volgende.van}${teVroeg ? ` · nog ${nog} ${nog === 1 ? 'week' : 'weken'}` : ' · bereikt'}`)}
          ${doelen?.totaal ? regel(!openDoelen, `Doelen van fase ${doelen.fase}: ${doelen.voldaan} van ${doelen.totaal} voldaan`) : ''}
          ${regel(knie.ok, esc(knie.tekst))}
          ${(volgende.voorwaarden || []).map(v => `<li>Zelf na te gaan: ${esc(v)}</li>`).join('')}
        </ul>
        ${meldingen(volgende, 'Let op bij deze patiënt, in de volgende stap')}
        ${!teVroeg && !knie.ok ? '<p class="hulp">Vrijgeven kan zodra de patiënt na het oefenen aanduidt dat er geen extra pijn, zwelling of stijfheid is.</p>' : ''}` : blok ? '<p class="hulp">Dit is de laatste stap.</p>' : ''}
        <div class="knoppen">
          ${volgende ? `<button class="knop knop-hoofd" data-schema-vrij="${esc(s.id)}" ${teVroeg || !knie.ok ? 'disabled' : ''}>Volgende stap vrijgeven</button>` : ''}
          ${vorige ? `<button class="knop knop-plat" data-schema-terug="${esc(s.id)}">Eén stap terug</button>` : ''}
          <button class="knop knop-plat" data-bijsturen="${esc(s.id)}">Andere stap kiezen</button>
          <a class="knop knop-plat" href="#/schema/${encodeURIComponent(s.id)}${blok ? '/' + encodeURIComponent(blok.id) : ''}">Schema bekijken</a>
        </div>
      </div>`;
  }).join('');

  const zet = async (s, waarde, tekst) => {
    try { await bron.wijzigTraject(t.id, { schemas: { ...(t.schemas || {}), [s.id]: waarde } }); ctx.melding(tekst); herlaad(); }
    catch (e) {
      ctx.melding(/schemas/i.test(e.message || '') ? 'Voer eerst 018_oefenschemas.sql uit in Supabase.' : (e.message || 'Er liep iets mis.'));
    }
  };
  const naar = (s, b) => zet(s, { blok: b.id, sinds: vandaag() }, `De patiënt ziet nu ${stap(s, b)}.`);
  const koppel = (naam, fn) => box.querySelectorAll(`[data-${naam}]`).forEach(k =>
    k.addEventListener('click', () => fn(schemas.find(x => x.id === k.getAttribute(`data-${naam}`)))));

  // Per oefening van de huidige stap: vorige keren, of het zwaarder mag, en noteren
  box.querySelectorAll('[data-reeksen]').forEach(d => {
    const s = schemas.find(x => x.id === d.dataset.reeksen);
    const { blok } = stand(s);
    const vak = d.querySelector('div');
    if (reeksFout) { vak.innerHTML = `<p>${esc(reeksFout)}</p>`; return; }
    const basisVan = o => ({ patient_id: t.patient_id, schema_id: s.id, blok: blok.id, oefening: o.oefening, plaats: plaatsVan(s, o) });
    const oordeel = o => {
      const m = magZwaarder(reeksenVoor(rijen, reeksSleutel(basisVan(o))), blok.id, sessies);
      return m === 'ja' ? '<span class="label label-aan">Mag zwaarder</span> <span class="hulp">Twee keer na elkaar alles gehaald, met een rustige knie.</span>'
        : m === 'knie' ? '<span class="label label-concept">Nog niet verzwaren</span> <span class="hulp">Twee keer alles gehaald, maar er is geen volledige groene feedback van na die dag.</span>' : '';
    };
    vak.innerHTML = `<ul class="reeks-lijst">${blok.oefeningen.map((o, i) => `<li data-i="${i}">
      <h4>${esc(s.oefeningen[o.oefening]?.naam || o.vak?.naam || '')} <span class="hulp">· ${plaatsVan(s, o) === 'praktijk' ? 'praktijk' : 'thuis'} · ${esc(o.volume || '')}</span></h4>
      <p data-oordeel>${oordeel(o)}</p><div class="reeks-vak"></div><div data-verloop></div></li>`).join('')}</ul>`;
    vak.querySelectorAll('li[data-i]').forEach(li => {
      const o = blok.oefeningen[Number(li.dataset.i)];
      const verloop = () => {
        const alle = reeksenVoor(rijen, reeksSleutel(basisVan(o)));
        li.querySelector('[data-oordeel]').innerHTML = oordeel(o);
        li.querySelector('[data-verloop]').innerHTML = alle.length > 2 ? `<details><summary>Alle keren (${alle.length})</summary><ul>${alle.map(r => `<li>${datumKort(r.datum)}: ${esc(reeksTekst(r))}${r.gehaald ? ' · alles gehaald' : ''}</li>`).join('')}</ul></details>` : '';
      };
      verloop();
      reeksenVak(li.querySelector('.reeks-vak'), { ctx, o, basis: basisVan(o), rijen, bewaar: async rij => {
        try { await bron.bewaarReeksen(rij); } catch (e) { ctx.melding(e.message || 'Er liep iets mis.'); return false; }
        rijen = reeksenSamen(rijen, [rij]); verloop(); ctx.melding('Bewaard.');
        return true;
      } });
    });
  });

  koppel('schema-vrij', async s => {
    const { volgende } = stand(s);
    const letOp = [
      weken == null ? 'Er is geen operatiedatum ingevuld, dus de week kan niet nagekeken worden.' : '',
      openDoelen > 0 ? `Nog niet voldaan in fase ${doelen.fase}: ${openDoelen} van ${doelen.totaal} doelen.` : '',
      ...aandacht(s, volgende, t, weken).map(x => x.tekst)
    ].filter(Boolean);
    if (!await ctx.bevestig('Volgende stap vrijgeven?',
      `${letOp.length ? `Let op: ${letOp.join(' ')} ` : ''}De patiënt ziet daarna ${stap(s, volgende)}.`, 'Vrijgeven')) return;
    naar(s, volgende);
  });
  koppel('schema-terug', async s => {
    const { vorige } = stand(s);
    if (await ctx.bevestig('Eén stap terug?', `De patiënt ziet daarna weer ${stap(s, vorige)}.`, 'Terugzetten')) naar(s, vorige);
  });
  koppel('bijsturen', async s => {
    const { blok, wijze } = stand(s);
    const nu = wijze === 'uit' ? 'uit' : blok?.id || s.blokken[0].id;
    const r = await ctx.dialoog({
      titel: `${s.titel}: andere stap`, okTekst: 'Bewaren',
      velden: [
        { soort: 'uitleg', tekst: 'Kies zelf de stap, bijvoorbeeld als de patiënt later instapt of na een bijkomende ingreep. De app houdt je hier niet tegen als de week nog niet bereikt is of de feedback ontbreekt.' },
        { naam: 'keuze', label: 'Wat ziet deze patiënt?', soort: 'keuze', waarde: nu, opties: [
          ...s.blokken.map((b, i) => ({ waarde: b.id, label: `Stap ${i + 1}: ${b.titel}${weken != null && weken < b.van ? ' (week nog niet bereikt)' : ''}` })),
          { waarde: 'uit', label: 'Niet tonen aan de patiënt' }
        ] }
      ]
    });
    if (!r || (r.keuze === nu && wijze !== 'start' && (blok || wijze === 'uit'))) return;
    if (r.keuze === 'uit') zet(s, { uit: true }, 'De patiënt ziet dit schema niet meer.');
    else naar(s, s.blokken.find(b => b.id === r.keuze));
  });
}

// ---------- Therapeut: overzicht van alle blokken, met aanpassen ----------

const blokTitel = b => b.tot == null ? `Week ${b.van} en verder` : `Week ${b.van}–${b.tot}`;
const regels = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);
const slug = t => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'oefening';

// Bewaar een gewijzigde kopie van het schema in de databank en teken het scherm opnieuw
async function bewaar(s, wijzig, blokId) {
  const { _bron, _bijgewerkt, ...inhoud } = s;
  const kopie = structuredClone(inhoud);
  if (wijzig(kopie) === false) return;
  kopie.blokken.sort((a, b) => a.van - b.van);
  try {
    await bron.bewaarOefenschema(s.id, kopie, ctx.profielId());
    await laadSchemas({ vers: true });
    ctx.melding('Bewaard.');
    toonSchema([s.id, blokId || '']);
  } catch (e) {
    ctx.melding(/oefenschemas|relation|schema cache/i.test(e.message || '') ? 'Voer eerst 019_oefenschemas_bewerken.sql uit in Supabase.' : (e.message || 'Er liep iets mis.'));
  }
}

// Velden voor één regel in een blok (dosering in patiënttaal + vaktekst)
function regelVelden(s, o) {
  const def = s.oefeningen[o.oefening] || {};
  const v = o.vak || {};
  return [
    { naam: 'plaats', label: 'Waar?', soort: 'keuze', waarde: o.plaats || '', opties: [
      { waarde: '', label: `Standaard van de oefening (${def.plaats === 'praktijk' ? 'praktijk' : 'thuis'})` },
      { waarde: 'thuis', label: 'Thuis' }, { waarde: 'praktijk', label: 'Samen met je kine in de praktijk' }] },
    { soort: 'uitleg', tekst: 'Wat de patiënt leest. Korte zinnen, zonder vakjargon.' },
    { naam: 'frequentie', label: 'Hoe vaak', waarde: o.frequentie || '' },
    { naam: 'intensiteit', label: 'Hoe zwaar', waarde: o.intensiteit || '' },
    { naam: 'volume', label: 'Hoeveel', waarde: o.volume || '' },
    { naam: 'hoek', label: 'Hoek (optioneel)', waarde: o.hoek || '' },
    { naam: 'bereik', label: 'Bereik en tempo (optioneel)', waarde: o.bereik || '' },
    { naam: 'opmerking', label: 'Opmerking (optioneel)', waarde: o.opmerking || '' },
    { naam: 'progressie', label: 'Moeilijker maken', soort: 'tekstvak', rijen: 2, waarde: o.progressie || '', hulp: 'De app zet er "Als je kinesitherapeut zegt dat het mag:" voor.' },
    { soort: 'uitleg', tekst: 'Vaktekst (enkel voor het team).' },
    { naam: 'vak_naam', label: 'Oefening (vakterm)', waarde: v.naam || '' },
    { naam: 'vak_frequentie', label: 'Frequentie', waarde: v.frequentie || '' },
    { naam: 'vak_intensiteit', label: 'Intensiteit', waarde: v.intensiteit || '' },
    { naam: 'vak_volume', label: 'Volume', waarde: v.volume || '' },
    { naam: 'vak_progressie', label: 'Progressie', soort: 'tekstvak', rijen: 2, waarde: v.progressie || '' },
    { naam: 'vak_bereik', label: 'Bereik (optioneel)', waarde: v.bereik || '' }
  ];
}
function regelUit(r, oefening) {
  const o = { oefening, vak: { naam: r.vak_naam, frequentie: r.vak_frequentie, intensiteit: r.vak_intensiteit, volume: r.vak_volume, progressie: r.vak_progressie } };
  if (r.vak_bereik) o.vak.bereik = r.vak_bereik;
  ['frequentie', 'intensiteit', 'volume', 'progressie'].forEach(k => { o[k] = r[k] || ''; });
  ['hoek', 'bereik', 'opmerking', 'plaats'].forEach(k => { if (r[k]) o[k] = r[k]; });
  return o;
}
const oefeningVelden = def => [
  { naam: 'naam', label: 'Naam voor de patiënt', waarde: def.naam || '', verplicht: true },
  { naam: 'plaats', label: 'Standaard: waar?', soort: 'keuze', waarde: def.plaats || 'thuis', opties: [
    { waarde: 'thuis', label: 'Thuis' }, { waarde: 'praktijk', label: 'Samen met je kine in de praktijk' }] },
  { naam: 'uitvoering', label: 'Zo doe je het', soort: 'tekstvak', rijen: 6, waarde: (def.uitvoering || []).join('\n'), hulp: 'Eén stap per regel.' },
  { naam: 'video', label: 'Video (link van YouTube)', waarde: def.video || '', inputmode: 'url', placeholder: 'https://youtu.be/…', hulp: 'Leeg = geen video.' }
];
// Een oefening uit het dialoogvenster. Een link die geen YouTube-video is, wordt niet bewaard.
function oefeningUit(r, oud = {}) {
  const { video, ...rest } = oud;
  if (r.video && !youtubeVideo(r.video)) ctx.melding('Die link is geen YouTube-video. De video is niet bewaard.');
  const link = !r.video ? '' : youtubeVideo(r.video) ? r.video : video;
  return { ...rest, naam: r.naam, plaats: r.plaats, uitvoering: regels(r.uitvoering), ...(link ? { video: link } : {}) };
}

// Opengeklapte oefeningen in het overzicht: blijven open als het scherm na een wijziging opnieuw getekend wordt
const opengeklapt = new Set();
let weergave = 'vak'; // 'vak' (therapeut) of 'patient': in welke taal de tabel staat

export async function toonSchema(delen) {
  const { esc, inhoud } = ctx;
  $('#terug').hidden = false;
  const thuis = `<a href="#/">${esc(ctx.appTitel())}</a> <span class="sep">›</span>`;
  let s;
  try { s = await laadSchema(delen[0], { vers: true }); } catch (e) {
    $('#kruimels').innerHTML = `${thuis} <span class="huidig">Schema</span>`;
    inhoud.innerHTML = `<h1>Schema</h1><div class="leeg">${esc(e.message)}</div>`;
    return;
  }
  const blok = s.blokken.find(b => b.id === delen[1]) || null; // null = alle weken
  const online = navigator.onLine;
  $('#kruimels').innerHTML = `${thuis} <a href="#/protocollen">Protocollen</a> <span class="sep">›</span> <span class="huidig">${esc(s.titel)}</span>`;
  document.title = s.titel_therapeut || s.titel;
  const knop = (actie, i, tekst, { extra = '', uit = false, label = '' } = {}) =>
    `<button class="knop knop-plat klein ${extra}" data-actie="${actie}" data-i="${i}" ${label ? `aria-label="${label}"` : ''} ${online && !uit ? '' : 'disabled'}>${tekst}</button>`;
  const sleutel = (b, x) => [s.id, b.id, x.o.oefening, plaatsVan(s, x.o)].join('/');
  const adres = b => `#/schema/${encodeURIComponent(s.id)}${b ? '/' + encodeURIComponent(b.id) : ''}`;
  const uitleg = (b, x) => ({
    open: opengeklapt.has(sleutel(b, x)),
    html: `${oefeningHtml(s, x.o, esc, { kop: weergave === 'vak' ? 'h3' : '' })}
      ${x.o.vak?.bereik ? `<h2 class="schema-kop">Bereik (enkel voor het team)</h2><p>${esc(x.o.vak.bereik)}</p>` : ''}
      ${blok ? `<div class="knoppen schema-acties">
        ${knop('regel', x.i, 'Dosering wijzigen')}
        ${knop('oefening', x.i, 'Oefening wijzigen')}
        ${knop('op', x.i, '↑', { uit: x.i === 0, label: 'Naar boven' })}
        ${knop('neer', x.i, '↓', { uit: x.i === b.oefeningen.length - 1, label: 'Naar onder' })}
        ${knop('weg', x.i, 'Uit dit blok', { extra: 'knop-gevaar' })}
      </div>` : ''}`
  });
  const opties = {
    uitleg,
    naam: (b, x, tekst) => `<button type="button" class="st-knop" data-klap="${esc(sleutel(b, x))}" aria-expanded="${opengeklapt.has(sleutel(b, x))}">${tekst}</button>`
  };
  const tabel = () => blok ? schemaTabel(s, blok, weergave, esc, opties) : s.blokken.map(b => weekBalk(s, b, weergave, esc, opties, {
    onder: weergave === 'vak' ? b.poort || '' : '',
    extra: `<div class="knoppen"><a class="knop knop-plat klein" href="${adres(b)}">Deze week aanpassen</a></div>`
  })).join('');
  inhoud.innerHTML = `
    <h1>${esc(s.titel_therapeut || s.titel)}${s.status === 'concept' ? ' <span class="label label-concept">concept</span>' : ''}</h1>
    <p class="ondertitel">De patiënt ziet enkel de stap die je voor hem vrijgaf, in patiënttaal. De week is de vroegste datum.</p>
    <p class="hulp">${s._bron === 'databank'
      ? `Aangepast in de app${s._bijgewerkt ? ` · laatst bewaard op ${new Date(s._bijgewerkt).toLocaleString('nl-BE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : ''}.`
      : 'Dit is nog de startinhoud uit het werkboek. Je eerste wijziging bewaart het schema in de databank; vanaf dan geldt jouw versie, ook voor de patiënt.'}
      ${online ? '' : ' <b>Zonder internet kan je niets wijzigen.</b>'}</p>
    <div class="beheer-balk">
      <button class="knop knop-plat" id="schema-algemeen" ${online ? '' : 'disabled'}>Algemene teksten</button>
      <button class="knop knop-plat" id="schema-videos" ${online ? '' : 'disabled'}>Video's (${Object.values(s.oefeningen).filter(d => youtubeVideo(d.video)).length} van ${Object.keys(s.oefeningen).length})</button>
    </div>
    ${blok ? `<nav class="schema-blokken" aria-label="Weken">${[null, ...s.blokken].map(b => `
      <a class="knop ${b === blok ? 'knop-hoofd' : 'knop-plat'} klein" href="${adres(b)}" ${b === blok ? 'aria-current="page"' : ''}>${b ? esc(b.titel) : 'Alle weken'}</a>`).join('')}</nav>
    <div class="strook-kop">
      <h2>${esc(blok.titel)} <span class="hulp">· ${esc(blok.poort || '')}</span></h2>
      <button class="knop knop-plat klein" id="blok-wijzig" ${online ? '' : 'disabled'}>Weken en voorwaarden wijzigen</button>
    </div>
    ${blok.voorwaarden?.length ? `<p class="hulp">Voor je deze stap vrijgeeft:</p><ul class="schema-voorwaarden">${blok.voorwaarden.map(v => `<li>${esc(v)}</li>`).join('')}</ul>` : ''}` : ''}
    <div class="schema-weergave" role="group" aria-label="Weergave">
      ${[['vak', 'Therapeut'], ['patient', 'Patiënt']].map(([w, n]) => `<button type="button" class="knop ${weergave === w ? 'knop-hoofd' : 'knop-plat'} klein" data-weergave="${w}" aria-pressed="${weergave === w}">${n}</button>`).join('')}
      <span class="hulp">${blok ? 'Tik op een oefening voor de uitleg.' : 'Tik op een week om de oefeningen te zien.'}</span>
    </div>
    <div id="schema-tabel">${tabel()}</div>
    ${blok && !blok.oefeningen.length ? '<div class="leeg">Nog geen oefeningen in dit blok.</div>' : ''}
    ${blok ? `<div class="knoppen"><button class="knop knop-hoofd" id="regel-nieuw" ${online ? '' : 'disabled'}>+ Oefening toevoegen aan dit blok</button></div>` : ''}
    <details class="paneel schema-bron"><summary>Bron en afspraken</summary>
      <p>${esc(s.bron || '')}</p>
      <ul>${(s.notitie_therapeut || []).map(n => `<li>${esc(n)}</li>`).join('')}</ul>
    </details>`;

  inhoud.querySelectorAll('[data-klap]').forEach(k => k.addEventListener('click', () => {
    const uit = k.closest('tr').nextElementSibling;
    uit.hidden = !uit.hidden;
    k.setAttribute('aria-expanded', String(!uit.hidden));
    if (uit.hidden) opengeklapt.delete(k.dataset.klap); else opengeklapt.add(k.dataset.klap);
  }));
  inhoud.querySelectorAll('[data-weergave]').forEach(k => k.addEventListener('click', () => {
    if (weergave === k.dataset.weergave) return;
    weergave = k.dataset.weergave;
    const y = window.scrollY;
    toonSchema(delen).then(() => { window.scrollTo(0, y); $(`[data-weergave="${weergave}"]`)?.focus({ preventScroll: true }); });
  }));
  const bi = s.blokken.indexOf(blok);
  const metBlok = fn => kopie => fn(kopie.blokken[bi], kopie);

  $('#schema-algemeen')?.addEventListener('click', async () => {
    const r = await ctx.dialoog({ titel: 'Algemene teksten', okTekst: 'Bewaren', velden: [
      { naam: 'titel', label: 'Titel voor de patiënt', waarde: s.titel || '', verplicht: true },
      { naam: 'uitleg', label: 'Uitleg voor de patiënt', soort: 'tekstvak', rijen: 3, waarde: s.uitleg || '' },
      { naam: 'pijnregel', label: 'Pijnregel voor de patiënt', soort: 'tekstvak', rijen: 3, waarde: s.pijnregel || '' },
      { naam: 'status', label: 'Status', soort: 'keuze', waarde: s.status || 'concept', opties: [
        { waarde: 'concept', label: 'Concept (nog na te kijken)' }, { waarde: 'goedgekeurd', label: 'Goedgekeurd' }] },
      { naam: 'notities', label: 'Afspraken voor het team', soort: 'tekstvak', rijen: 4, waarde: (s.notitie_therapeut || []).join('\n'), hulp: 'Eén afspraak per regel.' }
    ] });
    if (!r) return;
    bewaar(s, k => { k.titel = r.titel; k.uitleg = r.uitleg; k.pijnregel = r.pijnregel; k.status = r.status; k.notitie_therapeut = regels(r.notities); }, blok?.id);
  });

  // Alle video's in één keer: een veld per oefening
  $('#schema-videos')?.addEventListener('click', async () => {
    const alle = Object.entries(s.oefeningen);
    const r = await ctx.dialoog({ titel: "Video's van YouTube", okTekst: 'Bewaren', velden: [
      { soort: 'uitleg', tekst: 'Plak per oefening de link van YouTube. De patiënt ziet dan een knop "Bekijk de video". Een verborgen video mag, een privévideo werkt niet.' },
      ...alle.map(([, d], i) => ({ naam: `video${i}`, label: d.naam, waarde: d.video || '', inputmode: 'url', placeholder: 'https://youtu.be/…' }))
    ] });
    if (!r) return;
    const fout = alle.filter((_, i) => r[`video${i}`] && !youtubeVideo(r[`video${i}`])).map(([, d]) => d.naam);
    await bewaar(s, k => alle.forEach(([id], i) => {
      const link = r[`video${i}`];
      if (!link) delete k.oefeningen[id].video;
      else if (youtubeVideo(link)) k.oefeningen[id].video = link;
    }), blok?.id);
    if (fout.length) ctx.melding(`Geen YouTube-link, niet bewaard: ${fout.join(', ')}.`);
  });

  $('#blok-wijzig')?.addEventListener('click', async () => {
    const r = await ctx.dialoog({ titel: `${blok.titel}: weken en voorwaarden`, okTekst: 'Bewaren', velden: [
      { soort: 'uitleg', tekst: 'Week 0 is de eerste week na de operatie. Je kan deze stap ten vroegste vrijgeven vanaf de week "van".' },
      { naam: 'van', label: 'Van week', type: 'number', inputmode: 'numeric', waarde: blok.van, verplicht: true },
      { naam: 'tot', label: 'Tot week', type: 'number', inputmode: 'numeric', waarde: blok.tot ?? '', hulp: 'Leeg = en verder.' },
      { naam: 'poort', label: 'Fase (enkel voor het team)', waarde: blok.poort || '' },
      { naam: 'voorwaarden', label: 'Voorwaarden om deze stap vrij te geven', soort: 'tekstvak', rijen: 4, waarde: (blok.voorwaarden || []).join('\n'), hulp: 'Eén voorwaarde per regel. Enkel voor het team.' }
    ] });
    if (!r) return;
    const van = Number(r.van), tot = r.tot === '' ? null : Number(r.tot);
    if (!Number.isFinite(van) || van < 0 || (tot != null && !(tot > van))) { ctx.melding('"Tot" moet groter zijn dan "van".'); return; }
    bewaar(s, metBlok(b => { b.van = van; b.tot = tot; b.poort = r.poort; b.voorwaarden = regels(r.voorwaarden); b.titel = blokTitel(b); }), blok.id);
  });

  $('#regel-nieuw')?.addEventListener('click', async () => {
    const opties = Object.entries(s.oefeningen).sort((a, b) => a[1].naam.localeCompare(b[1].naam, 'nl'))
      .map(([id, d]) => ({ waarde: id, label: `${d.naam} (${d.plaats === 'praktijk' ? 'praktijk' : 'thuis'})` }));
    const k = await ctx.dialoog({ titel: 'Oefening toevoegen', okTekst: 'Verder', velden: [
      { naam: 'oefening', label: 'Welke oefening?', soort: 'keuze', waarde: opties[0]?.waarde || '__nieuw', opties: [...opties, { waarde: '__nieuw', label: '+ Nieuwe oefening…' }] }
    ] });
    if (!k) return;
    let id = k.oefening, nieuweDef = null;
    if (id === '__nieuw') {
      const d = await ctx.dialoog({ titel: 'Nieuwe oefening', okTekst: 'Verder', velden: oefeningVelden({}) });
      if (!d) return;
      id = slug(d.naam); let n = 2; while (s.oefeningen[id]) id = `${slug(d.naam)}-${n++}`;
      nieuweDef = oefeningUit(d);
    }
    const r = await ctx.dialoog({ titel: `Dosering in ${blok.titel}`, okTekst: 'Toevoegen', velden: regelVelden({ ...s, oefeningen: { ...s.oefeningen, ...(nieuweDef ? { [id]: nieuweDef } : {}) } }, { oefening: id }) });
    if (!r) return;
    bewaar(s, (kopie) => { if (nieuweDef) kopie.oefeningen[id] = nieuweDef; kopie.blokken[bi].oefeningen.push(regelUit(r, id)); }, blok.id);
  });

  inhoud.querySelectorAll('[data-actie]').forEach(el => el.addEventListener('click', async () => {
    const i = Number(el.dataset.i), o = blok.oefeningen[i], def = s.oefeningen[o.oefening] || {};
    if (el.dataset.actie === 'regel') {
      const r = await ctx.dialoog({ titel: `${def.naam || o.vak?.naam}: dosering in ${blok.titel}`, okTekst: 'Bewaren', velden: regelVelden(s, o) });
      if (r) bewaar(s, metBlok(b => { b.oefeningen[i] = regelUit(r, o.oefening); }), blok.id);
    } else if (el.dataset.actie === 'oefening') {
      const aantal = s.blokken.filter(b => b.oefeningen.some(x => x.oefening === o.oefening)).length;
      const r = await ctx.dialoog({ titel: 'Oefening wijzigen', okTekst: 'Bewaren', velden: [
        { soort: 'uitleg', tekst: `Geldt voor ${aantal === 1 ? 'het ene blok' : `alle ${aantal} blokken`} waarin deze oefening staat. De dosering wijzig je per blok.` },
        ...oefeningVelden(def)] });
      const nieuw = r && oefeningUit(r, def);
      if (r) bewaar(s, k => { k.oefeningen[o.oefening] = nieuw; }, blok.id);
    } else if (el.dataset.actie === 'op' || el.dataset.actie === 'neer') {
      const j = el.dataset.actie === 'op' ? i - 1 : i + 1;
      bewaar(s, metBlok(b => { [b.oefeningen[i], b.oefeningen[j]] = [b.oefeningen[j], b.oefeningen[i]]; }), blok.id);
    } else if (el.dataset.actie === 'weg') {
      if (!await ctx.bevestig('Uit dit blok halen?', `"${def.naam || o.vak?.naam}" verdwijnt uit ${blok.titel}. De andere blokken blijven zoals ze zijn.`, 'Verwijderen')) return;
      bewaar(s, metBlok(b => { b.oefeningen.splice(i, 1); }), blok.id);
    }
  }));
}
