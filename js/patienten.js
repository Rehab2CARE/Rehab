// Fase 3: patiëntaccounts en oefenprogramma's (enkel in de gedeelde modus, met Supabase).
//
// Therapeut (in Beheer):  #/patienten                      lijst + patiënt toevoegen
//                         #/patienten/bekijk               patiëntenmodus: kies een patiënt
//                         #/patienten/<id>                 programma's van één patiënt
//                         #/patienten/<id>/programma/<pid> programma samenstellen (fiches + dosering)
// Patiënt (eigen login):  #/                               Vandaag (startscherm)
//                         #/oefenen, #/kalender, #/vooruitgang, #/resultaten
//                         #/oefening/<itemId>              één oefening met de fiche
//                         #/schema/<id>/<nr>               één oefening uit een oefenschema (bv. quadriceps)
//
// Minimale gegevens: een code (PT-…) en eventueel een voornaam of initialen. Geen medische gegevens.

import { db } from './db.js';
import * as bron from './bron.js';
import { gekozenFiches, leegSelectie, bijSelectieWijziging } from './delen.js';
import { toonPatientResultaten } from './testen.js';
import { koppelKalender, dagAanduiden, bedankTekst, vandaag as vandaagLokaal, dagenGeleden, datumKort } from './sessies.js';
import { reeksenVak, reeksenSamen, reeksenBezig } from './reeksen.js';
import { WACHTRIJ_SLEUTEL, laadWachtrij, zetInWachtrij, nietVerstuurd, samenvoegen, metWachtrij, wachtendeReeksen, verstuurWachtrij } from './wachtrij.js';
import { huidigLicht, ongezien, patientTekst, redenenPatient, LICHT, GRENZEN, DRINGEND } from './verkeerslicht.js';
import { faseTitel, slotenHtml, vooruitgangHtml } from './vooruitgang.js';
import { videoSpeelt } from './video.js';
import { laadSchemas, huidigBlok, hoortBij, patientSectie, patientOefening, vandaagBalk, plaatsVan } from './schemas.js';

let ctx = null;          // hulpmiddelen uit app.js (zie initPatienten)
let blobUrl = null;      // blob-URL van de geopende fiche in de patiëntweergave

const $ = sel => document.querySelector(sel);

export function initPatienten(hulp) { ctx = hulp; }

// ---------- Kiesmodus: fiches kiezen voor een programma, vanaf de startpagina ----------
// Vanuit een programma tik je op "Toevoegen": de app gaat naar de startpagina en onderaan verschijnt een balk.
// Je kiest fiches met het knopje +, en met "Toevoegen" komen ze in het programma.

const KIES = 'kiesVoorProgramma';
let kiesActief = false;

const kiesModus = () => { try { return JSON.parse(sessionStorage.getItem(KIES) || 'null'); } catch { return null; } };
function zetKiesModus(info) {
  try { if (info) sessionStorage.setItem(KIES, JSON.stringify(info)); else sessionStorage.removeItem(KIES); } catch { /* privémodus */ }
}

// actief = de therapeut is in Beheer (gedeelde modus). Wordt opgeroepen bij elk scherm en bij elke keuze.
export function werkKiesbalkBij(actief = kiesActief) {
  kiesActief = actief;
  const balk = $('#kiesbalk');
  if (!balk || !ctx) return;
  const m = actief ? kiesModus() : null;
  document.body.classList.toggle('kiesmodus', !!m);
  if (!m) { balk.hidden = true; balk.innerHTML = ''; return; }
  const n = gekozenFiches().length;
  balk.hidden = false;
  balk.innerHTML = `
    <div class="kiesbalk-tekst">
      <span>Fiches kiezen voor <b>${ctx.esc(m.titel)}</b>${m.sub ? ' · ' + ctx.esc(m.sub) : ''}</span>
      <span class="hulp">Tik op <b>+</b> bij elke fiche. Je kan ook zoeken.</span>
    </div>
    <button type="button" class="knop knop-plat" id="kies-annuleer">Annuleren</button>
    <button type="button" class="knop knop-hoofd" id="kies-klaar" ${n ? '' : 'disabled'}>Toevoegen (${n})</button>`;
  $('#kies-annuleer').addEventListener('click', () => {
    zetKiesModus(null);
    leegSelectie();
    location.hash = m.terug;
  });
  $('#kies-klaar').addEventListener('click', () => kiesKlaar(m));
}

// Waar kunnen gekozen fiches naartoe? soort → async (id, gekozen) => aantal toegevoegd
const kiesDoelen = {
  programma: async (progId, gekozen) => {
    const g = await bron.programma(progId);
    const items = g.programma_items || [];
    const bestaand = new Set(items.map(it => it.fiche_id));
    let volgorde = items.reduce((mx, it) => Math.max(mx, it.volgorde + 1), 0);
    const nieuw = gekozen.filter(x => !bestaand.has(x.id));
    if (nieuw.length) await bron.voegItemsToe(nieuw.map(x => ({ programma_id: progId, fiche_id: x.id, volgorde: volgorde++ })));
    return nieuw.length;
  }
};
export function registreerKiesDoel(soort, fn) { kiesDoelen[soort] = fn; }

// Start de kiesmodus: info = { soort, id, titel, sub, terug }
export function startKiesModus(info) {
  leegSelectie(); // een eventuele selectie om door te sturen niet per ongeluk meenemen
  zetKiesModus(info);
  location.hash = '#/';
}

async function kiesKlaar(m) {
  const knop = $('#kies-klaar');
  if (knop) knop.disabled = true;
  try {
    const n = await kiesDoelen[m.soort](m.id, gekozenFiches());
    zetKiesModus(null);
    leegSelectie();
    ctx.melding(`${n} ${n === 1 ? 'oefening' : 'oefeningen'} toegevoegd aan ${m.titel}.`);
    location.hash = m.terug;
  } catch (e) {
    ctx.melding(e.message);
    if (knop) knop.disabled = false;
  }
}

bijSelectieWijziging(() => werkKiesbalkBij());

const doseringTekst = it => {
  const delen = [];
  if (it.sets && it.herhalingen) delen.push(`${it.sets} × ${it.herhalingen}`);
  else if (it.sets) delen.push(`${it.sets} sets`);
  else if (it.herhalingen) delen.push(it.herhalingen);
  if (it.frequentie) delen.push(it.frequentie);
  return delen.join(' · ');
};

const naamVan = p => p.naam ? `${p.naam} (${p.code})` : p.code;

// ===================================================================================
// Therapeut
// ===================================================================================

// Signalen: per patiënt het ergste oranje of rode signaal dat het team nog niet gezien heeft (rood gaat voor).
// Betere feedback nadien haalt een signaal niet weg: enkel "Gezien" bij de oefensessies doet dat.
// Een week ruimer ophalen dan GRENZEN.terugkijk, zodat "blijft hangen" en "pijn stijgt" ook aan de rand van de periode kloppen.
async function haalSignalen() {
  const perPatient = new Map();
  for (const s of await bron.sessiesSinds(dagenGeleden(GRENZEN.terugkijk + 7))) {
    if (!perPatient.has(s.patient_id)) perPatient.set(s.patient_id, []);
    perPatient.get(s.patient_id).push(s);
  }
  const uit = new Map();
  for (const [pid, lijst] of perPatient) {
    const nieuw = ongezien(lijst).filter(l => l.datum >= dagenGeleden(GRENZEN.terugkijk));
    if (nieuw.length) uit.set(pid, nieuw.find(l => l.kleur === 'rood') || nieuw[0]);
  }
  return uit;
}

// Aantal signalen op de tegel Patiënten (startscherm in Beheer); wordt ingevuld zodra de gegevens er zijn.
async function vulTegelSignalen() {
  const vak = $('#tegel-signalen');
  if (!vak || !navigator.onLine) return;
  try {
    const kleuren = [...(await haalSignalen()).values()].map(l => l.kleur);
    if (!vak.isConnected) return;
    vak.innerHTML = ['rood', 'oranje'].map(k => [k, kleuren.filter(x => x === k).length]).filter(([, n]) => n)
      .map(([k, n]) => `<span class="signaal-tel"><i class="licht-bol licht-${k}"></i> ${n} ${k}</span>`).join('');
  } catch { if (vak.isConnected) vak.textContent = 'Signalen konden niet geladen worden.'; }
}

