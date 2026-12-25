"""Patiëntweergave (Vandaag, oefeningen, kalender, vooruitgang) op gsm en iPad, met test/mock-bron.js.

    python3 -m http.server 8765 &
    python3 test/test_patient.py
"""
import json
import sys

from datetime import date, timedelta

from playwright.sync_api import sync_playwright, expect

from test_app import BASIS, CONFIG, MOCK, mock_server, stap

fouten = []


def kies(page, veld, waarde):
    page.locator(f'#dialoog .keuzeknop:has([name={veld}][value="{waarde}"])').click()


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        mail = 'pt-test22@patienten.praktijkfiches.invalid'
        s = mock_server()
        s['profielen'].append({'id': 'u-pat', 'email': mail, 'naam': 'Test', 'rol': 'patient'})
        s['wachtwoorden'][mail] = 'geheim123'
        s['fiches'] = [{'id': 'f1', 'titel': 'Squat tegen de muur', 'soort': 'tekst', 'tekst': 'Zak rustig.', 'omschrijving': '', 'bestand_pad': None, 'volgorde': 0, 'bijgewerkt': '2026-11-14T08:00:00Z'}]
        s['protocollen'] = [{'id': 'pr', 'naam': 'Testprotocol knie'}]
        s['fasen'] = [{'id': f'fa{n}', 'protocol_id': 'pr', 'nummer': n, 'titel_patient': f'Titel {n}', 'doel_patient': 'Sterker worden', 'zichtbaar': {}} for n in range(1, 10)]
        s['criteria'] = [{'id': 'c1', 'fase_id': 'fa3', 'volgorde': 0, 'patient_tekst': 'Je wandelt zonder manken'}]
        s['trajecten'] = [{'id': 't1', 'patient_id': 'u-pat', 'protocol_id': 'pr', 'huidige_fase': 3, 'actief': True, 'startdatum': None}]
        s['programmas'] = [{'id': 'g1', 'patient_id': 'u-pat', 'titel': 'Fase 3', 'opmerking': '', 'actief': True, 'traject_id': 't1', 'fase_nummer': 3}]
        s['items'] = [{'id': 'i1', 'programma_id': 'g1', 'fiche_id': 'f1', 'volgorde': 0, 'sets': '3', 'herhalingen': '10', 'frequentie': '', 'notitie': ''}]
        for naam, breedte, hoogte in (('gsm', 390, 844), ('kleine gsm', 320, 640), ('iPad', 1024, 1366)):
            pctx = browser.new_context(service_workers='block', viewport={'width': breedte, 'height': hoogte})
            pp = pctx.new_page()
            pp.on('pageerror', lambda e: fouten.append(str(e)))
            pp.route('**/js/bron.js', lambda r: r.fulfill(body=MOCK, content_type='text/javascript'))
            pp.route('**/js/config.js', lambda r: r.fulfill(body=CONFIG, content_type='text/javascript'))
            pp.goto(BASIS)
            pp.evaluate("s => localStorage.setItem('mock-server', s)", json.dumps(s))
            pp.reload()
            pp.fill('[name=email]', 'PT-TEST22'); pp.fill('[name=wachtwoord]', 'geheim123')
            pp.click('#aanmeld-form [type=submit]')
            expect(pp.locator('h1', has_text='Vandaag')).to_be_visible()
            expect(pp.locator('.faseband-boven')).to_have_text('Fase 3 van 9')
            expect(pp.locator('.kruimels .huidig')).to_be_visible()
            # Een oefening openen en terug naar het startscherm
            pp.locator('.kaart', has_text='Squat tegen de muur').click()
            expect(pp.locator('h1', has_text='Squat tegen de muur')).to_be_visible()
            pp.click('#terug')
            expect(pp.locator('h1', has_text='Vandaag')).to_be_visible()
            # Vandaag aanduiden
            pp.click('#vandaag-aanduiden')
            expect(pp.locator('#dialoog input:checked')).to_have_count(0)  # niets vooraf ingevuld
            assert pp.evaluate("(() => { const d = document.querySelector('#dialoog'); return d.scrollWidth <= d.clientWidth; })()"), f'{naam}: formulier te breed'
            if len(sys.argv) > 3 and naam == 'gsm':
                pp.locator('#dialoog').screenshot(path=sys.argv[3])
            pp.click('#dialoog-ok')
            expect(pp.locator('#dialoog')).to_be_visible()  # zonder keuze kan je niet bewaren
            kies(pp, 'gedaan', 'alles')
            pp.click('#dialoog-ok')
            expect(pp.locator('#dialoog')).to_be_visible()  # geoefend zonder pijnscore: kan niet
            assert not pp.evaluate("(JSON.parse(localStorage.getItem('mock-server')).sessies || []).length"), 'nog niets bewaard'
            # Niet geoefend: pijn hoeft niet, en een optionele keuze kan je weer wissen
            kies(pp, 'gedaan', 'niet'); kies(pp, 'zwelling', 'meer'); kies(pp, 'zwelling', 'meer')
            pp.click('#dialoog-ok')
            expect(pp.locator('#vandaag-aanduiden')).to_have_text('Vandaag aanpassen')
            rij = pp.evaluate("JSON.parse(localStorage.getItem('mock-server')).sessies[0]")
            assert (rij['gedaan'], rij['pijn'], rij['zwelling']) == ('niet', None, ''), rij
            # Aanpassen: de vorige keuze staat er, en 0 is een geldige pijnscore
            pp.click('#vandaag-aanduiden')
            expect(pp.locator('#dialoog [name=gedaan][value=niet]')).to_be_checked()
            kies(pp, 'gedaan', 'deel'); kies(pp, 'pijn', '0')
            pp.click('#dialoog-ok')
            pp.wait_for_function("JSON.parse(localStorage.getItem('mock-server')).sessies[0].gedaan === 'deel'")  # bewaren gebeurt net na het sluiten
            rij = pp.evaluate("JSON.parse(localStorage.getItem('mock-server')).sessies[0]")
            assert (rij['gedaan'], rij['pijn']) == ('deel', 0), rij
            pp.click('#vandaag-aanduiden')
            expect(pp.locator('#dialoog [name=pijn][value="0"]')).to_be_checked()
            pp.click('#dialoog-ok')
            expect(pp.locator('#vandaag-aanduiden')).to_have_text('Vandaag aanpassen')
            expect(pp.locator('.verkeerslicht.vl-groen')).to_be_visible()
            # Rood: mailknop naar de contactpersoon
            pp.click('#vandaag-aanduiden')
            kies(pp, 'pijn', '6')
            pp.click('#dialoog-ok')
            expect(pp.locator('.verkeerslicht.vl-rood .vl-mail')).to_have_text('Contact opnemen via mail')
            expect(pp.locator('.verkeerslicht')).not_to_contain_text('@')
            assert pp.get_attribute('.vl-mail', 'href').startswith('mailto:contact@test.be?subject=')
            expect(pp.locator('.verkeerslicht')).to_contain_text('Neem contact op met Filip.')
            if len(sys.argv) > 2 and naam == 'gsm':
                pp.locator('.verkeerslicht').screenshot(path=sys.argv[2])
            for pagina, kop in (('', 'Vandaag'), ('oefenen', 'Mijn oefeningen'), ('kalender', 'Mijn oefenkalender'), ('vooruitgang', 'Mijn vooruitgang')):
                if pagina:
                    pp.click(f'.snelrij[href="#/{pagina}"]')
                expect(pp.locator('h1')).to_have_text(kop)
                assert pp.evaluate("[...document.querySelectorAll('.kal-dag')].every(e => e.getBoundingClientRect().width <= e.parentElement.clientWidth / 7)"), f'{naam}/{pagina}: kalendervakjes overlappen'
                assert pp.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'{naam}/{pagina}: scrolt horizontaal'
                assert pp.evaluate("[...document.querySelectorAll('main a, main b, main button, main h1, main h2')].every(e => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === 'inline' || e.className === 'sr-only')"), f'{naam}/{pagina}: afgekapte tekst'
                if pagina:
                    pp.click('#terug')
            if naam == 'gsm':
                # Grenzen van het verkeerslicht: 0-3 groen, 4-5 oranje, vanaf 6 rood
                kleuren = pp.evaluate("""async () => { const m = await import('/js/verkeerslicht.js');
                    return Array.from({ length: 11 }, (_, pijn) => m.kleuren([{ datum: '2026-01-05', pijn }]).get('2026-01-05').kleur); }""")
                assert kleuren == ['groen'] * 4 + ['oranje'] * 2 + ['rood'] * 5, kleuren
            pctx.close()
            stap(f'{naam}: Vandaag, oefening, feedback, kalender en vooruitgang, zonder afgekapte tekst')
        # ---------------- Zonder internet: bewaren en later versturen ----------------
        s['sessies'] = []
        pctx = browser.new_context(service_workers='block', viewport={'width': 390, 'height': 844})
        pp = pctx.new_page()
        pp.on('pageerror', lambda e: fouten.append(str(e)))
        pp.route('**/js/bron.js', lambda r: r.fulfill(body=MOCK, content_type='text/javascript'))
        pp.route('**/js/config.js', lambda r: r.fulfill(body=CONFIG, content_type='text/javascript'))
        pp.goto(BASIS)
        pp.evaluate("s => localStorage.setItem('mock-server', s)", json.dumps(s))
        pp.reload()
        pp.fill('[name=email]', 'PT-TEST22'); pp.fill('[name=wachtwoord]', 'geheim123')
        pp.click('#aanmeld-form [type=submit]')
        op_server = lambda: pp.evaluate("JSON.parse(localStorage.getItem('mock-server')).sessies")

        def vul_in(pijn):
            pp.click('#vandaag-aanduiden')
            kies(pp, 'gedaan', 'alles'); kies(pp, 'pijn', pijn)
            pp.click('#dialoog-ok')
        expect(pp.locator('#vandaag-aanduiden')).to_be_visible()
        pctx.set_offline(True)
        pp.evaluate("localStorage.setItem('mock-offline', '1')")
        vul_in('3')
        expect(pp.locator('#niet-verstuurd')).to_be_visible()
        expect(pp.locator('#melding')).to_contain_text('Nog niet verstuurd')
        vul_in('6')  # zelfde dag aanpassen: enkel de laatste versie telt
        expect(pp.locator('.verkeerslicht.vl-rood')).to_be_visible()
        assert op_server() == []
        if len(sys.argv) > 4:
            pp.wait_for_timeout(1200); pp.screenshot(path=sys.argv[4])
        stap('zonder internet: feedback op het toestel bewaard en duidelijk als niet verstuurd getoond')

        pctx.set_offline(False)  # wel netwerk, maar de server is nog onbereikbaar
        pp.reload()
        expect(pp.locator('#niet-verstuurd')).to_be_visible()
        expect(pp.locator('#vandaag-aanduiden')).to_have_text('Vandaag aanpassen')
        pp.click('#afmelden'); pp.click('#dialoog-ok')
        expect(pp.locator('#dialoog-titel')).to_have_text('Feedback nog niet verstuurd')
        pp.click('#dialoog-annuleer')
        expect(pp.locator('#niet-verstuurd')).to_be_visible()
        stap('blijft bewaard na herladen, en afmelden waarschuwt')

        # Terug online; het programma is intussen gewist: de feedback moet toch aankomen
        pp.evaluate("() => { localStorage.removeItem('mock-offline'); const s = JSON.parse(localStorage.getItem('mock-server')); s.programmas[0].id = 'g2'; s.items[0].programma_id = 'g2'; localStorage.setItem('mock-server', JSON.stringify(s)); window.dispatchEvent(new Event('online')); }")
        expect(pp.locator('#niet-verstuurd')).to_have_count(0)
        rijen = op_server()
        assert len(rijen) == 1 and rijen[0]['pijn'] == 6 and rijen[0]['programma_id'] is None, rijen
        expect(pp.locator('.verkeerslicht.vl-rood')).to_be_visible()
        pp.reload()
        expect(pp.locator('#vandaag-aanduiden')).to_have_text('Vandaag aanpassen')
        expect(pp.locator('#niet-verstuurd')).to_have_count(0)
        stap('terug online: één keer verstuurd, met de laatste versie')

        # Trage server: de dag aanpassen terwijl de vorige versie nog onderweg is
        volgorde = pp.evaluate("""async () => { const w = await import('/js/wachtrij.js'); const s = JSON.parse(localStorage.getItem('mock-server'));
            const v = p => ({ patient_id: 'u-pat', datum: '2026-01-05', gedaan: 'alles', programma_id: null, pijn: p, zwelling: '', stijfheid: '', goed: '', moeilijk: '' });
            await w.zetInWachtrij(v(1)); const a = w.verstuurWachtrij(); await w.zetInWachtrij(v(5)); await a; await w.verstuurWachtrij();
            return [w.nietVerstuurd().length, JSON.parse(localStorage.getItem('mock-server')).sessies.filter(x => x.datum === '2026-01-05').map(x => x.pijn)]; }""")
        assert volgorde == [0, [5]], volgorde
        stap('aanpassen tijdens het versturen: de laatste versie wint')
        pctx.close()

        # ---------------- Therapeut: signalen in de patiëntenlijst ----------------
        dag = lambda n: (date.today() - timedelta(days=n)).isoformat()
        s = mock_server()
        namen = ['Groen', 'Oranje', 'Rood', 'Hersteld', 'Oud', 'Stil', '<b>Net</b>']
        s['patienten'] = [{'id': f'p-{n}', 'code': f'PT-TEST{i}', 'naam': n} for i, n in enumerate(namen)]
        ses = lambda n, d, pijn: {'id': f'{n}{d}', 'patient_id': f'p-{n}', 'datum': dag(d), 'gedaan': 'alles', 'pijn': pijn, 'zwelling': '', 'stijfheid': '', 'goed': '', 'moeilijk': ''}
        s['sessies'] = [ses('Groen', 0, 3), ses('Oranje', 1, 4), ses('Rood', 10, 6), ses('Hersteld', 3, 8), ses('Hersteld', 0, 1), ses('Oud', 15, 9),
                        ses('<b>Net</b>', 14, 4), ses('<b>Net</b>', 16, 4)]  # twee keer oranje na elkaar = rood, ook op de rand van 14 dagen
        pctx = browser.new_context(service_workers='block', viewport={'width': 390, 'height': 844})
        pp = pctx.new_page()
        pp.on('pageerror', lambda e: fouten.append(str(e)))
        pp.route('**/js/bron.js', lambda r: r.fulfill(body=MOCK, content_type='text/javascript'))
        pp.route('**/js/config.js', lambda r: r.fulfill(body=CONFIG, content_type='text/javascript'))
        pp.goto(BASIS)
        pp.evaluate("s => localStorage.setItem('mock-server', s)", json.dumps(s))
        pp.reload()
        pp.fill('[name=email]', 'camille@test.be'); pp.fill('[name=wachtwoord]', 'geheim123')
        pp.click('#aanmeld-form [type=submit]')
        expect(pp.locator('.signaal-tel')).to_have_count(2)
        assert [' '.join(x.split()) for x in pp.locator('.signaal-tel').all_text_contents()] == ['2 rood', '1 oranje']
        pp.click('.tegel-patienten .tegel-link')
        expect(pp.locator('.lijst-signalen li')).to_have_count(3)
        assert pp.locator('.lijst-signalen .lijst-titel').all_text_contents() == ['Rood', '<b>Net</b>', 'Oranje']
        assert 'pijn 6/10' in pp.locator('.lijst-signalen li').first.text_content()
        assert pp.locator('.lijst .lijst-titel').count() == len(namen), 'elke patiënt staat er precies één keer in'
        assert pp.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'patiëntenlijst scrolt horizontaal'
        if len(sys.argv) > 1:
            pp.screenshot(path=sys.argv[1], full_page=True)
        pp.locator('.lijst-signalen a').first.click()
        expect(pp.locator('.strook-sessies')).to_be_visible()
        stap('therapeut: signalen bovenaan, rood eerst, en één tik naar de oefensessies')
        pp.evaluate("localStorage.setItem('mock-signaalfout', '1')")
        pp.goto(BASIS + '#/patienten')
        expect(pp.locator('#signalen-fout')).to_be_visible()
        assert pp.locator('.lijst .lijst-titel').count() == len(namen)
        stap('signalen niet geladen: lijst werkt nog en de app zegt het')
        pctx.close()

        browser.close()
    if fouten:
        print('FOUTEN IN DE BROWSER:', fouten); sys.exit(1)
    print('\nALLE PATIËNTTESTS GESLAAGD')


if __name__ == '__main__':
    main()
