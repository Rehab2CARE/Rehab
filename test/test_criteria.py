"""Criteria per thema, cijfers met doel, vroegste datums en fase vrijgeven, met test/mock-bron.js.

    python3 -m http.server 8765 &
    python3 test/test_criteria.py
"""
import json
from datetime import date, timedelta

from playwright.sync_api import sync_playwright, expect

from test_app import BASIS, CONFIG, MOCK, mock_server, stap

fouten = []


def data(op_weg=True):
    s = mock_server()
    mail = 'pt-test22@patienten.praktijkfiches.invalid'
    s['profielen'].append({'id': 'u-pat', 'email': mail, 'naam': 'Test', 'rol': 'patient'})
    s['wachtwoorden'][mail] = 'geheim123'
    s['patienten'] = [{'id': 'u-pat', 'code': 'PT-TEST22', 'naam': 'Test', 'therapeut_id': 'u-camille'}]
    s['patienten'][0]['games'] = True
    s['protocollen'] = [{'id': 'pr', 'naam': 'Testprotocol knie', 'volgorde': 0, 'instellingen': {'op_weg_naar': op_weg, 'verschuivingen': {'Geen': [0, 0, 0], 'Meniscus': [0, 4, 4]}}}]
    s['fasen'] = [{'id': f'fa{n}', 'protocol_id': 'pr', 'nummer': n, 'titel': f'Klinisch {n}', 'titel_patient': t, 'doel_patient': 'Uitleg', 'ondergrens_weken': w, 'wacht_patient': x, 'zichtbaar': {}}
                  for n, t, w, x in ((1, 'Stappen', None, ''), (2, 'Weer joggen', 13, ''), (3, 'Springen op twee benen', 13, 'na 3 weken joggen'))]
    c = lambda i, tekst, thema='', soort='doel', fase='fa2', **k: {'id': f'c{i}', 'fase_id': fase, 'volgorde': i, 'criterium': f'Crit {i}', 'drempel': 'GEHEIM', 'patient_tekst': tekst, 'thema': thema, 'soort': soort, **k}
    s['criteria'] = [
        c(0, 'Minstens 3 maanden', soort='tijd'),
        c(1, 'Kracht voorkant bovenbeen', 'Kracht', doel_soort='lsi', doel_waarde=80, waarde_mock=68),
        c(2, 'Kracht diepe kuitspier', 'Kracht', doel_soort='gewicht', doel_waarde=1.7),
        c(3, 'Je knie is <b>niet</b> gezwollen.', 'Rustige knie'),
        c(4, 'Pijn aan je knie', 'Rustige knie', doel_soort='waarde', doel_waarde=3, waarde_mock=1, eenheid_mock='/10', lager_beter_mock=True),
        c(7, 'Je enkel buigen', 'Beweeglijkheid', doel_soort='verschil', doel_waarde=2, waarde_mock=1.5, eenheid_mock='cm'),
        c(5, 'Hoe voelt het idee om te joggen?', soort='samen'),
        c(6, 'DOEL VAN DE VOLGENDE FASE', 'Kracht', fase='fa3')]
    s['criterium_status'] = [{'traject_id': 't1', 'criterium_id': x, 'status': 'voldaan'} for x in ('c3', 'c4', 'c5')]
    s['trajecten'] = [{'id': 't1', 'patient_id': 'u-pat', 'protocol_id': 'pr', 'huidige_fase': 2, 'actief': True, 'zijde': 'L', 'ingreep': '', 'zichtbaar': {},
                       'startdatum': (date.today() - timedelta(days=80)).isoformat()}]
    return s