export function patientenTegel(esc) {
  setTimeout(vulTegelSignalen, 0);
  return `
      <div class="tegel tegel-patienten">
        <a class="tegel-link" href="#/patienten">
          <span class="tegel-titel">Patiënten</span>
          <span class="tegel-sub">Accounts en oefenprogramma's</span>
          <span id="tegel-signalen" class="tegel-signalen"></span>
        </a>
      </div>
      <div class="tegel">
        <a class="tegel-link" href="#/patienten/bekijk">
          <span class="tegel-titel">Patiëntenmodus</span>
          <span class="tegel-sub">Bekijk de app zoals een patiënt</span>
        </a>
      </div>`;
}

export async function toonTherapeut(delen) {
  const { esc, inhoud } = ctx;
  $('#terug').hidden = false;
  const thuis = `<a href="#/">${esc(ctx.appTitel())}</a> <span class="sep">›</span>`;
  inhoud.innerHTML = '<p class="ondertitel">Even geduld…</p>';
  if (!navigator.onLine) {
    $('#kruimels').innerHTML = `${thuis} <span class="huidig">Patiënten</span>`;
    inhoud.innerHTML = '<h1>Patiënten</h1><div class="leeg">Zonder internet kan je de patiënten niet bekijken.</div>';
    return;
  }
  try {
    if (!delen.length) return await lijst(thuis);
    if (delen[0] === 'bekijk') return await kiesVoorbeeld(thuis);
    if (delen[1] === 'programma' && delen[2]) return await programmaScherm(delen[0], delen[2], thuis);
    if (delen[1] === 'criteria' && ctx.criteriaScherm) return await ctx.criteriaScherm(delen[0], Number(delen[2]) || null, thuis);
    if (delen[1] === 'testen' && ctx.testenScherm) return await ctx.testenScherm(delen[0], thuis);
    if (delen[1] === 'test' && delen[2] && ctx.testmomentScherm) return await ctx.testmomentScherm(delen[0], delen[2], thuis);
    if (delen[1]) { location.hash = `#/patienten/${delen[0]}`; return; }
    return await patientScherm(delen[0], thuis);
  } catch (e) {
    inhoud.innerHTML = `<h1>Patiënten</h1><div class="leeg">${esc(e.message || 'Er liep iets mis.')}</div>`;
  }
}

async function lijst(thuis) {
  const { esc, inhoud } = ctx;
  $('#kruimels').innerHTML = `${thuis} <span class="huidig">Patiënten</span>`;
  const [rijen, signalen] = await Promise.all([bron.patienten(), haalSignalen().catch(() => null)]);
  const rij = p => {
    const actief = (p.programmas || []).filter(x => x.actief).length;
    const t = (p.patient_trajecten || []).find(x => x.actief);
    const l = signalen?.get(p.id);
    return `<li class="${l ? `rij-signaal rij-signaal-${l.kleur}` : ''}"><a href="#/patienten/${encodeURIComponent(p.id)}" ${l ? `data-signaal="${esc(p.id)}"` : ''}>
      <span class="lijst-titel">${esc(p.naam || p.code)}</span>
      ${l ? `<span class="lijst-signaal"><i class="licht-bol licht-${l.kleur}"></i> <b>${LICHT[l.kleur].naam}</b> · ${esc(datumKort(l.datum))} · ${esc(l.redenen.join(', '))}</span>` : ''}
      <span class="lijst-sub">${esc(p.code)}${t ? ` · ${esc(t.protocol_id.toUpperCase())} fase ${t.huidige_fase}` : ''} · ${actief} ${actief === 1 ? 'actief programma' : "actieve programma's"}</span>
    </a></li>`;
  };
  // Rood eerst, dan oranje; binnen een kleur de recentste feedback bovenaan
  const metSignaal = rijen.filter(p => signalen?.has(p.id)).sort((a, b) => {
    const x = signalen.get(a.id), y = signalen.get(b.id);
    return (y.kleur === 'rood') - (x.kleur === 'rood') || y.datum.localeCompare(x.datum);
  });
  const andere = rijen.filter(p => !signalen?.has(p.id));
  inhoud.innerHTML = `
    <h1>Patiënten</h1>
    <p class="ondertitel">Elke patiënt krijgt een code en een wachtwoord om thuis zijn programma te bekijken.</p>
    <div class="beheer-balk">
      <button class="knop knop-hoofd" id="nieuwe-patient">+ Patiënt toevoegen</button>
      <a class="knop knop-plat" href="#/protocollen">Alle protocollen</a>
    </div>
    ${signalen ? '' : '<p class="signaal" id="signalen-fout">De signalen konden niet geladen worden. Open een patiënt om de oefensessies na te kijken.</p>'}
    ${metSignaal.length ? `<h2 class="lijst-kop">Signalen (${metSignaal.length})</h2>
      <p class="hulp">Oranje of rode feedback die nog niemand van het team gezien heeft. Open de patiënt en tik op <b>Gezien</b>.</p>
      <ul class="lijst lijst-signalen">${metSignaal.map(rij).join('')}</ul>
      ${andere.length ? '<h2 class="lijst-kop">Andere patiënten</h2>' : ''}` : ''}
    ${andere.length ? `<ul class="lijst">${andere.map(rij).join('')}</ul>` : ''}
    ${rijen.length ? '' : '<div class="leeg">Nog geen patiënten.</div>'}`;
  // Vanuit een signaal meteen de oefensessies tonen
  inhoud.querySelectorAll('[data-signaal]').forEach(a => a.addEventListener('click', () => zetOpenStrook(a.dataset.signaal, 'sessies')));

  $('#nieuwe-patient').addEventListener('click', async () => {
    const r = await ctx.dialoog({
      titel: 'Patiënt toevoegen',
      okTekst: 'Aanmaken',
      velden: [
        { soort: 'uitleg', tekst: 'De app maakt een patiëntcode en een wachtwoord. Die geef je mee op papier of als QR-code.' },
        { naam: 'naam', label: 'Voornaam of initialen (optioneel)', hulp: 'Geen achternaam, geboortedatum of diagnose. De volledige gegevens blijven in je praktijksoftware.' }
      ]
    });
    if (!r) return;
    try {
      ctx.melding('Patiënt aanmaken…');
      const uit = await bron.maakPatient(r.naam);
      await toonToegangskaart({ code: uit.code, wachtwoord: uit.wachtwoord, naam: r.naam, nieuw: true });
      location.hash = `#/patienten/${encodeURIComponent(uit.id)}`;
    } catch (e) { ctx.melding(e.message); }
  });
}

// Tegels op het scherm van een patiënt (de opvolging staat er altijd boven, die is niet inklapbaar)
const STROKEN = [
  { id: 'notities', titel: 'Notities' },
  { id: 'testen', titel: 'Testresultaten' },
  { id: 'programmas', titel: "Oefenprogramma's" },
  { id: 'sessies', titel: 'Oefensessies' }
];
const OPEN_STROOK = 'openStrook';
const openStrookVan = pid => { try { return JSON.parse(sessionStorage.getItem(OPEN_STROOK) || '{}')[pid] || null; } catch { return null; } };
function zetOpenStrook(pid, id) {
  try {
    const m = JSON.parse(sessionStorage.getItem(OPEN_STROOK) || '{}');
    if (id) m[pid] = id; else delete m[pid];
    sessionStorage.setItem(OPEN_STROOK, JSON.stringify(m));
  } catch { /* zonder opslag: gewoon niet onthouden */ }
}

