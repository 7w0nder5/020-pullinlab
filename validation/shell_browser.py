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
            print(lang,'history, desktop rail, section switching, plot, mobile settings and comparison passed',flush=True)
        assert not errors,errors
        summary=dict(htmlSha256=sha256(pagefile.read_bytes()).hexdigest(),edge=b.version,offline=True,
                     errors=errors,widths=widths,layouts=results,history=True,baseline=True,expanded=True,mobile=True)
        (out/'shell-browser.json').write_text(json.dumps(summary,indent=2)+'\n',encoding='utf8')
    except Exception:
        print(errors[:5])
        p.screenshot(path=out/'shell-debug.png')
        raise
    finally:
        b.close()