def open_app(browser, s, breedte, hoogte, wie, volscherm=True):
    ctx = browser.new_context(service_workers='block', viewport={'width': breedte, 'height': hoogte})
    if not volscherm:  # zoals op een iPhone: het spel blijft onder de balk van de app
        ctx.add_init_script('delete Element.prototype.requestFullscreen; delete Element.prototype.webkitRequestFullscreen;')
    p = ctx.new_page()
    p.on('pageerror', lambda e: fouten.append(str(e)))
    p.route('**/js/bron.js', lambda r: r.fulfill(body=MOCK, content_type='text/javascript'))
    p.route('**/js/config.js', lambda r: r.fulfill(body=CONFIG, content_type='text/javascript'))
    p.goto(BASIS)
    p.evaluate("s => localStorage.setItem('mock-server', s)", json.dumps(s))
    p.reload()
    p.fill('[name=email]', wie); p.fill('[name=wachtwoord]', 'geheim123')
    p.click('#aanmeld-form [type=submit]')
    return ctx, p


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for naam, b, h in (('gsm', 390, 844), ('kleine gsm', 320, 640), ('iPad', 1024, 1366)):
            ctx, p = open_app(browser, data(), b, h, 'PT-TEST22')
            expect(p.locator('.faseband h2')).to_have_text('Op weg naar: weer joggen')
            p.click('.snelrij[href="#/vooruitgang"]')
            expect(p.locator('.sloten > div')).to_have_count(2)
            expect(p.locator('.sloten')).to_contain_text('2 van 5')  # tijd en "samen bespreken" tellen niet mee
            expect(p.locator('.sloten')).to_contain_text('Nog 11 dagen')
            assert p.locator('.doel-thema h3').all_text_contents() == ['Rustige knie', 'Beweeglijkheid', 'Kracht']
            expect(p.locator('.doel-thema').first).to_contain_text('<b>niet</b>')  # tekst, geen opmaak
            expect(p.locator('.doel-thema').first).to_contain_text('doel: lager dan 3')
            expect(p.locator('.doel-thema').nth(1)).to_contain_text('1,5 cm verschil')
            expect(p.locator('.doel-thema').nth(1)).to_contain_text('doel: minder dan 2 cm')
            expect(p.locator('.doel-thema').nth(2)).to_contain_text('68 %')
            expect(p.locator('.doel-thema').nth(2)).to_contain_text('nog geen meting')
            expect(p.locator('.doel-thema').nth(2)).to_contain_text('doel 1,7 × je gewicht')
            expect(p.locator('.doel-samen')).to_contain_text('Hoe voelt het idee')
            expect(p.locator('.traject li')).to_have_count(3)
            expect(p.locator('.traject li').nth(2)).to_contain_text('na 3 weken joggen')
            tekst = p.locator('main').text_content()
            assert 'GEHEIM' not in tekst and 'VOLGENDE FASE' not in tekst and 'Minstens 3 maanden' not in tekst
            assert p.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'{naam}: scrolt horizontaal'
            ctx.close()
            stap(f'{naam}: doelen per thema, cijfers, datum en traject')

        s = data(); s['trajecten'][0]['startdatum'] = None
        ctx, p = open_app(browser, s, 390, 844, 'PT-TEST22')
        p.click('.snelrij[href="#/vooruitgang"]')
        expect(p.locator('.sloten')).to_contain_text('Minstens 3 maanden')
        # Een oudere kopie op het toestel, zonder de nieuwe velden, blijft leesbaar
        oud = p.evaluate("""async () => { const m = await import('/js/vooruitgang.js');
            const o = { fase: 1, aantal_fasen: 3, titel: 'Stappen', criteria: [{ tekst: 'Oud doel', voldaan: true }, 'Nog ouder'], voldaan: 1, totaal: 2 };
            return [m.faseTitel(o), m.vooruitgangHtml(o, x => x), m.slotenHtml(o, x => x)]; }""")
        assert oud[0] == 'Stappen' and 'Oud doel' in oud[1] and 'Nog ouder' in oud[1] and '1 van 2' in oud[2], oud
        ctx.close()
        stap('zonder operatiedatum en met een oudere kopie op het toestel')

        # Games voor de patiënt, ook zonder programma of opvolging
        leeg = data(); leeg['trajecten'] = []
        for naam, s, b, h in (('gsm', data(), 390, 664), ('kleine gsm', leeg, 320, 568), ('gsm liggend', data(), 740, 340), ('iPad', data(), 820, 1100)):
            ctx, p = open_app(browser, s, b, h, 'PT-TEST22', volscherm=naam == 'iPad')
            p.click('.snelrij[href="#/games"]')
            expect(p.locator('.tegels .tegel-link')).to_have_count(3)
            expect(p.locator('.ondertitel')).to_contain_text('Speel zittend of rustig staand')
            for spel in ('ballen', 'cijfers', 'trainthebrain'):
                p.click(f'.tegel-link[href="#/games/{spel}"]')
                f = p.frame_locator('iframe.spel')
                expect(f.locator('#begin')).to_be_visible()
                frame = next(x for x in p.frames if x.url.endswith(f'games/{spel}.html'))
                assert 'patiënt' not in frame.evaluate("document.querySelector('#start').innerText"), f'{spel}: uitleg voor het team bij de patiënt'
                if spel == 'trainthebrain':
                    f.locator('[data-alles=cijfers]').click()
                f.locator('#begin').click()
                expect(f.locator('#spel')).to_be_visible()
                p.wait_for_timeout(200)
                buiten = frame.evaluate("""[...document.querySelectorAll('#spel *')].filter(e => { const r = e.getBoundingClientRect();
                    return r.width && (r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.top < -1); }).map(e => e.id || e.className)""")
                assert not buiten, f'{naam}, {spel}: buiten beeld {buiten}'
                if spel == 'cijfers':
                    assert frame.evaluate("""(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const o = r('.opdracht'), bord = r('#bord'), veld = r('.speelveld'), tekst = r('.opdracht .richting');
                        const los = bord.top >= o.bottom || bord.left >= o.right;
                        return los && bord.bottom <= veld.bottom + 1 && o.top >= veld.top - 1 && tekst.bottom <= o.bottom && bord.width > 120; })()"""), f'{naam}: opdracht en raster overlappen'
                p.evaluate("window.dispatchEvent(new Event('online'))")  # gegevens bijwerken mag het spel niet onderbreken
                p.wait_for_timeout(300)
                expect(f.locator('#spel')).to_be_visible()
                f.locator('#stop').click()  # sluit ook het volledig scherm
                expect(f.locator('#begin')).to_be_visible()
                p.click('#terug')
                expect(p.locator('.tegels')).to_be_visible()
            p.click('#terug')
            expect(p.locator('h1', has_text='Vandaag')).to_be_visible()
            assert not p.evaluate("document.body.classList.contains('spel-modus')")
            ctx.close()
        stap('patiënt: de drie games op gsm en iPad, zonder onderbreking door het bijwerken')

        # Games per patiënt: standaard uit, de therapeut zet ze aan
        s = data(); del s['patienten'][0]['games']
        ctx, p = open_app(browser, s, 390, 844, 'PT-TEST22')
        expect(p.locator('.snelrij[href="#/vooruitgang"]')).to_be_visible()
        p.wait_for_timeout(800)
        expect(p.locator('.snelrij[href="#/games"]')).to_have_count(0)
        p.goto(BASIS + '#/games/ballen')
        expect(p.locator('h1', has_text='Vandaag')).to_be_visible()
        expect(p.locator('iframe.spel')).to_have_count(0)
        ctx.close()
        ctx, p = open_app(browser, s, 1024, 1366, 'camille@test.be')
        expect(p.locator('.tegel-patienten')).to_be_visible()
        p.goto(BASIS + '#/patienten/u-pat')
        expect(p.locator('#games-aan')).not_to_be_checked()
        p.wait_for_timeout(1000)  # het scherm tekent na het starten nog eens opnieuw
        p.locator('#games-aan').check()
        p.wait_for_function("JSON.parse(localStorage.getItem('mock-server')).patienten[0].games === true")
        p.reload()
        expect(p.locator('#games-aan')).to_be_checked()
        ctx.close()
        stap('games: standaard uit, per patiënt aan te zetten')

        # Patiëntenmodus: de therapeut ziet het scherm van de patiënt, zonder iets te bewaren
        s = data()
        s['programmas'] = [{'id': 'g1', 'patient_id': 'u-pat', 'titel': 'Thuis', 'opmerking': '', 'actief': True, 'aangemaakt': '2026-12-01'},
                           {'id': 'g2', 'patient_id': 'u-pat', 'titel': 'GESTOPT', 'opmerking': '', 'actief': False, 'aangemaakt': '2026-12-01'}]
        s['fiches'] = [{'id': f, 'categorie_id': s['knopen'][3]['id'], 'titel': n, 'soort': 'tekst', 'tekst': 'Zak rustig.', 'omschrijving': '', 'bestand_pad': None, 'volgorde': 0, 'bijgewerkt': '2026-11-14T08:00:00Z'}
                       for f, n in (('f1', 'Squat'), ('f2', 'Niet in het programma'))]
        s['items'] = [{'id': 'i1', 'programma_id': 'g1', 'fiche_id': 'f1', 'sets': '3', 'herhalingen': '10', 'frequentie': '', 'notitie': '', 'volgorde': 0}]
        kern = lambda p: p.evaluate("document.querySelector('#inhoud').innerText").replace('Afmelden', '').strip()
        teksten = {}
        for wie in ('PT-TEST22', 'camille@test.be'):
            ctx, p = open_app(browser, s, 1024, 1366, wie)
            if wie != 'PT-TEST22':
                expect(p.locator('.tegel-patienten')).to_be_visible()
                p.wait_for_timeout(1500)  # de eigen fiches van de therapeut zijn binnen
                lokaal = "async () => { const { db } = await import('/js/db.js'); return [(await db.ficheIds()).sort(), await db.get('mijnOpvolging') ?? null, await db.get('mijnWachtrij') ?? null, await db.get('mijnEigenaar') ?? null]; }"
                voor, kopie = p.evaluate("localStorage.getItem('mock-server')"), p.evaluate(lokaal)
                assert kopie[0] == ['f1', 'f2'] and kopie[1:] == [None, None, None], kopie
                p.click('.tegel-link[href="#/patienten/bekijk"]'); p.click('[data-bekijk="0"]')
                expect(p.locator('#voorbeeld-balk')).to_contain_text('Test')
                expect(p.locator('#beheer')).to_be_hidden(); expect(p.locator('#afmelden')).to_have_count(0)
            expect(p.locator('.snelrij[href="#/games"]')).to_be_visible()
            p.wait_for_timeout(1000)
            teksten[wie] = [kern(p)]
            for pagina in ('oefenen', 'kalender', 'vooruitgang'):
                p.goto(BASIS + '#/' + pagina); p.wait_for_timeout(300)
                teksten[wie].append(kern(p))
            p.goto(BASIS + '#/oefening/i1'); expect(p.locator('.viewer h1')).to_be_visible()
            if wie != 'PT-TEST22':
                p.goto(BASIS + '#/'); p.click('#vandaag-aanduiden')
                p.locator('#dialoog label', has_text='Ja, alles gedaan').click()
                p.locator('[data-veld=pijn] label').nth(2).click()
                p.click('#dialoog-ok')
                expect(p.locator('#melding')).to_contain_text('niet bewaard')
                p.reload(); expect(p.locator('#voorbeeld-balk')).to_be_visible()  # blijft aan na herladen
                p.click('#voorbeeld-stop')
                expect(p.locator('.tegel-patienten')).to_be_visible(); expect(p.locator('#voorbeeld-balk')).to_have_count(0)
                p.wait_for_timeout(800)
                assert p.evaluate("localStorage.getItem('mock-server')") == voor and p.evaluate(lokaal) == kopie
                # Vanaf de patiënt, en terug naar diezelfde patiënt
                p.goto(BASIS + '#/patienten/u-pat'); p.wait_for_timeout(800)
                p.click('#bekijk-als'); expect(p.locator('.faseband')).to_be_visible()
                p.click('#voorbeeld-stop'); expect(p.locator('#bekijk-als')).to_be_visible()
                p.evaluate("() => { const s = JSON.parse(localStorage.getItem('mock-server')); s.zonder_025 = true; localStorage.setItem('mock-server', JSON.stringify(s)); }")
                p.wait_for_timeout(800); p.click('#bekijk-als')
                expect(p.locator('#melding')).to_contain_text('025_bekijk_als_patient.sql')
                expect(p.locator('#voorbeeld-balk')).to_have_count(0)
            ctx.close()
        assert teksten['PT-TEST22'] == teksten['camille@test.be'], teksten
        assert 'GESTOPT' not in str(teksten)
        stap('therapeut: patiëntenmodus toont hetzelfde als de patiënt en bewaart niets')

        # Alle doelen in één keer afvinken, met bevestiging bij "niet voldaan" en ongedaan maken
        s = data()
        s['criterium_status'] += [{'traject_id': 't1', 'criterium_id': 'c1', 'status': 'niet_voldaan', 'datum': '2026-01-05', 'notitie': 'LSI 68'},
                                  {'traject_id': 't1', 'criterium_id': 'c7', 'status': 'nvt'}]
        ctx, p = open_app(browser, s, 1024, 1366, 'camille@test.be')
        expect(p.locator('.tegel-patienten')).to_be_visible()
        status = lambda: {x['criterium_id']: x for x in p.evaluate("JSON.parse(localStorage.getItem('mock-server')).criterium_status")}
        voor = status()
        p.goto(BASIS + '#/patienten/u-pat/criteria/2')
        expect(p.locator('.voortgang')).to_contain_text('2 van 4 voldaan')
        p.wait_for_timeout(1000)
        p.click('[data-afvinken=alles]')
        expect(p.locator('#dialoog')).to_contain_text('1 doel staat nu op “Niet voldaan”')
        p.click('#dialoog-annuleer')
        assert status() == voor
        p.click('[data-afvinken=alles]'); p.click('#dialoog-ok')
        expect(p.locator('.voortgang')).to_contain_text('4 van 4 voldaan')
        expect(p.locator('[data-afvinken=alles]')).to_have_count(0)
        na = status()
        assert (na['c1']['status'], na['c1']['notitie'], na['c1']['datum']) == ('voldaan', 'LSI 68', date.today().isoformat()), na['c1']
        assert na['c2']['status'] == 'voldaan' and na['c7']['status'] == 'nvt' and 'c0' not in na and 'c6' not in na
        p.click('[data-afvinken=herstel]')
        expect(p.locator('.voortgang')).to_contain_text('2 van 4 voldaan')
        na = status()
        assert (na['c1']['status'], na['c1']['datum']) == ('niet_voldaan', '2026-01-05') and 'c2' not in na
        # Ook vanaf het scherm van de patiënt; zelf iets aanpassen haalt "Ongedaan maken" weg
        p.goto(BASIS + '#/patienten/u-pat')
        p.click('.opvolging [data-afvinken=alles]'); p.click('#dialoog-ok')
        expect(p.locator('.opvolging .voortgang')).to_contain_text('4 van 4 voldaan')
        expect(p.locator('.opvolging [data-afvinken=herstel]')).to_be_visible()
        p.goto(BASIS + '#/patienten/u-pat/criteria/2')
        p.click('[data-crit=c2] [data-status=niet_voldaan]')
        expect(p.locator('.voortgang')).to_contain_text('3 van 4 voldaan')
        expect(p.locator('[data-afvinken=herstel]')).to_have_count(0)
        ctx.close()
        stap('therapeut: alle doelen in één keer afvinken en ongedaan maken')

        # Quadricepsschema: de week is de vroegste datum, de therapeut geeft elke stap vrij
        s = data(); s['trajecten'][0].update(protocol_id='vkb', startdatum=(date.today() - timedelta(days=15)).isoformat())
        s['protocollen'][0]['id'] = 'vkb'
        for f in s['fasen']: f['protocol_id'] = 'vkb'
        s['sessies'] = [{'id': 'se1', 'patient_id': 'u-pat', 'datum': date.today().isoformat(), 'gedaan': 'ja', 'pijn': 5, 'zwelling': '', 'stijfheid': '', 'goed': '', 'moeilijk': ''}]
        def patient_ziet(tekst):
            s2 = json.loads(p.evaluate("localStorage.getItem('mock-server')"))
            c2, q = open_app(browser, s2, 390, 844, 'PT-TEST22')
            expect(q.locator('.snelrij[href="#/vooruitgang"]')).to_be_visible()
            q.goto(BASIS + '#/oefenen')
            if tekst: expect(q.locator('.schema-stap')).to_have_text(tekst)
            else:
                q.wait_for_timeout(800); expect(q.locator('.schema-stap')).to_have_count(0)
            assert 'Zelf na te gaan' not in q.locator('main').text_content()
            c2.close()
        ctx, p = open_app(browser, s, 1024, 1366, 'camille@test.be')
        expect(p.locator('.tegel-patienten')).to_be_visible()
        p.goto(BASIS + '#/patienten/u-pat'); p.wait_for_timeout(1000)
        paneel = p.locator('.schema-paneel')
        expect(paneel).to_contain_text('stap 1 van 11')      # niets vrijgegeven: niet vanzelf mee met de weken
        expect(paneel).to_contain_text('stap 3 van 11')      # wat volgens de datum kan
        expect(paneel).to_contain_text('2 van 5 voldaan'); expect(paneel).to_contain_text('oranje, pijn 5/10')
        patient_ziet('Stap 1 van 11')
        expect(p.locator('[data-schema-vrij]')).to_be_disabled(); expect(paneel).to_contain_text('Vrijgeven kan zodra de patiënt')
        # Enkel een volledige, groene ingave na het oefenen, van na het vrijgeven van de huidige stap, opent de volgende
        vandaag, gisteren = date.today().isoformat(), (date.today() - timedelta(days=1)).isoformat()
        def feedback(sinds=None, **v):
            p.evaluate("""([v, sinds]) => { const s = JSON.parse(localStorage.getItem('mock-server')); Object.assign(s.sessies[0], v);
                if (sinds) s.trajecten[0].schemas.quadriceps.sinds = sinds; localStorage.setItem('mock-server', JSON.stringify(s)); }""", [v, sinds])
            p.reload(); expect(paneel).to_contain_text('De patiënt ziet')
        for v, reden in (({'pijn': 1}, 'niet ingevuld'), ({'zwelling': 'geen', 'stijfheid': 'zelfde', 'gedaan': 'niet'}, 'oefende die dag niet'),
                         ({'gedaan': 'alles', 'zwelling': 'meer'}, 'meer zwelling')):
            feedback(**v); expect(paneel).to_contain_text(reden); expect(p.locator('[data-schema-vrij]')).to_be_disabled()
        feedback(zwelling='geen'); expect(paneel).to_contain_text('geen extra pijn, zwelling of stijfheid')
        p.click('[data-schema-vrij]'); expect(p.locator('#dialoog')).to_contain_text('3 van 5 doelen')
        p.click('#dialoog-annuleer'); expect(paneel).to_contain_text('ziet: stap 1 van 11')
        p.click('[data-schema-vrij]'); p.click('#dialoog-ok'); expect(paneel).to_contain_text('ziet: stap 2 van 11')
        expect(paneel).to_contain_text('nog geen feedback sinds deze stap'); expect(p.locator('[data-schema-vrij]')).to_be_disabled()
        feedback(sinds=gisteren)
        p.click('[data-schema-vrij]'); p.click('#dialoog-ok'); expect(paneel).to_contain_text('ziet: stap 3 van 11')
        expect(p.locator('[data-schema-vrij]')).to_be_disabled(); expect(paneel).to_contain_text('nog 1 week')
        patient_ziet('Stap 3 van 11')
        p.click('[data-schema-terug]'); p.click('#dialoog-ok'); expect(paneel).to_contain_text('ziet: stap 2 van 11')
        p.click('[data-bijsturen]'); p.select_option('#dialoog [name=keuze]', 'week-24-plus'); p.click('#dialoog-ok')
        expect(paneel).to_contain_text('Dit is de laatste stap')
        patient_ziet('Stap 11 van 11')
        p.click('[data-bijsturen]'); p.select_option('#dialoog [name=keuze]', 'uit'); p.click('#dialoog-ok')
        expect(paneel).to_contain_text('verborgen')
        patient_ziet(None)
        # Een schema dat al in de app aangepast was, krijgt de startvoorwaarden erbij; ze zijn aan te passen
        p.evaluate("""async () => { const i = await (await fetch('/data/schema-quadriceps.json')).json(); i.blokken.forEach(b => delete b.voorwaarden); i.uitleg = 'EIGEN TEKST';
            const s = JSON.parse(localStorage.getItem('mock-server')); s.oefenschemas = [{ id: 'quadriceps', inhoud: i }]; localStorage.setItem('mock-server', JSON.stringify(s)); }""")
        p.goto(BASIS + '#/schema/quadriceps/week-12-14')
        expect(p.locator('main')).to_contain_text('pas starten met EQI')
        p.click('#blok-wijzig'); p.fill('#dialoog [name=voorwaarden]', 'Eigen voorwaarde'); p.click('#dialoog-ok')
        expect(p.locator('.schema-voorwaarden')).to_have_text('Eigen voorwaarde')
        inhoud = p.evaluate("JSON.parse(localStorage.getItem('mock-server')).oefenschemas[0].inhoud")
        assert inhoud['uitleg'] == 'EIGEN TEKST' and len(inhoud['blokken']) == 11
        ctx.close()
        stap('quadricepsschema: stap vrijgeven op week en doelen, terugzetten, kiezen en verbergen')

        # Video's van YouTube bij de oefeningen (YouTube zelf wordt nagebootst)
        s = data(); s['trajecten'][0].update(protocol_id='vkb', startdatum=(date.today() - timedelta(days=15)).isoformat())
        s['protocollen'][0]['id'] = 'vkb'
        for f in s['fasen']: f['protocol_id'] = 'vkb'
        ctx, p = open_app(browser, s, 1024, 1366, 'camille@test.be')
        expect(p.locator('.tegel-patienten')).to_be_visible()
        links = p.evaluate("""async () => { const { youtubeVideo: y } = await import('/js/video.js');
            return ['https://www.youtube.com/watch?v=abcdefghijk&t=1m5s', 'youtu.be/abcdefghijk?si=x', 'https://youtube.com/shorts/abcdefghijk', 'https://vimeo.com/123', 'https://evil.be/watch?v=abcdefghijk', 'javascript:alert(1)', '', 'https://youtu.be/abc"><b>'].map(y); }""")
        assert links[0] == {'id': 'abcdefghijk', 'start': 65, 'staand': False} and links[1]['id'] == 'abcdefghijk' and links[2]['staand'] and links[3:] == [None] * 5, links
        p.goto(BASIS + '#/schema/quadriceps/week-0-1')
        expect(p.locator('#schema-videos')).to_have_text("Video's (0 van 27)")
        p.click('#schema-videos')
        p.fill('#dialoog [name=video0]', 'https://youtu.be/abcdefghijk'); p.fill('#dialoog [name=video1]', 'geen link'); p.click('#dialoog-ok')
        expect(p.locator('#schema-videos')).to_have_text("Video's (1 van 27)")
        expect(p.locator('#melding')).to_contain_text('niet bewaard: Knie strekken tegen een elastiek')
        # Een oefening wijzigen houdt de video
        # De uitleg gaat pas open na een tik op de naam, en blijft open na een wijziging
        expect(p.locator('[data-klap]')).to_have_count(3); expect(p.locator('.schema-dosering:visible')).to_have_count(0)
        p.locator('[data-klap]').first.click(); expect(p.locator('.schema-dosering:visible')).to_have_count(1)
        p.locator('[data-actie=oefening]').first.click(); expect(p.locator('#dialoog [name=video]')).to_have_value('https://youtu.be/abcdefghijk')
        p.fill('#dialoog [name=naam]', 'Quad set'); p.fill('#dialoog [name=video]', 'fout'); p.click('#dialoog-ok')
        expect(p.locator('.st-uitleg h3').first).to_have_text('Quad set'); expect(p.locator('.schema-dosering:visible')).to_have_count(1)
        # Tabel zoals in het artikel: per week of alle weken, in vaktaal of patiënttaal
        expect(p.locator('.schema-tabel thead')).to_contain_text('Frequentie'); expect(p.locator('.st-naam').first).to_contain_text('Quad set (lang zittend)')
        p.click('[data-weergave=patient]'); expect(p.locator('.schema-tabel thead')).to_contain_text('Hoe vaak'); expect(p.locator('.st-naam').first).to_contain_text('Quad set')
        expect(p.locator('.st-naam').first).not_to_contain_text('lang zittend')
        # Alle weken: eerst enkel de weken, de oefeningen pas na een tik op de week
        p.click('.schema-blokken a >> text=Alle weken'); weken = p.locator('.week-balk'); expect(weken).to_have_count(11); expect(p.locator('.st-rij:visible')).to_have_count(0)
        n = p.locator('.st-rij').count(); assert n == p.evaluate("fetch('/data/schema-quadriceps.json').then(r => r.json()).then(s => s.blokken.reduce((t, b) => t + b.oefeningen.length, 0))"), n
        p.wait_for_timeout(2500); p.screenshot(path='/tmp/weken-dicht.png', full_page=True)
        weken.nth(2).locator('summary').click(); expect(p.locator('.schema-tabel:visible')).to_have_count(1)
        p.click('[data-weergave=vak]'); expect(p.locator('.schema-tabel:visible thead')).to_contain_text('Progressie'); expect(weken.nth(2)).to_have_attribute('open', '')
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth'); expect(p.locator('[data-actie]')).to_have_count(0)
        p.screenshot(path='/tmp/week-open.png', full_page=True)
        weken.nth(2).locator('summary').click(); expect(p.locator('.st-rij:visible')).to_have_count(0)
        weken.nth(3).locator('summary').click(); weken.nth(3).locator('text=Deze week aanpassen').click()
        expect(p.locator('h2').first).to_contain_text('Week 3–4'); expect(p.locator('.schema-tabel')).to_have_count(1)
        expect(p.locator('#schema-videos')).to_have_text("Video's (1 van 27)")
        s2 = json.loads(p.evaluate("localStorage.getItem('mock-server')")); ctx.close()
        ctx, p = open_app(browser, s2, 390, 844, 'PT-TEST22')
        verzoeken = []
        ctx.route('https://www.youtube-nocookie.com/**', lambda r: (verzoeken.append(r.request.url), r.fulfill(body='<p>video</p>', content_type='text/html')))
        expect(p.locator('.snelrij[href="#/vooruitgang"]')).to_be_visible(); p.wait_for_timeout(800)
        # Startscherm: naam van het schema en de week, de oefeningen pas na een tik op +
        balk = p.locator('.vandaag-oefeningen .week-balk'); expect(balk).to_have_count(1); expect(balk.locator('summary')).to_contain_text('Quadricepsschema')
        expect(balk.locator('summary')).to_contain_text('Week 0–1'); expect(p.locator('.st-rij:visible')).to_have_count(0)
        p.screenshot(path='/tmp/vandaag-dicht.png', full_page=True); balk.locator('summary').click(); expect(p.locator('.st-rij:visible')).to_have_count(3)
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth'); p.screenshot(path='/tmp/vandaag-open.png', full_page=True)
        p.set_viewport_size({'width': 1024, 'height': 1366}); p.screenshot(path='/tmp/vandaag-ipad.png', full_page=True); p.set_viewport_size({'width': 390, 'height': 844})
        balk.locator('.st-knop').first.click(); expect(p.locator('.viewer h1')).to_have_text('Quad set')
        p.goto(BASIS + '#/'); balk.locator('summary').click(); expect(p.locator('.st-rij:visible')).to_have_count(0)
        p.goto(BASIS + '#/oefenen')
        expect(p.locator('.schema .week-balk')).to_have_count(1); expect(p.locator('.schema .st-rij:visible')).to_have_count(0)
        p.screenshot(path='/tmp/gsm-dicht.png', full_page=True); p.locator('.schema .week-balk summary').click()
        expect(p.locator('.schema .st-video:visible')).to_have_count(1); expect(p.locator('.schema .st-rij:visible')).to_have_count(3)
        assert 'lang zittend' not in p.locator('main').text_content() and p.evaluate('document.documentElement.scrollWidth <= innerWidth')
        p.screenshot(path='/tmp/tabel-gsm.png', full_page=True)
        p.locator('.schema .st-knop').first.click(); expect(p.locator('.viewer h1')).to_have_text('Quad set')
        p.goto(BASIS + '#/oefenen'); expect(p.locator('.schema .st-rij:visible')).to_have_count(3)  # de week blijft open bij het terugkeren
        p.goto(BASIS + '#/schema/quadriceps/0')
        expect(p.locator('[data-video-start]')).to_be_visible(); assert not verzoeken  # niets naar YouTube vóór de tik
        p.click('[data-video-start]'); expect(p.locator('.video iframe')).to_be_visible()
        p.wait_for_timeout(300); assert '/embed/abcdefghijk?' in verzoeken[0], verzoeken
        p.evaluate("window.dispatchEvent(new Event('online'))"); p.wait_for_timeout(600)
        expect(p.locator('.video iframe')).to_be_visible()  # bijwerken onderbreekt de video niet
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
        p.goto(BASIS + '#/schema/quadriceps/1'); expect(p.locator('.viewer h1')).to_be_visible(); expect(p.locator('.video')).to_have_count(0)
        p.goto(BASIS + '#/schema/quadriceps/0'); expect(p.locator('[data-video-start]')).to_be_visible()
        ctx.set_offline(True); p.click('[data-video-start]'); expect(p.locator('#melding')).to_contain_text('internet'); expect(p.locator('.video iframe')).to_have_count(0)
        ctx.close()
        stap("quadricepsschema: YouTube-video's toevoegen en bekijken, pas laden na een tik")

        # Meldingen volgens graft en ingreep: enkel bij de juiste oefeningen
        ctx, p = open_app(browser, s, 1024, 1366, 'camille@test.be')
        expect(p.locator('.tegel-patienten')).to_be_visible()
        m = p.evaluate("""async () => { const { aandacht, laadSchema } = await import('/js/schemas.js'); const s = await laadSchema('quadriceps');
            const f = (blok, t, week) => aandacht(s, s.blokken.find(b => b.id === blok), t, week).map(x => [x.tekst, x.oefeningen.length]);
            const HT = { graft: 'Hamstringpees (HT)' }, BTB = { graft: 'Bot-pees-bot (BTB)' }, QT = { graft: 'Quadricepspees (QT)' }, MH = { graft: '', ingreep: 'Meniscusherstel' };
            return { ht3: f('week-3-4', HT, 3), ht6: f('week-6-8', HT, 6), ht7: f('week-6-8', HT, 7), ht24: f('week-24-plus', HT, 30), btb3: f('week-3-4', BTB, 3), btb16: f('week-16-24', BTB, 17),
              qt24: f('week-24-plus', QT, 30), mh8: f('week-8-12', MH, 9), mh16: f('week-16-24', MH, 17), geen: f('week-24-plus', { graft: 'Allograft', ingreep: 'Geen' }, 30),
              rand: f('week-16-24', { graft: 'Allograft patellapees', ingreep: 'Partiële meniscectomie' }, 17) }; }""")
        assert [x[1] for x in m['ht3']] == [1] and len(m['ht6']) == 1 and m['ht7'] == m['ht24'] == m['btb3'] == m['mh8'] == m['geen'] == m['rand'] == [], m
        assert len(m['btb16']) == 1 and len(m['qt24']) == 2 and m['qt24'][1][1] == 1 and 'beschermde periode' in m['mh16'][0][0] and m['mh16'][0][1] == 4, m
        ctx.close()
        stap('quadricepsschema: meldingen volgens graft en ingreep')

        # Reeksen: de patiënt noteert (ook zonder internet), de therapeut ziet de vorige keer en of het zwaarder mag
        d = lambda n: (date.today() - timedelta(days=n)).isoformat()
        s = data(); s['trajecten'][0].update(protocol_id='vkb', graft='Hamstringpees (HT)', startdatum=d(24), schemas={'quadriceps': {'blok': 'week-3-4', 'sinds': d(9)}})
        s['protocollen'][0]['id'] = 'vkb'
        for f in s['fasen']: f['protocol_id'] = 'vkb'
        reeks = lambda n, oef='slr', plaats='thuis', **k: {'patient_id': 'u-pat', 'schema_id': 'quadriceps', 'blok': 'week-3-4', 'oefening': oef, 'plaats': plaats, 'datum': d(n), 'eenheid': 'keer',
                                                           'reeksen': [{'gewicht': 1.5, 'aantal': 12}, {'gewicht': 1.5, 'aantal': 10}], 'gehaald': True, **k}
        goed = lambda n, **k: {'id': f'g{n}', 'patient_id': 'u-pat', 'datum': d(n), 'gedaan': 'alles', 'pijn': 1, 'zwelling': 'geen', 'stijfheid': 'zelfde', 'goed': '', 'moeilijk': '', **k}
        s['reeksen'] = [reeks(5), reeks(3)]; s['sessies'] = [goed(2)]
        ctx, p = open_app(browser, s, 390, 844, 'PT-TEST22')
        expect(p.locator('.snelrij[href="#/vooruitgang"]')).to_be_visible(); p.wait_for_timeout(800)
        # Ook met enkel een schema (geen programma) kan de patiënt de dag aanduiden; zwelling en stijfheid zijn dan verplicht
        p.click('#vandaag-aanduiden'); p.check('#dialoog [name=gedaan][value=alles]', force=True); p.check('#dialoog [name=pijn][value="1"]', force=True)
        assert p.evaluate("['zwelling', 'stijfheid'].every(n => [...document.forms].flatMap(f => [...f.elements]).filter(e => e.name === n).every(e => e.required))")
        p.check('#dialoog [name=gedaan][value=niet]', force=True)
        assert not p.evaluate("[...document.forms].flatMap(f => [...f.elements]).some(e => e.name === 'zwelling' && e.required)")
        p.click('#dialoog-annuleer')
        p.goto(BASIS + '#/schema/quadriceps/1')
        vak = p.locator('.reeks-vak')
        expect(vak).to_contain_text('1,5 kg × 12, 10 keer · alles gehaald')
        p.click('[data-reeks-open]'); expect(p.locator('[data-kg]').first).to_have_value('1.5')
        p.click('.reeks-form [type=submit]'); expect(p.locator('#melding')).to_contain_text('minstens één reeks')
        p.locator('[data-aantal]').nth(0).fill('12'); p.locator('[data-aantal]').nth(1).fill('12'); p.click('[data-erbij]'); p.locator('[data-aantal]').nth(2).fill('9')
        p.evaluate("window.dispatchEvent(new Event('online'))"); p.wait_for_timeout(600)
        expect(p.locator('[data-aantal]').nth(2)).to_have_value('9')  # bijwerken wist het formulier niet
        p.click('.reeks-form [type=submit]'); expect(p.locator('#melding')).to_contain_text('alles gehaald')
        p.check('.reeks-form [value=ja]', force=True)
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
        p.screenshot(path='/tmp/reeks-patient.png')
        server = lambda q: json.loads(q.evaluate("localStorage.getItem('mock-server')"))['reeksen']
        p.evaluate("localStorage.setItem('mock-offline', '1')"); p.click('.reeks-form [type=submit]')
        expect(vak).to_contain_text('Vandaag: 1,5 kg × 12, 12, 9 keer'); expect(p.locator('#melding')).to_contain_text('Nog niet verstuurd')
        assert len(server(p)) == 2
        p.goto(BASIS + '#/'); expect(p.locator('#niet-verstuurd')).to_contain_text('je genoteerde reeksen')
        p.evaluate("localStorage.removeItem('mock-offline'); window.dispatchEvent(new Event('online'))")
        expect(p.locator('#niet-verstuurd')).to_have_count(0)
        assert len(server(p)) == 3 and server(p)[-1]['reeksen'] == [{'gewicht': 1.5, 'aantal': n} for n in (12, 12, 9)] and server(p)[-1]['gehaald'] is True
        assert 'Mag zwaarder' not in p.content()
        s2 = json.loads(p.evaluate("localStorage.getItem('mock-server')")); ctx.close()

        ctx, p = open_app(browser, s2, 1024, 1366, 'camille@test.be')
        expect(p.locator('.tegel-patienten')).to_be_visible(); p.goto(BASIS + '#/patienten/u-pat')
        paneel = p.locator('.schema-paneel'); expect(paneel).to_contain_text('opletten met hamstringoefeningen')
        paneel.locator('.schema-reeksen > summary').click()
        slr = paneel.locator('.reeks-lijst > li').nth(1)
        expect(slr).to_contain_text('Mag zwaarder'); expect(slr).to_contain_text('Alle keren (3)')  # vandaag telt nog niet, de twee keer ervoor wel
        bfr = paneel.locator('.reeks-lijst > li').nth(3); bfr.locator('[data-reeks-open]').click()
        bfr.locator('[data-kg]').first.fill('20'); bfr.locator('[data-aantal]').first.fill('30'); bfr.locator('[value=nee]').check(force=True); bfr.locator('[type=submit]').click()
        expect(bfr).to_contain_text('Vandaag: 20 kg × 30 keer'); assert server(p)[-1]['plaats'] == 'praktijk'
        paneel.screenshot(path='/tmp/reeks-therapeut.png')
        oordeel = p.evaluate("""async ([r, g]) => { const { magZwaarder: m } = await import('/js/reeksen.js');
            const kg = (x, n) => ({ ...x, reeksen: [{ gewicht: n, aantal: 10 }] }), [a, b] = r, B = 'week-3-4';
            return [m([a, b], B, [g]), m([a, b], B, []), m([a, b], B, [{ ...g, zwelling: 'meer' }]), m([a, b], B, [{ ...g, stijfheid: '' }]), m([a], B, [g]),
              m([{ ...a, gehaald: false }, b], B, [g]), m([kg(a, 5), kg(b, 4)], B, [g]), m([a, b], 'week-4-6', [g]), m([a, b], B, [{ ...g, datum: a.datum }])]; }""", [[reeks(3), reeks(5)], goed(2)])
        assert oordeel == ['ja', 'knie', 'knie', 'knie', None, None, None, None, 'knie'], oordeel
        # Zonder SQL 026 blijft alles werken
        ctx.close()
        s3 = {**s2, 'zonder_026': True}
        ctx, p = open_app(browser, s3, 1024, 1366, 'camille@test.be'); expect(p.locator('.tegel-patienten')).to_be_visible(); p.goto(BASIS + '#/patienten/u-pat')
        p.locator('.schema-reeksen > summary').click(); expect(p.locator('.schema-reeksen')).to_contain_text('026_oefenreeksen.sql'); ctx.close()
        ctx, p = open_app(browser, s3, 390, 844, 'PT-TEST22'); expect(p.locator('.snelrij[href="#/vooruitgang"]')).to_be_visible(); p.wait_for_timeout(600)
        p.goto(BASIS + '#/schema/quadriceps/1'); expect(p.locator('.viewer h1')).to_be_visible(); expect(p.locator('#mijn-reeksen')).to_have_count(0); ctx.close()
        stap('quadricepsschema: gewicht en herhalingen per reeks, en wanneer verzwaren mag')

        # Therapeut: de ondergrens hoort bij de huidige stap, met de verschuiving van de ingreep
        for op_weg, tekst in ((True, 'De biologische ondergrens voor fase 2 is week 17'), (False, 'De biologische ondergrens voor fase 3 is week 17')):
            s = data(op_weg); s['trajecten'][0]['ingreep'] = 'Meniscus'
            ctx, p = open_app(browser, s, 1024, 1366, 'camille@test.be')
            expect(p.locator('.tegel-patienten')).to_be_visible()
            p.goto(BASIS + '#/patienten/u-pat')
            expect(p.locator('.opvolging .voortgang')).to_contain_text('2 van 5 voldaan')
            expect(p.locator('.opvolging-volgende')).to_contain_text('week 17')
            p.click('#fase-vrij')
            expect(p.locator('#dialoog')).to_contain_text(tekst[3:])
            p.click('#dialoog-annuleer')
            if op_weg:
                p.goto(BASIS + '#/protocollen/pr/fase/2')
                p.locator('.criterium', has_text='Crit 2').locator('[data-crit-actie=bewerk]').click()
                expect(p.locator('#dialoog [name=doel_waarde]')).to_have_value('1.7')
                p.fill('#dialoog [name=doel_waarde]', '1.8'); p.select_option('#dialoog [name=thema]', 'Beweeglijkheid')
                p.click('#dialoog-ok')
                expect(p.locator('.criterium', has_text='Crit 2')).to_contain_text('Beweeglijkheid · patiënt ziet cijfer, doel 1,8 × lichaamsgewicht')
            ctx.close()
        stap('therapeut: ondergrens bij de juiste fase, thema en doel aanpassen')
        browser.close()
    assert not fouten, fouten
    print('Criteria: alles in orde')


if __name__ == '__main__':
    main()