async function patientScherm(pid, thuis) {
  const { esc, inhoud } = ctx;
  const p = (await bron.patienten()).find(x => x.id === pid);
  if (!p) { location.hash = '#/patienten'; return; }
  const progs = await bron.programmasVan(pid);
  $('#kruimels').innerHTML = `${thuis} <a href="#/patienten">Patiënten</a> <span class="sep">›</span> <span class="huidig">${esc(p.naam || p.code)}</span>`;
  inhoud.innerHTML = `
    <h1>${esc(p.naam || p.code)}</h1>
    <p class="ondertitel">Code ${esc(p.code)}</p>
    <div id="therapeut-vak"></div>
    <div class="beheer-balk">
      <button class="knop knop-plat" id="bekijk-als">Bekijk als patiënt</button>
      <button class="knop knop-plat" id="wijzig-naam">Naam wijzigen</button>
      <button class="knop knop-plat" id="nieuwe-code">Nieuwe toegangscode</button>
      <button class="knop knop-gevaar" id="verwijder">Patiënt verwijderen</button>
    </div>
    <div id="games-vak"></div>
    <section class="strook" id="strook-opvolging"><div id="opvolging"><p class="ondertitel">Opvolging laden…</p></div></section>
    <nav class="sprongen tegels-strook" aria-label="Onderdelen van de patiënt">
      ${STROKEN.map(x => `<button type="button" class="knop knop-plat" data-strook="${x.id}" aria-expanded="false" aria-controls="strook-${x.id}">${x.titel}</button>`).join('')}
    </nav>
    <section class="strook" id="strook-notities" hidden><div id="notities-vak"><p class="ondertitel">Notities laden…</p></div></section>
    <section class="strook" id="strook-testen" hidden><div id="testresultaten-vak"><p class="ondertitel">Testresultaten laden…</p></div></section>
    <section class="strook paneel strook-programmas" id="strook-programmas" hidden>
      <div class="strook-kop">
        <h2>Oefenprogramma's</h2>
        <button class="knop knop-hoofd" id="nieuw-programma">+ Nieuw programma</button>
      </div>
    ${progs.length ? `<ul class="lijst">${[...progs].sort((a, b) => (b.actief - a.actief)).map(g => `
      <li><a href="#/patienten/${encodeURIComponent(pid)}/programma/${encodeURIComponent(g.id)}">
        <span class="lijst-titel">${esc(g.titel)} <span class="label ${g.actief ? 'label-aan' : ''}">${g.actief ? 'Actief' : 'Gestopt'}</span>${g.fase_nummer ? ' <span class="label">opvolging</span>' : ''}</span>
        <span class="lijst-sub">${(g.programma_items || []).length} ${(g.programma_items || []).length === 1 ? 'oefening' : 'oefeningen'}${g.opmerking ? ' · ' + esc(g.opmerking) : ''}</span>
      </a></li>`).join('')}</ul>` : '<div class="leeg">Nog geen programma. Maak er een aan.</div>'}
    </section>
    <section class="strook" id="strook-sessies" hidden><div id="sessies-vak"><p class="ondertitel">Oefensessies laden…</p></div></section>`;

  toonTherapeutVan(pid);
  toonGamesVan(pid);
  if (ctx.opvolgingVoor) ctx.opvolgingVoor($('#opvolging'), p, () => patientScherm(pid, thuis));
  else $('#opvolging').innerHTML = '';

  // Stroken onder de opvolging: dicht tot je op de tegel tikt. Eén tegel tegelijk open; nog eens tikken = dicht.
  // Een strook laadt pas bij het eerste openen. De open tegel blijft onthouden (bv. na een testmoment terug).
  const vullen = {
    notities: () => ctx.notitiesPaneel ? ctx.notitiesPaneel($('#notities-vak'), p) : ($('#notities-vak').innerHTML = ''),
    testen: () => ctx.testenPaneel ? ctx.testenPaneel($('#testresultaten-vak'), p) : ($('#testresultaten-vak').innerHTML = ''),
    programmas: () => {},
    sessies: () => ctx.sessiesPaneel ? ctx.sessiesPaneel($('#sessies-vak'), p) : ($('#sessies-vak').innerHTML = '')
  };
  const geladen = new Set();
  const openStrook = (id, scroll) => {
    inhoud.querySelectorAll('[data-strook]').forEach(k => {
      const open = k.dataset.strook === id;
      k.setAttribute('aria-expanded', String(open));
      document.getElementById(`strook-${k.dataset.strook}`).hidden = !open;
    });
    zetOpenStrook(pid, id);
    if (!id) return;
    if (!geladen.has(id)) { geladen.add(id); vullen[id](); }
    if (scroll) document.getElementById(`strook-${id}`).scrollIntoView({ block: 'nearest' });
  };
  inhoud.querySelectorAll('[data-strook]').forEach(k => k.addEventListener('click', () =>
    openStrook(k.getAttribute('aria-expanded') === 'true' ? null : k.dataset.strook, true)));
  const onthouden = openStrookVan(pid);
  if (STROKEN.some(x => x.id === onthouden)) openStrook(onthouden, false);

  $('#nieuw-programma').addEventListener('click', async () => {
    const r = await ctx.dialoog({
      titel: 'Nieuw programma', okTekst: 'Aanmaken',
      velden: [
        { naam: 'titel', label: 'Titel', waarde: 'Oefenprogramma', verplicht: true },
        { naam: 'opmerking', label: 'Algemene opmerking voor de patiënt (optioneel)', placeholder: 'bv. Stop als de pijn boven 3/10 gaat.' }
      ]
    });
    if (!r) return;
    try {
      const g = await bron.maakProgramma({ patient_id: pid, titel: r.titel, opmerking: r.opmerking, actief: true, aangemaakt_door: ctx.profielId() });
      location.hash = `#/patienten/${encodeURIComponent(pid)}/programma/${encodeURIComponent(g.id)}`;
    } catch (e) { ctx.melding(e.message); }
  });

  $('#bekijk-als').addEventListener('click', e => openVoorbeeld(p, `#/patienten/${encodeURIComponent(pid)}`, e.target));

  $('#wijzig-naam').addEventListener('click', async () => {
    const r = await ctx.dialoog({
      titel: 'Naam wijzigen', okTekst: 'Bewaren',
      velden: [{ naam: 'naam', label: 'Voornaam of initialen (optioneel)', waarde: p.naam, hulp: 'Geen achternaam, geboortedatum of diagnose.' }]
    });
    if (!r) return;
    try { await bron.wijzigPatient(pid, { naam: r.naam.slice(0, 60) }); ctx.toon(); } catch (e) { ctx.melding(e.message); }
  });

  $('#nieuwe-code').addEventListener('click', async () => {
    if (!await ctx.bevestig('Nieuwe toegangscode?', 'De patiënt krijgt een nieuw wachtwoord. Het oude werkt dan niet meer, ook niet op zijn gsm.', 'Nieuw wachtwoord maken')) return;
    try {
      const uit = await bron.nieuweCode(pid);
      await toonToegangskaart({ code: uit.code, wachtwoord: uit.wachtwoord, naam: p.naam });
    } catch (e) { ctx.melding(e.message); }
  });

  $('#verwijder').addEventListener('click', async () => {
    if (!await ctx.bevestig(`${naamVan(p)} verwijderen?`, "Het account en alle programma's van deze patiënt worden definitief gewist. Dit kan je niet ongedaan maken.", 'Definitief verwijderen')) return;
    try {
      await bron.verwijderPatient(pid);
      ctx.melding('Patiënt verwijderd.');
      location.hash = '#/patienten';
    } catch (e) { ctx.melding(e.message); }
  });
}

// ---------- Patiëntenmodus: de app bekijken zoals één patiënt ze ziet ----------
// De app herlaadt en tekent het patiëntscherm met de gegevens van die patiënt (startVoorbeeld, onderaan).
// Er wordt niets van de patiënt op het toestel bewaard en niets verstuurd. Geldt enkel in dit tabblad.
const VOORBEELD = 'patientenmodus';
export function voorbeeldPatient() { try { return JSON.parse(sessionStorage.getItem(VOORBEELD) || 'null'); } catch { return null; } }
const naarScherm = hash => { location.replace(location.pathname + hash); location.reload(); };

async function openVoorbeeld(p, terug, knop) {
  if (knop) knop.disabled = true;
  try {
    await bron.bekijkAlsPatient(p.id); // eerst nakijken of het lukt
    sessionStorage.setItem(VOORBEELD, JSON.stringify({ id: p.id, naam: p.naam || p.code, terug }));
  } catch (e) {
    if (knop) knop.disabled = false;
    ctx.melding(/bekijk_als_patient|schema cache|does not exist/i.test(e.message || '')
      ? 'De patiëntenmodus staat nog niet in Supabase. Voer eerst 025_bekijk_als_patient.sql uit (zie README).' : e.message || 'Er liep iets mis.');
    return;
  }
  naarScherm('#/');
}

// hash = waar je daarna uitkomt; null = enkel vergeten, zonder te herladen
export function stopVoorbeeld(hash) {
  try { sessionStorage.removeItem(VOORBEELD); } catch { /* privémodus */ }
  if (hash) naarScherm(hash);
}

