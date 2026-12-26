// Patiënt: "Mijn vooruitgang". De doelen van de huidige fase per thema (met cijfer en doel) en het hele traject.
// Tekent enkel wat mijn_opvolging() doorgeeft (SQL 023). Een oudere kopie op het toestel zonder die velden blijft werken.

// Thema's in deze volgorde. Een ander thema in de databank komt erachter.
export const THEMAS = ['Rustige knie', 'Rustige enkel', 'Beweeglijkheid', 'Kracht', 'Controle en evenwicht', 'Controle en springen',
  'Stappen en conditie', 'Lopen en conditie', 'Op het veld', 'Samen beslissen'];

export const opWegTitel = titel => `Op weg naar: ${titel.charAt(0).toLowerCase()}${titel.slice(1)}`;
export const faseTitel = o => !o.titel ? `Fase ${o.fase}` : o.op_weg_naar ? opWegTitel(o.titel) : o.titel;

const datumLang = d => new Date(d + 'T00:00:00').toLocaleDateString('nl-BE', { day: 'numeric', month: 'long', year: 'numeric' });
const getal = v => Number(v).toLocaleString('nl-BE', { maximumFractionDigits: 1 });

// Dagen vanaf vandaag tot een datum, los van zomer- en winteruur
function dagenTot(datum) {
  const nu = new Date();
  const [j, m, d] = datum.split('-').map(Number);
  return Math.round((Date.UTC(j, m - 1, d) - Date.UTC(nu.getFullYear(), nu.getMonth(), nu.getDate())) / 864e5);
}

// Hoe een cijfer en zijn doel er in patiënttaal uitzien
function cijferTekst(c, v) {
  if (['lsi', 'lsi_sport', 'symmetrie'].includes(c.doel_soort)) return `${getal(v)} %`;
  if (c.doel_soort === 'verschil') return `${getal(v)} ${c.eenheid} verschil`;
  if (c.doel_soort === 'gewicht') return `${getal(v)} × je gewicht`;
  if (c.doel_soort === 'per_kg') return `${getal(v)} ${c.eenheid} per kg`;
  if (c.eenheid === 'herh.') return `${getal(v)} keer`;
  if (c.eenheid === '/10') return `${getal(v)} op 10`;
  if (c.eenheid === '°') return `${getal(v)}°`;
  return `${getal(v)} ${c.eenheid}`.trim();
}

function cijferBlok(c, esc) {
  if (c.doel == null) return '';
  const gemeten = c.waarde != null;
  const verschil = c.doel_soort === 'verschil';
  const lager = c.lager_beter || verschil;
  const doel = verschil ? `doel: minder dan ${getal(c.doel)} ${esc(c.eenheid)}` : lager ? `doel: lager dan ${getal(c.doel)}` : `doel ${esc(cijferTekst(c, c.doel))}`;
  const procent = ['lsi', 'lsi_sport', 'symmetrie'].includes(c.doel_soort);
  const top = procent ? 100 : Number(c.doel) * (c.doel_soort === 'waarde' ? 1 : 1.15);
  const deel = v => Math.max(0, Math.min(100, Number(v) / top * 100));
  return `<div class="doel-cijfer">
    <div class="doel-cijfer-kop">${gemeten ? `<b>${esc(cijferTekst(c, c.waarde))}</b>` : '<span>nog geen meting</span>'}<span>${doel}</span></div>
    ${gemeten && !lager ? `<div class="doel-balk" aria-hidden="true"><span style="width:${deel(c.waarde)}%"></span><i style="left:${deel(c.doel)}%"></i></div>` : ''}
  </div>`;
}

const doelRij = (c, esc) => `<li class="${c.voldaan ? 'behaald' : ''}">
  <span class="doel-vink" aria-hidden="true">${c.voldaan ? '✓' : ''}</span>
  <div class="doel-zin">${esc(c.tekst)}${c.voldaan ? '<span class="sr-only"> (behaald)</span>' : ''}</div>${cijferBlok(c, esc)}</li>`;

function themaBlokken(doelen, esc) {
  const groepen = new Map();
  doelen.forEach(c => { const k = c.thema || ''; groepen.set(k, [...(groepen.get(k) || []), c]); });
  const plaats = k => !k ? 1000 : THEMAS.includes(k) ? THEMAS.indexOf(k) : 500;
  const enkelZonder = groepen.size === 1 && groepen.has('');
  return [...groepen].sort(([a], [b]) => plaats(a) - plaats(b)).map(([thema, lijst]) => `
    <section class="doel-thema">
      ${enkelZonder ? '' : `<header><h3>${esc(thema || 'Andere doelen')}</h3><span>${lijst.filter(c => c.voldaan).length} van ${lijst.length} behaald</span></header>`}
      <ul class="doelen">${lijst.map(c => doelRij(c, esc)).join('')}</ul>
    </section>`).join('');
}

