"""Offline integration checks. Only uses a user-specified Microsoft Edge executable."""
from pathlib import Path
import sys
import json
import subprocess
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EDGE = Path(sys.argv[1]).resolve()
if EDGE.name != 'msedge.exe' or not EDGE.is_file():
    raise SystemExit('Pass the full path to msedge.exe')
start = Path(sys.argv[2]).resolve() if len(sys.argv)>2 else ROOT/'docs/index.html'
assert start.is_file()
out = ROOT/'out'
out.mkdir(exist_ok=True)
summary = json.loads(subprocess.check_output(['node','tools/run.mjs'],cwd=ROOT))
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=str(EDGE), headless=True)
    ctx = b.new_context(offline=True, viewport={'width':1440,'height':970}, reduced_motion='reduce')
    page = ctx.new_page()
    errors = []
    page.set_default_timeout(4000)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text[:200]) if m.type=='error' else None)
    page.on('request',lambda r:errors.append(r.url) if r.url.startswith(('http:', 'https:')) else None)
    loc=page.locator
    def snap(name):
        page.screenshot(path=out/(name+'.png'))
    def check():
        page.wait_for_timeout(80)
        assert not errors, errors[:3]
        bad=page.evaluate("""()=>[...document.querySelectorAll('body,.bar,.title,article,.view-row,.readings,.label,.metric,.actions,aside,.timeline,.instrument-title,#chart,.note,.scan,.switch')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.tagName,e.className,e.scrollWidth,e.clientWidth])""")
        assert not bad,(page.viewport_size,bad)
        assert loc('#model svg').count()==1 and loc('#chart svg').count()==1
    def change(name,n):
        loc('#'+name).evaluate("(e,n)=>{e.value=n;e.dispatchEvent(new Event('input',{bubbles:true}))}",n)
    def select(name):
        loc('[data-name="'+name+'"]').click()
    try:
        page.goto(start.as_uri())
        check()
        print('default',loc('#metrics').inner_text(),flush=True)
        assert f"{summary['step']['hitUs']:.2f}" in loc('#metrics').inner_text()
        assert f"{100*summary['ramp']['peakGapFraction']:.2f}" in loc('#metrics').inner_text()
        assert loc('#grid button').count()==186
        for lang in ['zh-CN','en']:
            if lang=='en':loc('#lang').click()
            assert loc('html').get_attribute('lang')==lang
            for width in [1440,1280,1100,1024,991,900,768,681,650,430,390,360,320]:
                page.set_viewport_size({'width':width,'height':970})
                page.evaluate('scrollTo(0,0)')
                check()
                if width in [1440,390,1024]:snap(f'{lang}-{width}')
                for name in ['branch','sensor','travel']:
                    select(name)
                    check()
                if width in (1440,390,320):
                    loc('#geometry summary').click()
                    check()
                    loc('#geometry summary').click()
                    for case in ['warning','damped','over','split']:
                        select(case)
                        check()
                        if width==1440 and case=='warning':snap(lang+'-warning')
            print(lang, '13 widths OK',flush=True)
        page.set_viewport_size({'width':1440,'height':970})
        loc('#lang').click()
        loc('#bars button').nth(3).click()
        assert '22 / 202' in loc('#rates').inner_text() and '14 / 170' in loc('#rates').inner_text()
        snap('grid')
        loc('#replay button').first.click()
        assert '误报' in loc('#conclusion').inner_text()
        loc('#replay button').last.click()
        assert '漏报' in loc('#conclusion').inner_text()
        change('voltagePct',98)
        change('dampingMilli',0)
        change('holdSamples',8)
        assert '阶跃 · 漏报' in loc('#conclusion').inner_text() and '斜坡 · 误报' in loc('#conclusion').inner_text()
        loc('#reset').click()
        select('step')
        change('time',1536)
        assert loc('#state').inner_text()=='触限停帧'
        select('ramp')
        assert loc('#state').inner_text()=='斜坡'
        loc('#zoom').click()
        assert float(loc('#clock').inner_text().split()[0])<=20
        loc('#play').click()
        page.wait_for_timeout(300)
        loc('#play').click()
        assert int(loc('#time').input_value())>0
        loc('#help').click()
        assert loc('#guide').is_visible()
        page.keyboard.press('Escape')
        assert not loc('#guide').is_visible()
        change('voltagePct',0)
        assert loc('#voltage').inner_text()=='0.000 V'
        loc('#grid button').first.click()
        assert loc('#voltagePct').input_value()=='80'
        loc('#reset').click()
        with tempfile.TemporaryDirectory() as temp:
            temp=Path(temp)
            for btn,name in [('export','traces.csv'),('save','settings.json'),('scanExport','grid.csv'),('tripExport','trips.csv')]:
                with page.expect_download() as info: loc('#'+btn).click()
                download=info.value
                assert download.suggested_filename=='PullInLab-'+name
                download.save_as(temp/name)
            assert (temp/'traces.csv').read_bytes()==subprocess.check_output(['node','tools/run.mjs','--csv'],cwd=ROOT)
            assert len((temp/'grid.csv').read_text().splitlines())==187
            assert (temp/'trips.csv').read_text().splitlines()[4]=='4,22,202,14,170'
            for view in ['branch','sensor']:
                select(view)
                with page.expect_download() as info: loc('#export').click()
                info.value.save_as(temp/(view+'.csv'))
                assert (temp/(view+'.csv')).read_bytes()==subprocess.check_output(['node','tools/run.mjs','--'+view],cwd=ROOT)
            select('travel')
            assert json.loads((temp/'settings.json').read_text())==summary['config']
            change('voltagePct',70)
            loc('#file').set_input_files(temp/'settings.json')
            loc('#feedback').get_by_text('已载入',exact=False).wait_for()
            assert loc('#voltagePct').input_value()=='96'
            (temp/'bad.json').write_text('{"voltagepct":10}')
            loc('#file').set_input_files(temp/'bad.json')
            loc('#feedback').get_by_text('参数无效',exact=False).wait_for()
            assert loc('#voltagePct').input_value()=='96'
        check()
        print('offline, exports, settings, chart and time controls passed')
    except Exception:
        print('browser errors:',errors[:4],flush=True)
        snap('error')
        raise
    finally:
        b.close()