async function kiesVoorbeeld(thuis) {
  const { esc, inhoud } = ctx;
  $('#kruimels').innerHTML = `${thuis} <span class="huidig">Patiëntenmodus</span>`;
  const rijen = await bron.patienten();
  inhoud.innerHTML = `
    <h1>Patiëntenmodus</h1>
    <p class="ondertitel">Kies een patiënt. Je ziet dan precies wat die patiënt in de app ziet. Je kan alles openen, maar er wordt niets bewaard.</p>
    ${rijen.length ? `<ul class="lijst">${rijen.map((p, i) => `<li><a href="#/patienten/bekijk" data-bekijk="${i}">
      <span class="lijst-titel">${esc(p.naam || p.code)}</span><span class="lijst-sub">${esc(p.code)}</span></a></li>`).join('')}</ul>` : '<div class="leeg">Nog geen patiënten.</div>'}`;
  inhoud.querySelectorAll('[data-bekijk]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    openVoorbeeld(rijen[a.dataset.bekijk], '#/');
  }));
}

// Wie volgt deze patiënt op? Die naam leest de patiënt bij een rood licht.
async function toonTherapeutVan(pid) {
  const { esc } = ctx;
  const vak = $('#therapeut-vak');
  let wie, team;
  try { [wie, team] = await Promise.all([bron.therapeutVan(pid), bron.teamNamen()]); }
  catch { vak.innerHTML = '<p class="hulp">Wie deze patiënt opvolgt, kon niet geladen worden (staat 022_signalen_en_therapeut.sql in Supabase?).</p>'; return; }
  const t = team.find(x => x.id === wie);
  const ik = !!t && t.id === ctx.profielId();
  vak.innerHTML = `<p>Volgt op: <b>${t ? esc(t.weergavenaam || t.naam) : 'nog niemand'}</b>${ik ? ' (jij)' : ''}
    ${ik ? '' : '<button type="button" class="knop knop-plat klein" id="overnemen">Ik volg deze patiënt op</button>'}</p>
    ${t && !t.weergavenaam ? `<p class="hulp">De patiënt leest bij een rood licht "je kinesitherapeut". ${ik ? 'Stel je naam in via Instellingen → Naam voor patiënten.' : ''}</p>` : ''}`;
  vak.querySelector('#overnemen')?.addEventListener('click', async () => {
    try { await bron.wijzigPatient(pid, { therapeut_id: ctx.profielId() }); if (vak.isConnected) await toonTherapeutVan(pid); }
    catch (e) { ctx.melding(e.message); }
  });
}

// Schakelaar: ziet deze patiënt de games op zijn startscherm?
async function toonGamesVan(pid) {
  const vak = $('#games-vak');
  if (!ctx.spellen().length) return;
  let aan;
  try { aan = await bron.gamesVan(pid); }
  catch { vak.innerHTML = '<p class="hulp">Of deze patiënt de games ziet, kon niet geladen worden (staat 024_games_per_patient.sql in Supabase?).</p>'; return; }
  vak.innerHTML = `<label class="schakelaar"><input type="checkbox" id="games-aan" ${aan ? 'checked' : ''}>
    <span><b>Games voor deze patiënt</b><br><span class="hulp">De patiënt ziet onderaan Vandaag: ${ctx.spellen().map(g => ctx.esc(g.titel)).join(', ')}.</span></span></label>`;
  vak.querySelector('#games-aan').addEventListener('change', async e => {
    const vink = e.target;
    vink.disabled = true;
    try { await bron.wijzigPatient(pid, { games: vink.checked }); ctx.melding(vink.checked ? 'Games staan aan voor deze patiënt.' : 'Games staan uit voor deze patiënt.'); }
    catch (fout) { vink.checked = !vink.checked; ctx.melding(fout.message); }
    vink.disabled = false;
  });
}

async function programmaScherm(pid, progId, thuis) {
  const { esc, inhoud } = ctx;
  const g = await bron.programma(progId);
  const p = (await bron.patienten()).find(x => x.id === pid);
  if (!g || !p || g.patient_id !== pid) { location.hash = `#/patienten/${encodeURIComponent(pid)}`; return; }
  const items = [...(g.programma_items || [])].sort((a, b) => a.volgorde - b.volgorde);
  const perId = new Map(ctx.alleFichesMetPlaats().map(x => [x.f.id, x]));

  $('#kruimels').innerHTML = `${thuis} <a href="#/patienten">Patiënten</a> <span class="sep">›</span>
    <a href="#/patienten/${encodeURIComponent(pid)}">${esc(p.naam || p.code)}</a> <span class="sep">›</span> <span class="huidig">${esc(g.titel)}</span>`;

  inhoud.innerHTML = `
    <h1>${esc(g.titel)} <span class="label ${g.actief ? 'label-aan' : ''}">${g.actief ? 'Actief' : 'Gestopt'}</span></h1>
    <p class="ondertitel">${esc(naamVan(p))}${g.opmerking ? ' · ' + esc(g.opmerking) : ''}</p>
    <div class="beheer-balk">
      <button class="knop knop-plat" id="wijzig-prog">Titel en opmerking</button>
      <button class="knop knop-plat" id="actief">${g.actief ? 'Stopzetten' : 'Opnieuw activeren'}</button>
      <button class="knop knop-gevaar" id="wis-prog">Programma wissen</button>
    </div>

    <div class="paneel">
      <h2>Oefeningen toevoegen</h2>
      <p>Kies fiches uit de oefen- en informatiefiches. Je komt daarna vanzelf hier terug.</p>
      <div class="knoppen">
        <button class="knop knop-hoofd" id="kies-fiches">+ Toevoegen</button>
      </div>
    </div>

    ${items.length ? `<ol class="oefeningen">${items.map((it, i) => {
      const x = perId.get(it.fiche_id);
      return `<li class="oefening" data-item="${esc(it.id)}">
        <div class="oefening-kop">
          <span class="oefening-titel">${x ? `<a href="${ctx.link([...x.ids, x.f.id])}">${esc(x.f.titel)}</a>` : it.fiche ? esc(it.fiche.titel) : '<i>Fiche niet meer gevonden</i>'}</span>
          <span class="oefening-acties">
            <button class="knop knop-plat klein" data-actie="op" ${i === 0 ? 'disabled' : ''} aria-label="Naar boven">▲</button>
            <button class="knop knop-plat klein" data-actie="neer" ${i === items.length - 1 ? 'disabled' : ''} aria-label="Naar onder">▼</button>
            <button class="knop knop-plat klein weg" data-actie="weg" aria-label="Weghalen">✕</button>
          </span>
        </div>
        <div class="dosering">
          <label>Sets<input name="sets" value="${esc(it.sets)}" inputmode="numeric" placeholder="3"></label>
          <label>Herhalingen<input name="herhalingen" value="${esc(it.herhalingen)}" placeholder="10 of 30 s"></label>
          <label>Hoe vaak<input name="frequentie" value="${esc(it.frequentie)}" placeholder="2× per dag"></label>
          <label class="breed">Notitie<input name="notitie" value="${esc(it.notitie)}" placeholder="bv. traag naar beneden"></label>
        </div>
      </li>`;
    }).join('')}</ol>` : '<div class="leeg">Nog geen oefeningen in dit programma.</div>'}`;

  const opnieuw = () => programmaScherm(pid, progId, thuis);

  $('#kies-fiches').addEventListener('click', () => startKiesModus({
    soort: 'programma', id: progId, titel: g.titel, sub: p.naam || p.code,
    terug: `#/patienten/${encodeURIComponent(pid)}/programma/${encodeURIComponent(progId)}`
  }));

  $('#wijzig-prog').addEventListener('click', async () => {
    const r = await ctx.dialoog({
      titel: 'Programma wijzigen', okTekst: 'Bewaren',
      velden: [
        { naam: 'titel', label: 'Titel', waarde: g.titel, verplicht: true },
        { naam: 'opmerking', label: 'Algemene opmerking voor de patiënt (optioneel)', waarde: g.opmerking }
      ]
    });
    if (!r) return;
    try { await bron.wijzigProgramma(progId, { titel: r.titel, opmerking: r.opmerking }); opnieuw(); } catch (e) { ctx.melding(e.message); }
  });

  $('#actief').addEventListener('click', async () => {
    try {
      await bron.wijzigProgramma(progId, { actief: !g.actief });
      ctx.melding(g.actief ? 'Programma stopgezet: de patiënt ziet het niet meer.' : 'Programma opnieuw actief.');
      opnieuw();
    } catch (e) { ctx.melding(e.message); }
  });

  $('#wis-prog').addEventListener('click', async () => {
    if (!await ctx.bevestig(`"${g.titel}" wissen?`, 'Het programma verdwijnt ook bij de patiënt. De fiches zelf blijven bestaan.')) return;
    try { await bron.wisProgramma(progId); location.hash = `#/patienten/${encodeURIComponent(pid)}`; } catch (e) { ctx.melding(e.message); }
  });

  // Dosering: bewaren zodra je een veld verlaat
  inhoud.querySelectorAll('.oefening').forEach(li => {
    const itemId = li.dataset.item;
    const it = items.find(x => x.id === itemId);
    li.querySelectorAll('.dosering input').forEach(inp => inp.addEventListener('change', async () => {
      const waarde = inp.value.trim().slice(0, 200);
      try { await bron.wijzigItem(itemId, { [inp.name]: waarde }); it[inp.name] = waarde; ctx.melding('Bewaard.'); }
      catch (e) { ctx.melding(e.message); }
    }));
    li.querySelectorAll('[data-actie]').forEach(knop => knop.addEventListener('click', async () => {
      const i = items.indexOf(it);
      try {
        if (knop.dataset.actie === 'weg') {
          await bron.wisItem(itemId);
        } else {
          const j = knop.dataset.actie === 'op' ? i - 1 : i + 1;
          const a = items[i], b = items[j];
          await bron.wijzigItem(a.id, { volgorde: j });
          await bron.wijzigItem(b.id, { volgorde: i });
          // overige volgnummers netjes houden
          for (const [k, x] of items.entries()) if (k !== i && k !== j && x.volgorde !== k) await bron.wijzigItem(x.id, { volgorde: k });
        }
        opnieuw();
      } catch (e) { ctx.melding(e.message); }
    }));
  });
}

