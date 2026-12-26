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


def open_app(browser, s, breedte, hoogte, wie):
    ctx = browser.new_context(service_workers='block', viewport={'width': breedte, 'height': hoogte})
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
