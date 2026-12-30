"""Check navigation, default focus, baseline, mobile tuning and layout in offline Microsoft Edge."""
from pathlib import Path
import sys
import json
from hashlib import sha256
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[1]
out=root/'out'
out.mkdir(exist_ok=True)
edge=Path(sys.argv[1]).resolve(strict=True)
if edge.name!='msedge.exe':
    raise ValueError('Provide the full path of Microsoft Edge')
pagefile=Path(sys.argv[2]).resolve() if len(sys.argv)>2 else root/'docs/index.html'
url=pagefile.as_uri()
errors=[]
results=[]
widths=[1440,1366,1280,1210,1209,1024,991,990,768,680,540,390,360,320]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=str(edge),headless=True)
    try:
        p=b.new_page(offline=True,reduced_motion='reduce')
        p.set_default_timeout(5000)
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.on('request',lambda r:errors.append(r.url) if r.url.startswith(('https:','http:')) else None)
        find=p.locator
        def click(css):
            find(css).click()
        def section(index):
            expect(find('#sectionIndex b')).to_have_text(f'{index:02} / 46')
            assert p.evaluate("document.querySelectorAll('main>.layout:not([hidden]),main>section.scan:not([hidden])').length")==1
        def check_probe(lang):
            # At 6.25 µs both trajectories have a stored integration point
            # and an ADC sample. Only the ramp still has data by 60 µs.
            labels=find('#legend b')
            markers=find('#tracking circle[visibility="visible"]')
            assert find('#clock').inner_text()=='6.25 µs'
            assert labels.all_text_contents()==['47.89%','0.25%']
            assert find('#gap').inner_text()=='1.042 µm' and markers.count()==2
            click('#drive [data-name="ramp"]')
            assert find('#gap').inner_text()=='1.995 µm'
            assert find('#travelMark').text_content()=='x/g = 0.3%'
            click('#views [data-name="sensor"]')
            assert [s.split()[0] for s in labels.all_text_contents()]==['1965','1027']
            click('#views [data-name="travel"]')

            # Deliver a horizontal finger gesture inside the offline Edge page.
            chart=find('#chart')
            chart.scroll_into_view_if_needed()
            box=chart.bounding_box()
            session=p.context.new_cdp_session(p)
            def touch(kind,fraction):
                points=[] if fraction is None else [dict(x=box['x']+box['width']*fraction,
                                                         y=box['y']+box['height']/2)]
                session.send('Input.dispatchTouchEvent',dict(type=kind,touchPoints=points))
            try:
                touch('touchStart',0.01)
                expect(find('#time')).to_have_value('0')
                touch('touchMove',0.55)
                touch('touchEnd',None)
                expect(labels.first).to_have_text('已结束' if lang=='zh-CN' else 'Ended')
                assert markers.count()==1 and labels.last.text_content().endswith('%')
                assert 0.4<float(find('#time').input_value())/float(find('#time').get_attribute('max'))<0.6
            finally:
                session.detach()
            click('#views [data-name="branch"]')
            assert find('#tracking').count()==0
            click('#presets [data-name="split"]')
            assert labels.all_text_contents()==['47.89%','0.25%']
        for lang in ['zh-CN','en']:
            p.goto(url+'?lang='+lang)
            section(1)
            assert find('#groups a').count()==46
            p.wait_for_function('()=>Boolean(atlasArchive&&uartCapture&&enduranceView)')
            for w in widths:
                p.set_viewport_size(dict(width=w,height=844))
                p.wait_for_timeout(90)
                issues=p.evaluate("""()=>[...document.querySelectorAll('html,.bar,.shelf .wrap,#singleNav,.metric,.view-row,.timeline,.cases,.layout,.readings,.instrument-title')].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>[n.id||n.className,n.scrollWidth,n.clientWidth])""")
                assert not issues,(lang,w,issues)
                results.append([lang,w,p.evaluate('document.documentElement.scrollHeight')])
                if w in (1366,390):
                    p.screenshot(path=out/f'shell-{lang}-{w}.png')
                if w in (1366,390):
                    check_probe(lang)
                if w in (1366,390,320):
                    if w<=990:
                        click('#quickSettings')
                        expect(find('#settingsSheet')).to_be_visible()
                        assert find('#voltagePct').bounding_box()['y']<844
                    click('#compareDevice')
                    find('#voltagePct').press('ArrowRight')
                    assert find('#voltagePct').input_value()=='97'
                    if w<=990:
                        p.keyboard.press('Escape')
                        expect(find('#settingsSheet')).to_be_hidden()
                    expect(find('#baselineRow')).to_be_visible()
                    click('#restoreDevice')
                    assert find('#voltagePct').input_value()=='96'
                    click('#dropDevice')
                    click('#expandScope')
                    expect(find('#plotDialog #chart')).to_be_visible()
                    p.keyboard.press('Escape')
                    expect(find('.workspace #chart')).to_be_visible()
                    if w>=1210:
                        click('#groups a[href="#phaseLab"]')
                    else:
                        click('#directoryButton')
                        find('#findLab').fill('04')
                        find('#findLab').press('Enter')
                    section(4)
                    click('#sectionNext')
                    section(5)
                    assert p.url.endswith('#flips')
                    p.go_back()
                    section(4)
                    p.go_forward()
                    section(5)
                    p.go_back()
                    p.go_back()
                    section(1)
                    assert find('#voltagePct').input_value()=='96'
            print(lang,'touch probe, synchronized travel, ADC, history, desktop rail, section switching, plot, mobile settings and comparison passed',flush=True)
        assert not errors,errors
        summary=dict(htmlSha256=sha256(pagefile.read_bytes()).hexdigest(),edge=b.version,offline=True,
                     errors=errors,widths=widths,layouts=results,history=True,baseline=True,expanded=True,mobile=True,
                     touchProbe=True,linkedReadings=True)
        (out/'shell-browser.json').write_text(json.dumps(summary,indent=2)+'\n',encoding='utf8')
    except Exception:
        print(errors[:5])
        p.screenshot(path=out/'shell-debug.png')
        raise
    finally:
        b.close()