// Kaartje met code, wachtwoord en QR-code om aan de patiënt te geven
function toonToegangskaart({ code, wachtwoord, naam, nieuw = false }) {
  const { esc } = ctx;
  const url = `${location.origin}${location.pathname}#/aanmelden/${encodeURIComponent(code)}/${encodeURIComponent(wachtwoord)}`;
  let qrSvg = '';
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    qrSvg = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true, alt: 'QR-code om aan te melden' });
  } catch { /* zonder QR: code en wachtwoord volstaan */ }

  const kaart = `
    <div class="kaart-inhoud">
      <h2>${esc(ctx.appTitel())}: je oefenprogramma</h2>
      ${naam ? `<p>Voor: <b>${esc(naam)}</b></p>` : ''}
      <div class="kaart-qr">${qrSvg}</div>
      <p>Scan de QR-code met de camera van je gsm, of ga naar<br><b>${esc(location.origin + location.pathname)}</b></p>
      <dl class="kaart-gegevens">
        <dt>Patiëntcode</dt><dd>${esc(code)}</dd>
        <dt>Wachtwoord</dt><dd>${esc(wachtwoord)}</dd>
      </dl>
      <p class="hulp">Tip: zet de app op het beginscherm van je gsm (Deel → Zet op beginscherm).</p>
    </div>`;

  let dlg = $('#kaart-dialoog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'kaart-dialoog';
    dlg.className = 'kaart-dialoog';
    document.body.appendChild(dlg);
  }
  dlg.innerHTML = `
    ${kaart}
    <p class="hulp kaart-let-op">${nieuw ? 'Patiënt aangemaakt. ' : ''}Noteer of druk dit nu af: het wachtwoord wordt nergens bewaard en is later niet meer te zien.</p>
    <div class="dialoog-knoppen">
      <button type="button" class="knop knop-plat" id="kaart-print">Afdrukken</button>
      <button type="button" class="knop knop-hoofd" id="kaart-sluit">Klaar</button>
    </div>`;
  return new Promise(resolve => {
    dlg.onclose = () => { dlg.innerHTML = ''; resolve(); }; // wachtwoord niet laten rondslingeren
    $('#kaart-sluit').addEventListener('click', () => dlg.close());
    $('#kaart-print').addEventListener('click', () => {
      const vak = $('#printvak');
      vak.innerHTML = kaart;
      document.body.classList.add('print-kaart');
      const klaar = () => { document.body.classList.remove('print-kaart'); vak.innerHTML = ''; window.removeEventListener('afterprint', klaar); };
      window.addEventListener('afterprint', klaar);
      window.print();
      setTimeout(klaar, 60000); // vangnet als 'afterprint' niet komt
    });
    dlg.showModal();
  });
}

// ===================================================================================
// Patiënt: Mijn programma
// ===================================================================================

let programmas = [];
let opvolging = [];  // per actief traject: fase, titel, doel, criteria, zichtbaar (enkel patiëntteksten)
let resultaten = []; // testresultaten (enkel als zichtbaar), uit mijn_testresultaten()
let sessies = [];    // eigen oefenkalender (een ingave per dag)
let therapeut = '';  // naam van de eigen therapeut ('' = niet ingesteld)
let games = false;    // mag deze patiënt de spellen zien (per patiënt aan te zetten door het team)
let reeksen = null;   // genoteerde reeksen bij het oefenschema (null = nog niet in de databank, dan niets tonen)
let schemas = [];    // oefenschema's (data/schema-*.json) die met de weken na de operatie meegaan
const kalOpties = { verschuiving: 0, klikbaar: true };

let voorbeeld = null; // patiëntenmodus: { id, naam, terug }

function beginPatientScherm() {
  const knop = id => { const k = $(id); if (k) k.hidden = true; };
  knop('#beheer'); knop('#instellingen');
  document.body.classList.add('patient-modus');
  window.addEventListener('hashchange', () => { toonPatient(); window.scrollTo(0, 0); });
  $('#terug').addEventListener('click', () => { const [deel, id] = ctx.pad(); location.hash = ['oefening', 'schema'].includes(deel) ? vanaf : deel === 'games' && id ? '#/games' : '#/'; });
}

// Patiëntenmodus voor het team: hetzelfde scherm, met gegevens die enkel in het geheugen staan
export async function startVoorbeeld() {
  voorbeeld = voorbeeldPatient();
  const balk = document.createElement('div');
  balk.id = 'voorbeeld-balk';
  balk.className = 'kiesbalk';
  balk.setAttribute('role', 'region');
  balk.setAttribute('aria-label', 'Patiëntenmodus');
  balk.innerHTML = `<div class="kiesbalk-tekst"><span>Patiëntenmodus: <b>${ctx.esc(voorbeeld.naam)}</b></span>
      <span class="hulp">Je ziet wat de patiënt ziet. Er wordt niets bewaard.</span></div>
    <button type="button" class="knop knop-hoofd" id="voorbeeld-stop">Stoppen</button>`;
  document.body.appendChild(balk);
  document.body.classList.add('voorbeeld-modus');
  $('#voorbeeld-stop').addEventListener('click', () => stopVoorbeeld(voorbeeld.terug || '#/'));
  $('#terug').hidden = true;
  ctx.inhoud.innerHTML = '<p class="ondertitel">Even geduld…</p>';
  if (!await werkVoorbeeldBij()) {
    ctx.inhoud.innerHTML = '<div class="leeg">De gegevens van deze patiënt konden niet geladen worden. Kijk je internet na, of tik op Stoppen.</div>';
    return;
  }
  beginPatientScherm();
  toonPatient();
  document.addEventListener('visibilitychange', async () => {
    if (!document.hidden && await werkVoorbeeldBij() && !$('#dialoog').open && ctx.pad()[0] !== 'games' && !videoSpeelt() && !reeksenBezig()) toonPatient();
  });
}

async function werkVoorbeeldBij() {
  try {
    const [g, s] = await Promise.all([bron.bekijkAlsPatient(voorbeeld.id), laadSchemas({ vers: true })]);
    await haalFicheBestanden(g.programmas); // dezelfde lokale kopie als die van de therapeut: enkel aanvullen, niets wissen
    ({ programmas, opvolging, resultaten, sessies, therapeut, games, reeksen } = g);
    schemas = s;
    return true;
  } catch { return false; }
}