// Bovenaan in de donkere band: hoeveel doelen behaald zijn, en hoe lang het nog minstens duurt
export function slotenHtml(o, esc) {
  const stap = o.op_weg_naar && (o.stappen || []).find(x => x.nummer === o.fase);
  const tijd = stap && !stap.vanaf ? (o.criteria || []).find(c => c.soort === 'tijd') : null;
  const blokken = [];
  if (o.totaal) blokken.push(`<div><b>${o.voldaan || 0} van ${o.totaal}</b><span>doelen behaald</span></div>`);
  if (stap?.vanaf) {
    const dagen = dagenTot(stap.vanaf);
    blokken.push(dagen > 0
      ? `<div><b>Nog ${dagen} ${dagen === 1 ? 'dag' : 'dagen'}</b><span>ten vroegste vanaf ${datumLang(stap.vanaf)}${stap.wacht ? `, ${esc(stap.wacht)}` : ''}</span></div>`
      : `<div><b>Tijd bereikt</b><span>ten vroegste vanaf ${datumLang(stap.vanaf)}${stap.wacht ? `, ${esc(stap.wacht)}` : ''}</span></div>`);
  } else if (tijd) blokken.push(`<div><b>Tijd</b><span>${esc(tijd.tekst)}</span></div>`);
  return blokken.length ? `<div class="sloten">${blokken.join('')}</div>` : '';
}

function uitlegTekst(o) {
  const klaar = o.totaal && o.voldaan === o.totaal;
  if (!o.op_weg_naar) return klaar ? 'Alles behaald voor deze fase. Je kinesitherapeut bekijkt samen met jou de volgende stap.'
    : 'Je kinesitherapeut beslist samen met jou wanneer je naar de volgende fase gaat.';
  const stap = (o.stappen || []).find(x => x.nummer === o.fase);
  if (klaar) return stap?.vanaf && dagenTot(stap.vanaf) > 0
    ? 'Alle doelen zijn behaald, knap werk! Je lichaam heeft nog wat tijd nodig. Wacht op het teken van je kinesitherapeut.'
    : 'Alle doelen zijn behaald, knap werk! Je kinesitherapeut bekijkt samen met jou de volgende stap.';
  return 'Zijn alle doelen behaald en is het de juiste tijd? Dan beslis je samen met je kinesitherapeut over de volgende stap.';
}

export function vooruitgangHtml(o, esc) {
  const doelen = (o.criteria || []).map(c => typeof c === 'string' ? { tekst: c } : c);
  const lijst = doelen.filter(c => (c.soort || 'doel') === 'doel');
  const samen = doelen.filter(c => c.soort === 'samen');
  const cijfers = lijst.filter(c => c.doel != null);
  const procent = cijfers.some(c => ['lsi', 'lsi_sport'].includes(c.doel_soort));
  const stappen = o.stappen || [];
  return `<section class="vooruitgang">
    ${lijst.length ? `<h2>Hier werk je naartoe</h2>` : ''}
    <p class="ondertitel">${uitlegTekst(o)}</p>
    ${cijfers.length ? `<p class="hulp">Het streepje op een balk is je doel.${procent ? ' De procenten vergelijken je behandelde been met je andere been.' : ''}</p>` : ''}
    ${themaBlokken(lijst, esc)}
    ${samen.length ? `<section class="doel-samen"><h3>Dit bespreken we samen</h3>
      <ul>${samen.map(c => `<li>${esc(c.tekst)}</li>`).join('')}</ul><p class="hulp">Dit telt niet mee als doel.</p></section>` : ''}
    ${stappen.length ? `<section class="traject"><h2>Jouw traject</h2>
      ${stappen.some(x => x.vanaf) ? '<p class="ondertitel">De datums zijn het vroegste moment, geen afspraak. De doelen van een volgende stap zie je zodra je daar bent.</p>' : ''}
      <ol>${stappen.map(x => {
        const soort = x.nummer < o.fase ? 'klaar' : x.nummer === o.fase ? 'huidig' : '';
        const wanneer = soort === 'klaar' ? 'Behaald' : [soort ? 'Hier werk je nu aan' : '', x.vanaf ? `ten vroegste ${datumLang(x.vanaf)}` : '', x.wacht ? esc(x.wacht) : ''].filter(Boolean).join(', ');
        return `<li class="${soort}"><span class="traject-nr">${soort === 'klaar' ? '✓' : x.nummer}</span><b>${esc(x.titel || `Fase ${x.nummer}`)}</b><span class="traject-datum">${wanneer}</span></li>`;
      }).join('')}</ol></section>` : ''}
  </section>`;
}