export async function startPatient() {
  // De kopie op het toestel hoort bij één patiënt. Meldt een andere patiënt zich aan (bv. op de iPad van de praktijk),
  // dan eerst de gegevens van de vorige wissen, zodat die nooit even zichtbaar zijn.
  if ((await db.get('mijnEigenaar')) !== ctx.profielId()) {
    await wisPatientKopie();
    await db.put('mijnEigenaar', ctx.profielId());
  }
  programmas = (await db.get('mijnProgrammas')) || [];
  opvolging = (await db.get('mijnOpvolging')) || [];
  resultaten = (await db.get('mijnTestresultaten')) || [];
  sessies = (await db.get('mijnSessies')) || [];
  therapeut = (await db.get('mijnTherapeut')) || '';
  games = !!(await db.get('mijnGames'));
  reeksen = (await db.get('mijnReeksen')) || null;
  await laadWachtrij();
  schemas = await laadSchemas();
  beginPatientScherm();
  toonPatient();
  const bijwerken = async () => { await verstuurFeedback(); await werkPatientBij(); };
  window.addEventListener('online', bijwerken);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) bijwerken(); });
  // Bij een wisselvallige verbinding komt er geen 'online'-signaal: zolang er iets wacht, elke minuut opnieuw proberen
  setInterval(() => { if (nietVerstuurd().length && !document.hidden) verstuurFeedback(); }, 60 * 1000);
  await bijwerken();
}

// Verstuurt wat nog wacht en tekent het scherm opnieuw als er iets weg is. Geeft de verstuurde ingaven terug.
let verzendTeller = 0;
async function verstuurFeedback() {
  if (!navigator.onLine || !nietVerstuurd().length) return [];
  const verstuurd = await verstuurWachtrij();
  if (verstuurd.length) {
    verzendTeller++;
    const van = soort => verstuurd.filter(x => x.soort === soort).map(x => x.velden);
    sessies = samenvoegen(sessies, van('sessie'));
    await db.put('mijnSessies', sessies);
    if (van('reeksen').length) { reeksen = reeksenSamen(reeksen || [], van('reeksen')); await db.put('mijnReeksen', reeksen); }
    if (!$('#dialoog').open && isDagScherm()) toonPatient();
  }
  return verstuurd;
}
const isDagScherm = () => ['', 'kalender'].includes(ctx.pad()[0] || ''); // enkel daar is de feedback te zien

const datumLijst = dagen => dagen.map(datumKort).join(', ');
const wachtNaam = () => nietVerstuurd('sessie').length ? 'je feedback' : 'je genoteerde reeksen';
const wachtMelding = () => {
  const dagen = nietVerstuurd();
  return dagen.length ? `<p class="signaal" id="niet-verstuurd" role="status"><b>Nog niet verstuurd:</b> ${wachtNaam()} van ${datumLijst(dagen)}.
    Je kinesitherapeut ziet die nog niet. Versturen gebeurt vanzelf als je internet hebt en de app open staat.</p>` : '';
};

// Alle persoonlijke gegevens van de patiënt op dit toestel (de fiches zelf zijn niet persoonlijk)
const PATIENT_SLEUTELS = ['mijnProgrammas', 'mijnOpvolging', 'mijnTestresultaten', 'mijnSessies', 'mijnTherapeut', 'mijnGames', 'mijnReeksen', 'mijnEigenaar', WACHTRIJ_SLEUTEL];
async function wisPatientKopie() {
  for (const s of PATIENT_SLEUTELS) await db.del(s);
  await laadWachtrij();
}

// Bestanden van de fiches in de programma's lokaal bewaren. Geeft de id's van alle nodige fiches terug.
async function haalFicheBestanden(progs) {
  const nodig = new Set();
  for (const g of progs) for (const it of g.programma_items || []) {
    const f = it.fiche;
    if (!f || nodig.has(f.id)) continue;
    nodig.add(f.id);
    const lokaal = await db.getFiche(f.id);
    if (lokaal && lokaal.versie === f.bijgewerkt) continue;
    try {
      if (f.soort === 'tekst') await db.putFiche({ id: f.id, tekst: f.tekst || '', versie: f.bijgewerkt });
      else await db.putFiche({ id: f.id, mime: f.mime, bestandsnaam: f.bestandsnaam, data: await bron.download(f.bestand_pad), versie: f.bijgewerkt });
    } catch { /* later opnieuw */ }
  }
  return nodig;
}

let bezig = false;
async function werkPatientBij() {
  if (bezig || !navigator.onLine) return;
  bezig = true;
  try {
    const nieuw = await bron.mijnProgrammas();
    schemas = await laadSchemas({ vers: true });
    try { opvolging = await bron.mijnOpvolging(); await db.put('mijnOpvolging', opvolging); } catch { /* nog geen opvolging in de databank */ }
    try { resultaten = await bron.mijnTestresultaten(); await db.put('mijnTestresultaten', resultaten); } catch { /* nog geen testresultaten in de databank */ }
    try {
      let teller, vers;
      do { teller = verzendTeller; vers = await bron.mijnSessies(); } while (teller !== verzendTeller); // intussen iets verstuurd: opnieuw ophalen
      sessies = vers;
      await db.put('mijnSessies', sessies);
    } catch { /* nog geen oefensessies in de databank */ }
    try {
      let teller, vers;
      do { teller = verzendTeller; vers = await bron.mijnReeksen(); } while (teller !== verzendTeller);
      reeksen = vers; await db.put('mijnReeksen', reeksen);
    } catch { /* nog niet in de databank (026) */ }
    try { therapeut = await bron.mijnTherapeut(); await db.put('mijnTherapeut', therapeut); } catch { /* nog niet in de databank (022) */ }
    try { games = await bron.mijnGames(); await db.put('mijnGames', games); } catch { /* nog niet in de databank (024) */ }
    // Bestanden van de fiches lokaal bewaren, zodat het programma ook zonder internet werkt
    const nodig = await haalFicheBestanden(nieuw);
    const weg = (await db.ficheIds()).filter(id => !nodig.has(id));
    if (weg.length) await db.deleteFiches(weg);
    programmas = nieuw;
    await db.put('mijnProgrammas', nieuw);
    if (!$('#dialoog').open && ctx.pad()[0] !== 'games' && !videoSpeelt() && !reeksenBezig()) toonPatient(); // een spel of video niet onderbreken
  } catch { /* offline of server onbereikbaar: laatst gekende programma tonen */ }
  bezig = false;
}

function toonPatient() {
  if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
  const delen = ctx.pad();
  document.body.classList.remove('spel-modus', 'spel-bezig');
  if (!(delen[0] === 'games' && delen[1])) ctx.volScherm(false);
  if (delen[0] === 'games' && games && ctx.spellen().length) {
    document.title = 'Games';
    return ctx.toonGames(delen[1]);
  }
  if (delen[0] === 'oefening' && delen[1]) return toonOefening(delen[1]);
  if (delen[0] === 'schema' && delen[1]) return toonSchemaOefening(delen[1], Number(delen[2]));
  if (PAGINAS[delen[0]]) return toonMijnProgramma(delen[0]);
  if (delen.length) { history.replaceState(null, '', '#/'); }
  toonMijnProgramma(null);
}

// Donkere band bovenaan het patiëntscherm: groot fasenummer, titel en doel in patiënttaal, en de fasestrook.
// Het huidige segment loopt vol volgens het aantal behaalde criteria (als die zichtbaar zijn), anders helemaal.
// Onder de segmenten staat enkel het nummer; de titels van alle stappen staan in "Mijn vooruitgang".
const tweeCijfers = n => String(n).padStart(2, '0');
function faseBand(o, esc, kop = 'h2', sloten = false) {
  const vol = o.totaal ? Math.round((o.voldaan || 0) / o.totaal * 100) : 100;
  const segmenten = Array.from({ length: o.aantal_fasen }, (_, i) => {
    const nr = i + 1;
    const soort = nr < o.fase ? 'klaar' : nr === o.fase ? 'huidig' : '';
    return `<li class="${soort}"><span class="seg">${soort === 'huidig' ? `<i style="width:${vol}%"></i>` : ''}</span><span class="lbl">${tweeCijfers(nr)}</span></li>`;
  }).join('');
  return `<section class="faseband">
    <p class="faseband-nr" aria-hidden="true">${tweeCijfers(o.fase)}<small>/${tweeCijfers(o.aantal_fasen)}</small></p>
    <div class="faseband-tekst">
      <p class="faseband-boven">Fase ${o.fase} van ${o.aantal_fasen}</p>
      <${kop}>${esc(faseTitel(o))}</${kop}>
      ${o.doel ? `<p class="faseband-doel">${esc(o.doel)}</p>` : ''}
    </div>
    ${sloten ? slotenHtml(o, esc) : ''}
    <ol class="fasestrook" aria-hidden="true">${segmenten}</ol>
  </section>`;
}

// Patiënt: startscherm "Vandaag"; de andere onderdelen hebben elk een eigen pagina.
const PAGINAS = { oefenen: 'Mijn oefeningen', kalender: 'Mijn oefenkalender', vooruitgang: 'Mijn vooruitgang', resultaten: 'Mijn testresultaten' };
let vanaf = '#/'; // de lijst van waaruit een oefening geopend werd ("Terug" gaat daar opnieuw naartoe)

const oefenKaart = (it, esc) => `
  <li><a class="kaart" href="#/oefening/${encodeURIComponent(it.id)}">
    <span class="kaart-titel">${esc(it.fiche.titel)}</span>
    ${doseringTekst(it) ? `<span class="kaart-dosering">${esc(doseringTekst(it))}</span>` : ''}
    ${it.notitie ? `<span class="kaart-notitie">${esc(it.notitie)}</span>` : ''}
  </a></li>`;
const programmaKaarten = (g, esc) => [...(g.programma_items || [])].filter(it => it.fiche)
  .sort((a, b) => a.volgorde - b.volgorde).map(it => oefenKaart(it, esc)).join('');

function lichtBlok(licht, tekst, esc) {
  // Geen klachten in de mail voorinvullen: gezondheidsgegevens horen niet vanzelf in een mailbox
  const { email } = bron.contact();
  return `<div class="verkeerslicht vl-${licht.kleur}" role="status">
    <div class="vl-paal" aria-hidden="true">${['rood', 'oranje', 'groen'].map(k => `<span class="vl-lamp vl-lamp-${k} ${k === licht.kleur ? 'aan' : ''}"></span>`).join('')}</div>
    <div class="vl-tekst">
      <p class="vl-kleur">${LICHT[licht.kleur].naam}<span class="hulp"> · ${licht.datum === vandaagLokaal() ? 'vandaag' : new Date(licht.datum + 'T00:00:00').toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long' })}</span></p>
      <h3>${esc(tekst.titel)}</h3>
      <p>${esc(tekst.uitleg)}</p>
      ${licht.redenen.length ? `<p class="vl-reden">Jouw feedback: <b>${esc(redenenPatient(licht.redenen))}</b></p>` : ''}
      ${licht.kleur === 'rood' && email ? `<a class="knop knop-hoofd vl-mail" href="mailto:${esc(email)}?subject=${encodeURIComponent('Vraag over mijn oefeningen (Rehab-app)')}">Contact opnemen via mail</a>` : ''}
    </div>
  </div>`;
}

function toonMijnProgramma(pagina = null) {
  const { esc, inhoud } = ctx;
  $('#terug').hidden = !pagina;
  $('#kruimels').innerHTML = pagina
    ? `<a href="#/">Vandaag</a> <span class="sep">›</span> <span class="huidig">${PAGINAS[pagina]}</span>`
    : `<span class="huidig">Rehab</span>`;
  document.title = pagina ? PAGINAS[pagina] : 'Vandaag';
  vanaf = pagina === 'oefenen' ? '#/oefenen' : '#/';
  // Programma's van een fase waarvan de therapeut de oefeningen verborg, niet tonen
  const verborgen = new Set(opvolging.filter(o => o.zichtbaar && !o.zichtbaar.oefeningen).map(o => o.traject_id));
  const zichtbaar = programmas.filter(g => !(g.traject_id && verborgen.has(g.traject_id)));
  // Verkeerslicht: hoe reageert de knie (of enkel) op de oefeningen, volgens de eigen feedback
  const deel = opvolging.some(o => /enkel/i.test(o.protocol || '')) && !opvolging.some(o => /vkb|knie|kruisband|menisc/i.test(o.protocol || '')) ? 'enkel' : 'knie';
  const dagen = metWachtrij(sessies); // ook wat nog niet verstuurd is
  const licht = huidigLicht(dagen, vandaagLokaal());
  const lichtTekst = licht && patientTekst(licht.kleur, deel, therapeut || 'je kinesitherapeut');
  const heeftResultaten = resultaten.some(r => (r.tests || []).length);
  const blokken = mijnSchemaBlokken();
  const beschikbaar = { vooruitgang: opvolging.length > 0, resultaten: heeftResultaten, oefenen: zichtbaar.length > 0 || blokken.length > 0, kalender: zichtbaar.length > 0 || blokken.length > 0 };
  const vandaagIngevuld = dagen.some(s => s.datum === vandaagLokaal());
  // Een dag aanduiden en feedback geven (vanop het startscherm of in de kalender)
  const aanduiden = async datum => {
    const velden = await dagAanduiden(ctx.profielId(), datum, dagen.find(s => s.datum === datum), zichtbaar, deel, blokken.length > 0);
    if (!velden) return;
    if (voorbeeld) { ctx.melding('Patiëntenmodus: deze feedback is niet bewaard.'); return; }
    try { await zetInWachtrij(velden); } catch { ctx.melding('Bewaren op dit toestel lukte niet. Probeer het opnieuw.'); return; }
    // Bij een trage verbinding niet blijven wachten: het versturen loopt verder op de achtergrond
    await Promise.race([verstuurFeedback().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
    ctx.melding(bedankTekst(velden, deel, !nietVerstuurd('sessie').includes(datum)));
    if (!$('#dialoog').open) toonPatient();
  };
  if (pagina && !beschikbaar[pagina]) { location.replace('#/'); return; }
  if (!pagina) {
    const o = opvolging[0];
    const aantalTesten = resultaten.reduce((t, r) => t + (r.tests || []).length, 0);
    const rij = (sleutel, sub) => beschikbaar[sleutel] ? `<li><a class="snelrij" href="#/${sleutel}">
      <span><b>${PAGINAS[sleutel]}</b><span class="hulp">${sub}</span></span><span class="snelrij-pijl" aria-hidden="true">›</span></a></li>` : '';
    const gamesRij = games && ctx.spellen().length ? `<li><a class="snelrij" href="#/games">
      <span><b>Games</b><span class="hulp">Train je concentratie, reactie en geheugen</span></span><span class="snelrij-pijl" aria-hidden="true">›</span></a></li>` : '';
    const thuis = zichtbaar.map(g => ({ titel: g.titel, kaarten: programmaKaarten(g, esc) })).filter(x => x.kaarten);
    const balken = blokken.map(x => vandaagBalk(x.schema, x.blok, esc)).join('');
    const datum = new Date().toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long' });
    inhoud.innerHTML = `
      ${o ? faseBand(o, esc) : ''}
      <h1>Vandaag</h1>
      <p class="ondertitel vandaag-datum">${datum}</p>
      ${Object.values(beschikbaar).some(Boolean) ? `
        ${wachtMelding()}
        ${licht ? lichtBlok(licht, lichtTekst, esc) : ''}
        ${balken ? `<section class="vandaag-oefeningen">
          <h2>Je oefenschema</h2>
          ${balken}
        </section>` : ''}
        ${thuis.length ? `<section class="vandaag-oefeningen">
          <h2>Je oefeningen voor thuis</h2>
          ${thuis.map(x => `${thuis.length > 1 ? `<h3>${esc(x.titel)}</h3>` : ''}<ol class="kaarten">${x.kaarten}</ol>`).join('')}
        </section>` : ''}
        ${beschikbaar.kalender ? `<section class="vandaag-actie">
          <h2>${vandaagIngevuld ? 'Vandaag is ingevuld' : 'Hoe ging het vandaag?'}</h2>
          <p>${vandaagIngevuld ? 'Bedankt. Je kan je antwoord nog aanpassen.' : 'Duid aan of je geoefend hebt en hoe je lichaam reageert.'}</p>
          <button class="knop ${vandaagIngevuld ? 'knop-plat' : 'knop-hoofd'}" id="vandaag-aanduiden">${vandaagIngevuld ? 'Vandaag aanpassen' : 'Vandaag aanduiden'}</button>
        </section>` : ''}
        <ul class="snelrijen">
          ${rij('oefenen', 'Alle oefeningen, ook die in de praktijk')}
          ${rij('kalender', 'Bekijk of vul een vorige dag in')}
          ${rij('vooruitgang', o ? `Fase ${o.fase} van ${o.aantal_fasen}${o.totaal ? ` · ${o.voldaan || 0} van ${o.totaal} behaald` : ''}` : '')}
          ${rij('resultaten', `${aantalTesten} ${aantalTesten === 1 ? 'test' : 'testen'}`)}
          ${gamesRij}
        </ul>` : `<div class="leeg">Je kinesitherapeut heeft nog geen programma voor je klaargezet.</div>
        ${gamesRij ? `<ul class="snelrijen">${gamesRij}</ul>` : ''}`}
      ${voorbeeld ? '' : `<div class="patient-voet">
        <button class="knop knop-plat" id="afmelden">Afmelden</button>
      </div>`}`;
    $('#vandaag-aanduiden')?.addEventListener('click', () => aanduiden(vandaagLokaal()));
    $('#afmelden')?.addEventListener('click', async () => {
      const nodig = 'Je hebt daarna je code en wachtwoord nodig om opnieuw aan te melden.';
      if (!await ctx.bevestig('Afmelden?', nodig, 'Afmelden')) return;
      // Eerst nog proberen te versturen; lukt dat niet, dan zeggen dat die feedback verloren gaat
      await Promise.race([verstuurFeedback().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
      const wacht = nietVerstuurd();
      if (wacht.length && !await ctx.bevestig('Feedback nog niet verstuurd', `Wat je invulde op ${datumLijst(wacht)} is nog niet verstuurd en gaat verloren als je nu afmeldt.`, 'Toch afmelden')) return;
      try { await bron.afmelden(); } catch { /* offline */ }
      await db.del('profiel');
      await wisPatientKopie();
      location.replace(location.pathname + '#/');
      location.reload();
    });
    return;
  }
  if (pagina === 'vooruitgang') {
    inhoud.innerHTML = `
      <h1 class="sr-only">${PAGINAS.vooruitgang}</h1>
      ${opvolging.map(o => faseBand(o, esc, 'h2', true) + vooruitgangHtml(o, esc)).join('')}
      <div class="patient-voet"><a class="knop knop-plat" href="#/">‹ Terug naar Vandaag</a></div>`;
    return;
  }
  if (pagina === 'resultaten') {
    inhoud.innerHTML = `<div id="mijn-resultaten"></div>
      <div class="patient-voet"><a class="knop knop-plat" href="#/">‹ Terug naar Vandaag</a></div>`;
    toonPatientResultaten($('#mijn-resultaten'), resultaten);
    return;
  }
  if (pagina === 'kalender') {
    inhoud.innerHTML = `
      <h1>${PAGINAS.kalender}</h1>
      <p class="ondertitel">Tik op een dag om aan te duiden of je geoefend hebt, en vertel kort hoe het ging. Je kinesitherapeut leest mee, maar niet meteen. ${DRINGEND}</p>
      ${wachtMelding()}
      ${licht ? lichtBlok(licht, lichtTekst, esc) : `<p class="hulp vl-leeg">Vul na het oefenen je pijn, zwelling en stijfheid in. Dan zie je hier met een kleur hoe je ${deel} reageert: groen, oranje of rood.</p>`}
      <section class="revalidatie oefenkalender">
        <button class="knop knop-hoofd" id="vandaag-aanduiden">${vandaagIngevuld ? 'Vandaag aanpassen' : 'Vandaag aanduiden'}</button>
        <div id="kal-vak"></div>
      </section>
      <div class="patient-voet"><a class="knop knop-plat" href="#/">‹ Terug naar Vandaag</a></div>`;
    koppelKalender($('#kal-vak'), () => dagen, kalOpties, aanduiden);
    $('#vandaag-aanduiden').addEventListener('click', () => aanduiden(vandaagLokaal()));
    return;
  }
  // pagina === 'oefenen'
  inhoud.innerHTML = `
    <h1>${PAGINAS.oefenen}</h1>
    ${blokken.map(x => patientSectie(x.schema, x.blok, esc)).join('')}
    ${zichtbaar.map(g => `<section class="programma">
      <h2>${esc(g.titel)}</h2>
      ${g.opmerking ? `<p class="programma-opmerking">${esc(g.opmerking)}</p>` : ''}
      <ol class="kaarten">${programmaKaarten(g, esc)}</ol>
    </section>`).join('')}
    <div class="patient-voet"><a class="knop knop-plat" href="#/">‹ Terug naar Vandaag</a></div>`;
}

// De blokken die deze patiënt nu ziet: per actief traject en per schema dat bij het protocol hoort.
// Verbergt de therapeut de oefeningen van de fase, dan ook het schema niet tonen.
function mijnSchemaBlokken() {
  const uit = [];
  for (const o of opvolging) {
    if (o.zichtbaar && o.zichtbaar.oefeningen === false) continue;
    for (const s of schemas) {
      if (!hoortBij(s, o.protocol_id)) continue;
      const { blok } = huidigBlok(s, o.week, (o.schemas || {})[s.id]);
      if (blok && !uit.some(x => x.schema.id === s.id)) uit.push({ schema: s, blok });
    }
  }
  return uit;
}

function toonSchemaOefening(schemaId, nr) {
  const { esc, inhoud } = ctx;
  const x = mijnSchemaBlokken().find(b => b.schema.id === schemaId);
  const html = x && Number.isInteger(nr) ? patientOefening(x.schema, x.blok, nr, esc) : null;
  if (!html) { location.replace('#/oefenen'); return; }
  const def = x.schema.oefeningen[x.blok.oefeningen[nr].oefening] || {};
  $('#terug').hidden = false;
  $('#kruimels').innerHTML = `<a href="#/">Vandaag</a> <span class="sep">›</span> <a href="#/oefenen">Mijn oefeningen</a> <span class="sep">›</span> <span class="huidig">${esc(def.naam || '')}</span>`;
  document.title = def.naam || x.schema.titel;
  inhoud.innerHTML = html;
  window.scrollTo(0, 0);
  const vak = $('#mijn-reeksen');
  if (!reeksen) { vak.remove(); return; }
  const o = x.blok.oefeningen[nr];
  reeksenVak(vak.querySelector('.reeks-vak'), {
    ctx, o, rijen: reeksenSamen(reeksen, voorbeeld ? [] : wachtendeReeksen()),
    basis: { patient_id: voorbeeld ? voorbeeld.id : ctx.profielId(), schema_id: schemaId, blok: x.blok.id, oefening: o.oefening, plaats: plaatsVan(x.schema, o) },
    bewaar: async rij => {
      if (voorbeeld) { ctx.melding('Patiëntenmodus: dit is niet bewaard.'); return false; }
      try { await zetInWachtrij(rij, 'reeksen'); } catch { ctx.melding('Bewaren op dit toestel lukte niet. Probeer het opnieuw.'); return false; }
      await Promise.race([verstuurFeedback().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
      ctx.melding(nietVerstuurd('reeksen').length ? 'Bewaard op dit toestel. Nog niet verstuurd.' : 'Bewaard.');
      return true;
    }
  });
}

async function toonOefening(itemId) {
  const { esc, inhoud } = ctx;
  let it = null, g = null;
  for (const p of programmas) for (const x of p.programma_items || []) if (x.id === itemId) { it = x; g = p; }
  if (!it || !it.fiche) { location.hash = '#/oefenen'; return; }
  $('#terug').hidden = false;
  $('#kruimels').innerHTML = `<a href="#/">Vandaag</a> <span class="sep">›</span> <a href="#/oefenen">Mijn oefeningen</a> <span class="sep">›</span> <span class="huidig">${esc(it.fiche.titel)}</span>`;
  const pagina = location.hash;
  const inh = await db.getFiche(it.fiche.id);
  if (location.hash !== pagina) return;
  const { html, url } = ctx.ficheVlak(it.fiche, inh);
  blobUrl = url;
  inhoud.innerHTML = `
    <div class="viewer">
      <div class="viewer-kop"><h1>${esc(it.fiche.titel)}</h1></div>
      ${doseringTekst(it) || it.notitie ? `<div class="dosering-groot">
        ${doseringTekst(it) ? `<b>${esc(doseringTekst(it))}</b>` : ''}
        ${it.notitie ? `<span>${esc(it.notitie)}</span>` : ''}
      </div>` : ''}
      ${it.fiche.omschrijving ? `<p class="viewer-omschrijving">${esc(it.fiche.omschrijving)}</p>` : ''}
      ${inh ? html : '<div class="leeg">Deze fiche is nog niet binnengehaald. Open de app eens met internet.</div>'}
      <div class="viewer-nav"><a class="knop knop-plat" href="${vanaf}">‹ Terug naar ${vanaf === '#/' ? 'Vandaag' : esc(g.titel)}</a><span></span></div>
    </div>`;
}
