"""Offline integration checks. Only uses a user-specified Microsoft Edge executable."""
from pathlib import Path
import sys
from hashlib import sha256
import json
import subprocess
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.stdout.reconfigure(encoding='utf-8')
WIDTHS = [1440,1280,1100,1024,991,900,768,681,650,430,390,360,320]
LANGUAGES = ['zh-CN','en']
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
        bad=page.evaluate("""()=>[...document.querySelectorAll('body,.bar,.title,article,.view-row,.readings,.label,.metric,.actions,aside,.timeline,.instrument-title,#chart,.note,.scan,.switch,.phase-controls,#phaseCells,.phase-scope,#flipStats,#flipRows')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.tagName,e.className,e.scrollWidth,e.clientWidth])""")
        assert not bad,(page.viewport_size,bad)
        assert loc('#model svg').count()==1 and loc('#chart svg').count()==1
    def change(name,n):
        loc('#'+name).evaluate("(e,n)=>{e.value=n;e.dispatchEvent(new Event('input',{bubbles:true}))}",n)
    def select(name):
        loc('main .layout [data-name="'+name+'"],#presets [data-name="'+name+'"]').click()
    def verify_sections():
        # Navigate by real controls and read the visible elements, independent of project state.
        ids=['experiment']+loc('main > section.scan').evaluate_all('nodes=>nodes.map(n=>n.id)')
        assert len(ids)==46
        def active(index):
            actual=page.evaluate("""()=>[...document.querySelectorAll('main > .layout,main > section.scan')]
                .filter(e=>e.getClientRects().length).map(e=>e.id || 'experiment')""")
            assert actual==[ids[index]],(actual,index)
            assert loc('#sectionIndex b').inner_text()==f'{index+1:02} / {len(ids)}'
            assert loc('#sectionBack').is_disabled()==(index==0)
            assert loc('#sectionNext').is_disabled()==(index==len(ids)-1)
            assert loc('#export').is_visible()==(index==0)
            assert page.evaluate("()=>document.body.scrollWidth<=innerWidth && document.querySelector('#singleNav').scrollWidth<=document.querySelector('#singleNav').clientWidth+1")
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':820})
            page.goto(start.as_uri()+'#experiment')
            page.reload()
            if lang=='en':loc('#lang').click()
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            active(0)
            for index in range(1,len(ids)):
                loc('#sectionNext').click()
                active(index)
            snap(f'{lang}-focus-{width}')
            for index in reversed(range(len(ids)-1)):
                page.keyboard.press('Shift+PageUp')
                active(index)
            page.keyboard.press('Shift+PageDown')
            active(1)
            loc('#grid button').first.click()
            active(0)
            assert loc('#voltagePct' if width>990 else '#quickSettings').evaluate('e=>e===document.activeElement')
            page.keyboard.press('/')
            if loc('#directory').is_hidden():loc('#searchRail' if width>=1210 else '#directoryButton').click()
            selectors=loc('#labTopics button')
            assert selectors.count()==6
            groups=[]
            for i in range(1,6):
                selectors.nth(i).click()
                groups.extend(loc('#labResults b').evaluate_all('nodes=>nodes.map(n=>Number(n.textContent.slice(0,2)))'))
            assert sorted(groups)==list(range(1,len(ids)+1))
            loc('#findLab').fill('ADC')
            assert loc('#labResults button').count()==0
            loc('#findLab').fill('RTL')
            assert loc('#labResults button').count()==1
            loc('#findLab').press('Enter')
            active(19)
            loc('#sectionBack').click()
            active(18)
            loc('#projectButton').click()
            loc('#pinInProject').click()
            assert loc('#pinBoard>div').count()==1
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            active(18)
            assert loc('#pinCount').inner_text()=='1'
            loc('#projectButton').click()
            loc('#pinBoard>div').first.locator('button').first.click()
            active(3)
            assert loc('#phaseIndex').evaluate('e=>e===document.activeElement')
            old=page.evaluate('snapshotProject()')
            del old['single']
            del old['lesson']
            del old['supply']
            del old['recovery']
            del old['link']
            del old['fault']
            del old['meter']
            del old['loading']
            del old['dual']
            del old['decoder']
            del old['burst']
            del old['envelope']
            del old['tube']
            del old['observer']
            del old['diagnosis']
            del old['endurance']
            del old['spectrum']
            del old['ring']
            del old['barrier']
            del old['robust']
            del old['guard']
            del old['fold']
            del old['pulse']
            del old['port']
            del old['packed']
            del old['gate']
            del old['duration']
            del old['ratio']
            old['format']='PullInLab/13'
            loc('#file').set_input_files(dict(name='legacy.json',mimeType='application/json',buffer=json.dumps(old).encode()))
            loc('#singleNav').wait_for(state='hidden')
            assert loc('main > section.scan:visible').count()==len(ids)-1
            check()
        print('Focus navigation, all themes, replay links and old project files passed',flush=True)
    def verify_lessons():
        import csv
        import io
        readings=list(csv.DictReader(io.StringIO(subprocess.check_output(
            ['node','tools/lessons.mjs','--csv'],cwd=ROOT,encoding='utf-8'))))
        assert len(readings)==230
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':910})
            page.goto(start.as_uri()+'#experiment')
            page.reload()
            page.wait_for_function('()=>Boolean(atlasArchive&&uartCapture)')
            if lang=='en':loc('#lang').click()
            change('voltagePct',88)
            if loc('#pin').is_visible():
                loc('#pin').click()
            else:
                loc('#projectButton').click()
                loc('#pinInProject').click()
                page.keyboard.press('Escape')
            before=page.evaluate('snapshotProject()')
            loc('#searchRail' if width>=1210 else '#directoryButton').click()
            loc('#lessonList').click()
            assert loc('#labResults button').count()==len(readings)
            loc('#labTopics [data-topic="digital"]').click()
            digital=page.evaluate('LAB_TOPICS.digital')
            wanted=[r['id'] for r in readings if r['section'] in digital]
            actual=[s.split(' · ',1)[0] for s in loc('#labResults button b').all_text_contents()]
            assert wanted and actual==wanted,(actual,wanted)
            loc('#labTopics [data-topic="all"]').click()
            loc('#findLab').fill('01A')
            loc('#findLab').press('Enter')
            for i,row in enumerate(readings):
                if i:loc('#lessonAdvance').click()
                code=row['id']
                assert loc('#lessonTag').inner_text().startswith(code+' '),code
                assert loc('#'+row['section']).is_visible(),code
                assert page.evaluate("""id=>{
                    const p=snapshotProject(),item=lessonById(id)
                    const target=lessonProject(lessonOrigin,id,PAIR_DATA)
                    return p.lesson===id && p.section===item.section && p.single &&
                      Object.keys(item.setup).every(k=>JSON.stringify(p[k])===JSON.stringify(target[k]))
                }""",code),code
                loc('#lessonGuess').fill(row['reading'])
                loc('#lessonGuess').press('Enter')
                assert loc('#lessonAnswer .matched').is_visible(),(code,loc('#lessonAnswer').inner_text())
                assert row['reading'] in loc('#lessonAnswer b').inner_text()
                assert page.evaluate("()=>document.body.scrollWidth<=innerWidth"),(code,width)
                if code=='04C':
                    loc('#notice').wait_for(state='hidden')
                    loc('#lessonGuess').blur()
                    snap(f'{lang}-exercise-{width}')
                    change('phaseIndex',9)
                    assert loc('#lessonAnswer .matched').count()==0
                    loc('#lessonCheck').click()
                    assert ('无此事件' if lang=='zh-CN' else 'No such event') in loc('#lessonAnswer').inner_text()
                    loc('#lessonReset').click()
                    assert loc('#phaseIndex').input_value()=='17'
                    loc('#lessonGuess').fill('0')
                    loc('#lessonCheck').click()
                    assert loc('#lessonAnswer .matched').count()==0
                    assert '4.18 ns' in loc('#lessonAnswer').inner_text()
                    loc('#sectionNext').click()
                    loc('#lessonReturn').click()
                    assert loc('#phaseLab').is_visible()
            assert loc('#lessonAdvance').is_hidden()
            loc('#lessonUndo').click()
            assert page.evaluate('snapshotProject()')==before
            loc('#searchRail' if width>=1210 else '#directoryButton').click()
            loc('#lessonList').click()
            loc('#findLab').fill('04C')
            loc('#findLab').press('Enter')
            change('phaseIndex',10)
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            assert loc('#lessonUndo').is_hidden()
            assert loc('#phaseIndex').input_value()=='10'
            loc('#lessonCheck').click()
            assert '140.90 ns' in loc('#lessonAnswer').inner_text()
            loc('#lessonExit').click()
            assert loc('#lessonBox').is_hidden() and loc('#phaseIndex').input_value()=='10'
            check()
            print(lang,'exercise traversal and restoration passed',flush=True)
        return len(readings)
    def verify_supply():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1200})
            url=start.as_uri()+'?lang='+lang+'#supply'
            page.goto(url)
            page.wait_for_function('()=>Boolean(atlasArchive&&uartCapture&&supplyResult)')
            page.wait_for_timeout(120)
            assert page.evaluate('currentSection')=='supply'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            loc('#supplyExamples [data-example="residual"]').click()
            assert '7.1842' in loc('#supplyMetrics').inner_text()
            assert loc('#supplyCursor').input_value()=='352'
            assert '0.5067 m/s' in loc('#supplyBreak').inner_text()
            loc('#supplyTrip').click()
            assert loc('#supplyCursor').input_value()=='320'
            loc('#supplyCut').click()
            assert '755.200 fC' in loc('#supplyRead').inner_text()
            with tempfile.TemporaryDirectory() as folder:
                with page.expect_download() as info:loc('#supplyExport').click()
                target=Path(folder)/'supply.csv'
                info.value.save_as(target)
                assert target.read_bytes()==subprocess.check_output(
                    ['node','tools/supply.mjs','--case','residual','--csv'],cwd=ROOT)
            loc('#supplyMatrix button').first.press('ArrowRight')
            assert loc('#supplySource').input_value()=='8'
            assert '73.22%' in loc('#supplyMatrix button[aria-pressed="true"]').inner_text()
            assert '0.3019 m/s' in loc('#supplyBreak').inner_text()
            loc('#supplyMatrix button[aria-pressed="true"]').blur()
            page.evaluate('scrollTo(0,0)')
            check()
            snap(f'{lang}-supply-{width}')
            loc('#supplyZoom').click()
            loc('#supplyCursor').press('End')
            assert loc('#supplyCursor').input_value()=='6144'
            loc('#supplyExamples [data-example="returnFlow"]').click()
            loc('#supplyReverse').click()
            assert loc('#supplyCursor').input_value()=='637'
            assert '-11.330 nA' in loc('#supplyRead').inner_text()
            assert loc('#supplyCut').is_disabled()
            loc('#supplyDrain').select_option('4')
            loc('#supplyShunt').select_option('100')
            loc('#supplyRule').select_option('1')
            loc('#supplyLag').select_option('0')
            loc('#supplyPhase').select_option('31')
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            assert loc('#supply').is_visible()
            assert page.evaluate('snapshotProject().supply')==dict(
                sourceTicks=32,drainTicks=4,shuntPct=100,rule=1,delay=0,phase=31)
            assert loc('#supplyPhase').input_value()=='31'
            check()
            print(lang,'supply clock, current, project and CSV passed',flush=True)
    def verify_recovery():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1200})
            page.goto(start.as_uri()+'?lang='+lang+'#recovery')
            page.wait_for_function('()=>Boolean(atlasArchive&&uartCapture&&recoveryPoint)')
            page.wait_for_timeout(120)
            assert page.evaluate('currentSection')=='recovery'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            loc('#recoveryExamples [data-example="safe"]').click()
            assert loc('#recoveryStats b').all_text_contents()==['0–42','0–25','25 / 32','0 / 32']
            assert '7.1289 µs' in loc('#recoveryDetail').inner_text()
            assert '43–75' in loc('#recoveryRanges').inner_text()
            assert loc('#recoveryMethods b').all_text_contents()==['307','56','33','0']
            loc('#recoveryExamples [data-example="safe"]').blur()
            page.evaluate('scrollTo(0,0)')
            check()
            snap(f'{lang}-recovery-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for option in ('cuts','policies'):
                    with page.expect_download() as info:loc('#recovery'+option.title()).click()
                    target=Path(folder)/(option+'.csv')
                    info.value.save_as(target)
                    assert target.read_bytes()==subprocess.check_output(
                        ['node','tools/recovery.mjs','--case','safe','--'+option],cwd=ROOT)
            loc('#recoveryAll').click()
            loc('#recoveryWorst').click()
            assert loc('#recoveryPhase').input_value()=='17'
            assert loc('#recoveryDelay').input_value()=='25'
            assert loc('#recoveryReplay').is_disabled()
            assert loc('#recoveryStats b').nth(2).inner_text()=='32 / 32'
            loc('#recoveryDelay').press('ArrowRight')
            assert loc('#recoveryStats b').nth(2).inner_text()=='31 / 32'
            assert '363' in loc('#recoveryDetail').inner_text()
            loc('#recoveryZoom').click()
            assert '511' in loc('#recoveryMap').text_content()
            loc('#recoveryZoom').click()
            loc('#recoveryMap').click(position=dict(x=26+(loc('#recoveryMap').bounding_box()['width']-38)*32.5/128,y=12))
            assert loc('#recoveryDelay').input_value()=='32'
            assert loc('#recoveryPhase').input_value()=='0'
            loc('#recoveryReplay').click()
            assert loc('#supplyCursor').input_value()=='352'
            loc('#supplySource').select_option('4')
            loc('#toRecovery').click()
            assert loc('#recoveryStats b').all_text_contents()==['0–12','0–9','9 / 32','0 / 32']
            assert '7.1842' in loc('#recoveryDetail').inner_text()
            loc('#recoveryRule').select_option('1')
            assert loc('#recoveryHere').is_disabled() and loc('#recoveryAll').is_disabled()
            loc('#recoveryExamples [data-example="slow"]').click()
            assert loc('#recoveryStats b').nth(1).inner_text()=='0–290'
            assert page.evaluate('recoveryPoint.action')=='pending'
            loc('#recoveryDelay').press('End')
            loc('#recoveryShunt').select_option('100')
            loc('#recoveryDrain').select_option('128')
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            assert loc('#recovery').is_visible()
            assert page.evaluate('snapshotProject().recovery')==dict(rule=3,phase=30,delay=511)
            assert loc('#recoveryDrain').input_value()=='128' and loc('#recoveryShunt').input_value()=='100'
            check()
            print(lang,'switch map, budgets, replay and both CSV files passed',flush=True)
    def verify_link():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1150})
            page.goto(start.as_uri()+'?lang='+lang+'#linkLab')
            page.wait_for_function('()=>Boolean(atlasArchive&&uartCapture&&linkResult)')
            page.wait_for_timeout(120)
            assert page.evaluate('currentSection')=='linkLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            assert loc('#linkSummary b').all_text_contents()==['81,928','81,928','1','0','5,120','1']
            assert loc('#linkStages b').all_text_contents()==['2778','2886','2887']
            loc('#linkBefore').click()
            assert loc('#linkPulse').input_value()=='7'
            assert loc('#linkStages b').last.inner_text()=='966'
            loc('#linkToUart').click()
            assert loc('#uartByte').input_value()=='7'
            loc('#uartLimit').click()
            loc('#uartLink').click()
            assert loc('#linkPulse').input_value()=='129'
            loc('#linkToUart').click()
            assert loc('#uartPpm').input_value()=='-43750'
            loc('#uartLink').click()
            loc('#linkSlider').press('End')
            assert loc('#linkMarks button').last.get_attribute('aria-pressed')=='true'
            assert loc('#linkPulse').input_value()=='81927'
            assert '23248' in loc('#linkFields').inner_text()
            assert loc('#linkNext').is_disabled() and loc('#linkAfter').is_disabled()
            def scenario(name):
                loc(f'#linkScenarios [data-scenario="{name}"]').click()
            scenario('bad_stop')
            assert loc('#linkRead dd').all_text_contents()[:2]==['8 → 8','8']
            assert loc('#linkStages b').all_text_contents()==['993','1101','1102']
            assert loc('#linkPlot circle').count()==20
            assert loc('#linkToUart').is_hidden()
            loc('#linkScenarios [aria-pressed=true]').blur()
            page.evaluate('scrollTo(0,0)')
            check()
            snap(f'{lang}-link-{width}')
            loc('#linkAfter').click()
            assert loc('#linkPulse').input_value()=='31'
            loc('#linkAfter').click()
            assert 'ID 9' in loc('#linkFields').inner_text()
            scenario('dropped_byte')
            assert loc('#linkRead dd').all_text_contents()[:2]==['23 → 24','23']
            assert 'E4' in loc('#linkVerdict').inner_text()
            with tempfile.TemporaryDirectory() as folder:
                with page.expect_download() as info:loc('#linkExport').click()
                target=Path(folder)/'link.csv'
                info.value.save_as(target)
                assert target.read_bytes()==subprocess.check_output(
                    ['node','tools/link.mjs','--scenario','dropped_byte','--csv'],cwd=ROOT)
            scenario('header_interference')
            assert '0x58' in loc('#linkByte').inner_text()
            loc('#linkMarks button').nth(1).click()
            assert loc('#linkPulse').input_value()=='15'
            scenario('clean')
            assert loc('#linkStages b').last.inner_text()=='2902'
            scenario('false_start')
            assert loc('#linkPlot circle').count()==2
            assert loc('#linkStages b').all_text_contents()==['33','33','34']
            loc('#linkPulse').fill('8')
            loc('#linkPulse').press('Enter')
            assert loc('#linkStages b').last.inner_text()=='997'
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&linkResult)')
            assert loc('#linkLab').is_visible()
            assert page.evaluate('snapshotProject().link')==dict(scenario='false_start',pulse=8)
            assert loc('#linkStages b').last.inner_text()=='997'
            check()
            print(lang,'link pulse, UART comparison, recovery and CSV passed',flush=True)
        delayed=ctx.new_page()
        try:
            delayed.add_init_script("""(()=>{
              let release
              const gate=new Promise(resolve=>{release=resolve})
              window.resumeInflate=release
              const load=Response.prototype.arrayBuffer
              Response.prototype.arrayBuffer=async function(){await gate;return load.call(this)}
            })()""")
            delayed.goto(start.as_uri()+'#linkLab')
            delayed.locator('#singleToggle').click()
            assert delayed.evaluate('pendingLinkJump')
            delayed.keyboard.press('Alt+2')
            delayed.evaluate('resumeInflate()')
            delayed.wait_for_function('()=>Boolean(uartCapture&&atlasArchive)')
            assert delayed.evaluate("()=>currentSection==='sweep'&&!pendingLinkJump")
        finally:
            delayed.close()
    def verify_faults():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1240})
            page.goto(start.as_uri()+'?lang='+lang+'#faultLab')
            page.wait_for_function('()=>Boolean(atlasArchive&&uartCapture&&faultTable)')
            page.wait_for_timeout(120)
            assert page.evaluate('currentSection')=='faultLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            assert loc('#faultMap button').count()==128
            assert loc('#faultMap .fault-pass').count()==8
            assert loc('#faultMap button[aria-pressed=true]').inner_text()=='4820'
            assert loc('#faultMetrics dd').all_text_contents()==['10 / 10','1','2','9','—']
            assert '0x0F → 0x0E' in loc('#faultChange').inner_text()
            loc('#singleToggle').blur()
            check()
            snap(f'{lang}-faults-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('faultExport',[]),('faultGridExport',['--grid'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/(control+'.csv')
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(
                        ['node','tools/faults.mjs',*args,'--csv'],cwd=ROOT)
            loc('#faultRepeat').check()
            assert loc('#faultMetrics dd').all_text_contents()==['10 / 10','—','0','0','—']
            assert loc('#faultGroup .fault-edited').count()==10
            loc('#faultRepeat').uncheck()
            loc('#faultGroup button').first.press('End')
            assert loc('#faultFrame').input_value()=='9'
            assert loc('#faultMetrics dd').all_text_contents()==['10 / 10','9','2','1','—']
            loc('#faultReference').click()
            assert loc('#linkPulse').input_value()=='167'
            loc('#linkToFault').click()
            assert loc('#faultFrame').input_value()=='9' and '0x0F → 0x0E' in loc('#faultChange').inner_text()
            loc('#faultExamples [data-example="2"]').click()
            assert 'E4' in loc('#faultVerdict').inner_text()
            assert loc('#faultMetrics dd').last.inner_text()=='23'
            loc('#faultNext').click()
            assert loc('#faultFrame').input_value()=='420'
            loc('#faultMap button[aria-pressed=true]').press('ArrowRight')
            assert loc('#faultMap button[aria-pressed=true]').get_attribute('data-position')=='96'
            assert loc('#faultMap button[aria-pressed=true]').evaluate('e=>e===document.activeElement')
            loc('#faultExamples [data-example="3"]').click()
            assert 'E5' in loc('#faultVerdict').inner_text()
            assert loc('#faultNext').is_disabled()
            loc('#faultMap button').first.click()
            loc('#faultFrame').fill('5119')
            loc('#faultFrame').press('Enter')
            loc('#faultRepeat').check()
            assert loc('#faultMetrics dd').first.inner_text()=='1 / 10'
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&faultTable)')
            assert loc('#faultLab').is_visible()
            assert page.evaluate('snapshotProject().fault')==dict(frame=5119,offset=0,bit=7,repeat=True)
            assert loc('#faultMetrics dd').last.inner_text()=='81783'
            check()
            print(lang,'bit map, ten-record comparison, keyboard and both exports passed',flush=True)
    def verify_meter():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1100})
            page.goto(start.as_uri()+'?lang='+lang+'#meterLab')
            page.wait_for_function("()=>Boolean(atlasArchive&&uartCapture&&el('meterResult').textContent)")
            page.wait_for_timeout(120)
            assert page.evaluate('currentSection')=='meterLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            assert loc('#meterRanges button').count()==2
            assert loc('#meterStats dd').all_text_contents()==['0.519665','1142.815 → 968.899','119  (1024–1142)']
            assert '0.299868  /  0.668830' in loc('#meterCenters').text_content()
            loc('#singleToggle').blur()
            check()
            snap(f'{lang}-meter-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('meterSweep',[]),('meterBins',['--bins'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/(control+'.csv')
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(
                        ['node','tools/meter.mjs',*args,'--csv'],cwd=ROOT)
            loc('#meterRanges button').last.click()
            assert loc('#meterPosition').input_value()=='669'
            assert loc('#meterCode').input_value()=='1109'
            loc('#meterPresets button').nth(1).click()
            assert loc('#meterCode').input_value()=='993'
            assert loc('#meterRanges button').count()==1
            loc('#meterPresets button').nth(5).click()
            assert loc('#meterRanges button').count()==0
            loc('#meterAuto').click()
            assert loc('#meterRanges button').count()==2
            loc('#meter-biasPct').select_option('40')
            assert '55.4038 fJ' in loc('#meterHeat').inner_text()
            loc('#meterCode').fill('1143')
            loc('#meterCode').press('Enter')
            loc('#meterPosition').press('End')
            assert loc('#meterCode').input_value()=='1143'
            assert loc('#meterRanges button').count()==1
            assert '[0.502191, 0.536506]' in loc('#meterRanges button').inner_text()
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive)')
            assert loc('#meterLab').is_visible()
            assert page.evaluate('snapshotProject().meter')==dict(trackTicks=8,senseTicks=4,holdRatio=4,
                parasiticPct=25,areaPct=25,biasPct=40,positionMilli=800,code=1143)
            assert loc('#meterRanges button').count()==1
            check()
            print(lang,'meter inverse, source energy, exports, lock and replay passed',flush=True)
    def verify_loading():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1170})
            page.goto(start.as_uri()+'?lang='+lang+'#loadingLab')
            page.wait_for_function('()=>Boolean(atlasArchive&&uartCapture&&loadingResult)')
            page.wait_for_timeout(120)
            assert page.evaluate('currentSection')=='loadingLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(key):
                loc('#loadingCases [data-example="'+key+'"]').click()
            example('induced')
            assert loc('#loadingStats dd').nth(1).inner_text()=='80.000% / 11.2231 µs'
            assert loc('#loadingCodes b').all_text_contents()==['1771','1841','-70']
            assert loc('#loadingPlot polyline').count()==2
            loc('#loadingCases button').first.blur()
            check()
            snap(f'{lang}-loading-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('loadingExport',[]),('loadingEnergy',['--energy'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/(control+'.csv')
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(
                        ['node','tools/loading.mjs','--case','induced',*args,'--csv'],cwd=ROOT)
            loc('#loadingZoom').click()
            assert page.evaluate('loadingLimit')==6144
            loc('#loadingCursor').press('Home')
            assert loc('#loadingNumber').inner_text()=='0'
            loc('#loadingWorst').click()
            assert loc('#loadingNumber').inner_text()=='17'
            loc('#loadingInspect').click()
            assert loc('#meterPosition').input_value()=='717'
            assert loc('#meterCode').input_value()=='1771'
            loc('#meterLoading').click()
            assert loc('#loadingCodes b').last.inner_text()=='-70'
            example('probe')
            assert '2.4659 pJ' in loc('#loadingEnd').inner_text()
            assert loc('#loadingStats dd').last.inner_text()=='16 / 16'
            example('partial')
            assert loc('#loadingStats dd').last.inner_text()=='44 / 191'
            example('rebound')
            assert loc('#loadingCodes b').all_text_contents()==['1129','1128','+1']
            loc('#loadingPhase').select_option('19')
            loc('#loadingBias').select_option('30')
            loc('#loadingTrack').select_option('7')
            loc('#loadingCursor').press('Home')
            loc('#loadingCursor').press('ArrowRight')
            assert '#1 ' in loc('#loadingWhen').inner_text()
            assert '58 ' in loc('#loadingWhen').inner_text()
            before=loc('#loadingCodes b').all_text_contents()
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&loadingResult)')
            assert loc('#loadingLab').is_visible()
            assert page.evaluate('snapshotProject().loading')==dict(phase=19,reading=1)
            assert loc('#loadingCodes b').all_text_contents()==before
            check()
            print(lang,'probe loading, partial windows, cross-section replay and CSV passed',flush=True)
    def verify_dual():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1060})
            page.goto(start.as_uri()+'?lang='+lang+'#dualLab')
            page.wait_for_function('()=>Boolean(atlasArchive&&uartCapture&&dualView)')
            page.wait_for_timeout(120)
            assert page.evaluate('currentSection')=='dualLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            assert loc('#dualPlan option').count()==256
            assert loc('#dualPlot rect').count()==31
            assert loc('#dualPlot circle').count()==226
            assert loc('#dualPulses .charge').count()==10 and loc('#dualPulses .reset').count()==2
            assert '993 / 1109' in loc('#dualObservation').inner_text()
            assert loc('#dualRanges span').first.inner_text()=='[0.2938756, 0.3059303)'
            assert '9.79204 nm' in loc('#dualBestPair').inner_text()
            loc('#singleToggle').blur()
            check()
            snap(f'{lang}-dual-{width}')
            with tempfile.TemporaryDirectory() as folder:
                with page.expect_download() as info:loc('#dualExport').click()
                path=Path(folder)/'dual.csv'
                info.value.save_as(path)
                assert path.read_bytes()==subprocess.check_output(['node','tools/dual.mjs','--csv'],cwd=ROOT)
            loc('#dualBestPair').click()
            assert loc('#dualPlan').input_value()=='59'
            loc('#dualWorst').click()
            assert '1023 / 1026' in loc('#dualObservation').inner_text()
            assert loc('#dualMetrics dd').first.inner_text()==loc('#dualMetrics dd').nth(2).inner_text()
            loc('#dualBudget').select_option('2')
            assert loc('#dualPlan option').count()==1 and loc('#dualBestPair').is_disabled()
            loc('#dualExamples button').first.click()
            assert loc('#dualRanges span').count()==2
            loc('#dualExamples button').nth(1).click()
            assert loc('#dualRanges span').count()==1
            loc('#dualExamples button').last.click()
            assert '16.1852 nm' in loc('#dualBestSingle').inner_text()
            assert '16.5804 nm' in loc('#dualBestPair').inner_text()
            loc('#dualExamples button').nth(2).click()
            loc('#dualTolerance').select_option('2')
            loc('#dualOffsetA').select_option('-2')
            loc('#dualOffsetB').select_option('2')
            loc('#dualU').press('ArrowRight')
            assert loc('#dualPosition').inner_text()=='0.301'
            before=loc('#dualRanges span').all_text_contents()
            loc('#dualCircuit').click()
            assert loc('#meterPosition').input_value()=='301'
            loc('#sectionNext').click()
            loc('#sectionNext').click()
            assert loc('#dualRanges span').all_text_contents()==before
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&dualView)')
            assert loc('#dualLab').is_visible()
            assert page.evaluate('snapshotProject().dual')==dict(firstTicks=2,secondTicks=8,tolerance=2,
                budget=32,firstOffset=-2,secondOffset=2,focus='sample')
            assert loc('#dualRanges span').all_text_contents()==before
            check()
            print(lang,'pulse budget, error bounds, worst observation, replay and CSV passed',flush=True)
    def verify_routes():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1090})
            page.goto(start.as_uri()+'?lang='+lang+'#experiment')
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&enduranceView)')
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            change('voltagePct',92)
            before=page.evaluate('snapshotProject()')
            def routes():
                loc('#help').click()
                assert loc('#copy').is_visible() and loc('#routeMap').is_hidden()
                loc('#guideRoutes').click()
                assert loc('#routeMap').is_visible() and loc('#copy').is_hidden()
            routes()
            assert loc('#routeChoice option').count()==8
            visited=[]
            for i in range(8):
                loc('#routeChoice').select_option(str(i))
                assert page.evaluate("el('guide').scrollWidth<=el('guide').clientWidth")
                visited+=loc('#routeItems [data-section]').evaluate_all('nodes=>nodes.map(n=>n.dataset.section)')
                assert loc('#routeProgress').get_attribute('value')=='0'
            assert sorted(visited)==sorted(page.evaluate('SECTIONS'))
            loc('#routeItems [data-section=ratioLab]').click()
            assert page.evaluate('currentSection')=='ratioLab'
            assert page.evaluate('snapshotProject()')=={**before,'section':'ratioLab'}
            routes()
            assert loc('#routeChoice').input_value()=='7'
            loc('#routeItems [data-exercise="46A"]').click()
            assert page.evaluate('lessonId')=='46A'
            loc('#lessonCheck').click()
            routes()
            assert loc('#routeProgress').get_attribute('value')=='1'
            assert loc('#routeItems [data-exercise="46B"]').is_visible()
            assert '39A' in loc('#routeResume').inner_text()
            check()
            snap(f'{lang}-routes-{width}')
            loc('#routeResume').click()
            assert page.evaluate('lessonId')=='39A'
            loc('#lessonUndo').click()
            assert page.evaluate('snapshotProject()')=={**before,'section':'ratioLab'}
            routes()
            loc('#guideModel').click()
            assert loc('#copy').is_visible()
            page.keyboard.press('Escape')
            assert loc('#guide').is_hidden()
            check()
            print(lang,'route coverage, notebook progress and project restoration passed',flush=True)
    def verify_notebook():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1280})
            page.goto(start.as_uri()+'?lang='+lang+'#experiment')
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive)')
            before=page.evaluate('snapshotProject()')
            loc('#projectButton').click()
            loc('#bookInProject').click()
            assert loc('#bookSave').is_disabled() and loc('#bookProgress').get_attribute('value')=='0'
            loc('#bookResume').click()
            assert loc('#lessonTag').inner_text().startswith('01A')
            loc('#lessonCheck').click()
            page.evaluate("startLesson('04C')")
            loc('#lessonGuess').fill('0')
            loc('#lessonCheck').click()
            page.evaluate("startLesson('46B')")
            loc('#lessonGuess').fill('41')
            loc('#lessonCheck').click()
            page.evaluate("startLesson('04C')")
            change('phaseIndex',9)
            loc('#lessonCheck').click()
            page.evaluate("startLesson('45B')")
            loc('#lessonGuess').fill('128')
            loc('#lessonCheck').click()
            loc('#bookInLesson').click()
            assert loc('#bookList button').count()==4
            assert page.evaluate('bookStats(bookRows).count')==dict(all=4,matched=1,different=1,blank=1,missing=1)
            assert page.evaluate("()=>document.body.scrollWidth<=innerWidth&&el('notebook').scrollWidth<=el('notebook').clientWidth")
            snap(f'{lang}-notebook-{width}')
            loc('#bookFilters [data-result=different]').click()
            assert loc('#bookList button').count()==1
            assert loc('#bookList button').get_attribute('data-lesson')=='45B'
            with tempfile.TemporaryDirectory() as folder:
                files=[]
                for control in ['bookSave','bookExport']:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/info.value.suggested_filename
                    info.value.save_as(path)
                    files.append(path)
                record,csv_path=files
                assert csv_path.read_bytes()==subprocess.check_output(['node','tools/notebook.mjs',str(record),'--csv'],cwd=ROOT)
                loc('#bookList button').click()
                assert loc('#lessonGuess').input_value()=='128'
                loc('#lessonGuess').fill('127')
                loc('#lessonCheck').click()
                loc('#bookInLesson').click()
                assert page.evaluate('bookStats(bookRows).count.matched')==2
                wrong=json.loads(record.read_bytes())
                wrong['entries'][-1]['reading']+=1
                tampered=Path(folder)/'changed.json'
                tampered.write_text(json.dumps(wrong),encoding='utf8')
                loc('#bookFile').set_input_files(tampered)
                page.wait_for_function("()=>!bookBusy&&el('bookStatus').textContent.length>0")
                assert page.evaluate('bookStats(bookRows).count.matched')==2 and loc('#bookUndo').is_hidden()
                loc('#bookFile').set_input_files(record)
                loc('#bookUndo').wait_for(state='visible')
                assert page.evaluate('bookStats(bookRows).count.matched')==1
                loc('#bookUndo').click()
                assert page.evaluate('bookStats(bookRows).count.matched')==2
                loc('#bookList [data-lesson="04C"]').click()
                assert loc('#phaseIndex').input_value()=='9'
                loc('#lessonUndo').click()
                assert page.evaluate('snapshotProject()')==before
                page.reload()
                page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive)')
                loc('#projectButton').click()
                loc('#bookInProject').click()
                assert loc('#bookSave').is_disabled()
                loc('#bookFile').set_input_files(record)
                loc('#bookUndo').wait_for(state='visible')
                assert loc('#bookList button').count()==4
                loc('#bookList [data-lesson="46B"]').click()
                assert loc('#ratioLab').is_visible() and loc('#lessonGuess').input_value()=='41'
            check()
            print(lang,'notebook merge, rollback, CSV, CLI, tamper rejection and exact replay passed',flush=True)
    def verify_ratio():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1280})
            page.goto(start.as_uri()+'?lang='+lang+'#ratioLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&ratioView)')
            page.wait_for_timeout(220)
            assert page.evaluate('currentSection')=='ratioLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#ratioExamples [data-example="{name}"]').click()
            def bit(i):
                return loc(f'#ratioBits [data-bit="{i}"]')
            example('first')
            assert page.evaluate('ratioView.at.margin')==7230
            assert loc('#ratioBits button').count()==48
            loc('#ratioGate').click()
            assert loc('#gateLab').is_visible() and page.evaluate('gateView.plan.high')==0
            page.evaluate("jumpLab('ratioLab')")
            example('excess')
            assert page.evaluate('ratioView.at.margin')==-41
            example('seven')
            assert page.evaluate('ratioView.at.syndrome')==32
            bit(33).focus()
            bit(33).press('Space')
            assert bit(33).get_attribute('aria-pressed')=='true'
            assert page.evaluate('ratioView.extra&&ratioView.at.syndrome===0')
            loc('#ratioRead').click()
            loc('#ratioCursor').press('ArrowRight')
            assert page.evaluate('ratioView.at.bit')==13
            loc('#ratioDigitEnd').click()
            assert page.evaluate('ratioView.at.status')==0
            loc('#ratioDone').click()
            assert page.evaluate('ratioView.at.status')==1
            loc('#ratioClear').click()
            assert page.evaluate('ratioView.at.status')==2 and loc('#ratioClear').is_disabled()
            example('page')
            assert page.evaluate('ratioView.at.status')==3
            loc('#ratioSync').click()
            assert loc('#ratioLoaded').input_value()=='58' and page.evaluate('ratioView.at.status')==1
            example('cross')
            assert page.evaluate('ratioView.extra&&ratioView.address===0')
            loc('#ratioClear').click()
            assert loc('#ratioLoaded').input_value()=='60' and page.evaluate('ratioView.at.status')==2
            for i,verdict in [(14,2),(15,1)]:
                loc('#ratioFrame').fill(str(i))
                loc('#ratioLoad').click()
                assert page.evaluate('ratioView.at.status')==verdict
            assert page.evaluate('ratioView.extra&&ratioView.at.margin===0')
            check()
            page.evaluate('window.scrollTo(0,0)')
            page.wait_for_timeout(220)
            snap(f'{lang}-ratio-{width}')
            with tempfile.TemporaryDirectory() as folder:
                with page.expect_download() as info:loc('#ratioExport').click()
                path=Path(folder)/info.value.suggested_filename
                info.value.save_as(path)
                assert path.read_bytes()==subprocess.check_output(['node','tools/ratio.mjs','--frame','15','--csv'],cwd=ROOT)
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&ratioView)')
            assert loc('#ratioLab').is_visible() and loc('#ratioSwap').input_value()=='1776'
            assert page.evaluate('snapshotProject().ratio')==dict(profile=0,mv=14592,ticks=4830,tail=0,
                rc=4594,page=57,loaded=57,swap=1776,bits=[0,1,3,37],cursor=16)
            check()
            print(lang,'integer products, bit flips, image substitution, frame replay, gate and CSV passed',flush=True)
    def verify_duration():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1280})
            page.goto(start.as_uri()+'?lang='+lang+'#durationLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&durationView)')
            page.wait_for_timeout(210)
            assert page.evaluate('currentSection')=='durationLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#durationExamples [data-key="{name}"]').click()
            def group(name):
                return loc(f'#durationGroups [data-key="{name}"]')
            example('first')
            assert group('recovered').locator('b').inner_text()=='1852928'
            assert loc('#durationRank').input_value()=='0'
            assert loc('#durationPrev').is_disabled()
            assert page.evaluate('durationView.selected.rc')==1025
            check()
            snap(f'{lang}-duration-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('durationExport',['--csv']),('durationRecord',['--record'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/info.value.suggested_filename
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/duration.mjs',*args],cwd=ROOT)
                    if control=='durationRecord':
                        subprocess.run([sys.executable,'-B','duration/replay.py',str(path)],cwd=ROOT,check=True)
                        changed=json.loads(path.read_bytes())
                        changed['request']['tail']=1
                        path.write_text(json.dumps(changed),encoding='utf8')
                        assert subprocess.run([sys.executable,'-B','duration/replay.py',str(path)],cwd=ROOT,capture_output=True).returncode==1
            loc('#durationNext').click()
            assert page.evaluate('durationView.selected.tail')==1
            loc('#durationPrev').click()
            loc('#durationLast').click()
            assert loc('#durationRank').input_value()=='1852927' and loc('#durationNext').is_disabled()
            example('extra')
            loc('#durationGate').click()
            assert loc('#gateLab').is_visible() and loc('#gateRc').input_value()=='127'
            assert loc('#gateTicks').input_value()=='128' and loc('#gateMv').input_value()=='14663'
            page.evaluate("jumpLab('durationLab')")
            example('empty')
            assert loc('#durationGate').is_disabled() and loc('#durationRank').is_disabled()
            group('zero').click()
            assert page.evaluate('durationView.counts.zero')==696200
            graph=loc('#durationChart svg')
            box=graph.bounding_box()
            graph.click(position={'x':box['width']*282/560,'y':box['height']/2})
            assert 8193<=page.evaluate('durationView.selected.rc')<=8320
            example('outside')
            assert page.evaluate('durationView.selected.total')==8201
            example('most')
            assert page.evaluate('durationView.selected.total')==7711
            loc('#durationMv').fill('22856')
            loc('#durationMv').press('Enter')
            group('floorExcess').click()
            loc('#durationRank').fill('8381912')
            loc('#durationRank').press('Enter')
            assert page.evaluate('durationView.selected.total')==7903
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&durationView)')
            assert loc('#durationLab').is_visible() and loc('#durationRank').input_value()=='8381912'
            assert page.evaluate('snapshotProject().duration')==dict(profile=2,mv=22856,group='floorExcess',rank=8381912)
            check()
            print(lang,'duration counts, tuple rank, gate handoff, replay, tamper rejection, project and CSV passed',flush=True)
    def verify_gate():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1280})
            page.goto(start.as_uri()+'?lang='+lang+'#gateLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&gateView)')
            page.wait_for_timeout(210)
            assert page.evaluate('currentSection')=='gateLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#gateExamples [data-example="{name}"]').click()
            def limit(key):
                return loc(f'#gateAlternatives [data-key="{key}"] b').last.inner_text().removeprefix('✓ ').removeprefix('× ')
            example('round')
            assert limit('checked')=='14761 mV' and limit('floor')=='14773 mV'
            assert page.evaluate('gateView.at.digit.r')==1
            check()
            snap(f'{lang}-gate-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('gateExport',['--csv']),('gateSweep',['--csv','--sweep'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/info.value.suggested_filename
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/gate.mjs',*args],cwd=ROOT)
            example('unproved')
            assert limit('direct')=='14662 mV' and limit('floor')=='14663 mV'
            example('edge')
            assert loc('#gateStrip [data-pass=true]').count()==1
            loc('#gateStrip span').nth(1).click()
            assert limit('checked')=='14748 mV'
            assert page.evaluate('gateView.plan.high')==0
            loc('#gateLookup').click()
            assert loc('#packedLab').is_visible() and loc('#packedWidth').input_value()=='1025'
            page.evaluate("jumpLab('gateLab')")
            loc('#gateSim').click()
            assert loc('#portLab').is_visible() and loc('#portWidth').input_value()=='1025'
            page.evaluate("jumpLab('gateLab')")
            example('invalid')
            assert loc('#gateSim').is_disabled() and loc('#gateLookup').is_disabled()
            example('abort')
            assert page.evaluate('gateView.plan.high')==19
            loc('#gateDecision').click()
            assert loc('#gateCursor').input_value()=='36'
            loc('#gateCursor').press('ArrowRight')
            assert page.evaluate('gateView.at.delivered')==2
            loc('#gateDone').click()
            assert page.evaluate('gateView.at.done&&!gateView.at.drive')
            loc('#gateFrame').fill('0')
            loc('#gateLoad').click()
            assert loc('#gateTicks').input_value()=='128' and loc('#gateRc').input_value()=='128'
            example('last')
            graph=loc('#gateScope svg')
            box=graph.bounding_box()
            graph.click(position={'x':box['width']*198/552,'y':box['height']/2})
            assert 25<=page.evaluate('gateView.at.t')<=27
            loc('#gateDivide').click()
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&gateView)')
            assert loc('#gateLab').is_visible() and loc('#gateCursor').input_value()=='24'
            assert page.evaluate('snapshotProject().gate')==dict(profile=7,ticks=8191,rc=1024,mv=6712,tail=1,cancel=0,cursor=24)
            check()
            print(lang,'one-shot division, margins, actual drive, cancel, links, replay and CSV passed',flush=True)
    def verify_packed():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1260})
            page.goto(start.as_uri()+'?lang='+lang+'#packedLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&packedView)')
            page.wait_for_timeout(210)
            assert page.evaluate('currentSection')=='packedLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#packedExamples [data-example="{name}"]').click()
            example('edge')
            assert '14761 mV' in loc('#packedFormula').inner_text()
            assert loc('#packedWord span').count()==16
            assert loc('#packedWord [data-used=true][data-bit="1"]').count()==13
            check()
            snap(f'{lang}-packed-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('packedExport',['--csv']),('packedBlock',['--csv','--block'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/info.value.suggested_filename
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/packed.mjs',*args],cwd=ROOT)
            loc('#packedEnd').click()
            assert loc('#packedNext').is_disabled()
            loc('#packedCursor').press('Home')
            assert loc('#packedPrev').is_disabled()
            graph=loc('#packedGrid svg')
            box=graph.bounding_box()
            graph.click(position={'x':box['width']*.5,'y':box['height']/2})
            assert 989<=int(loc('#packedWidth').input_value())<=991
            loc('#packedMatch').click()
            assert page.evaluate('packedView.query.proved')
            example('next')
            assert '14748 mV' in loc('#packedFormula').inner_text()
            loc('#packedProve').click()
            assert loc('#pulseLab').is_visible() and loc('#pulseWidth').input_value()=='1025'
            assert loc('#pulseSummary b').nth(1).inner_text()=='14748 mV'
            page.evaluate("jumpLab('packedLab')")
            example('reject')
            assert loc('#packedProve').is_disabled() and loc('#packedMatch').is_disabled()
            loc('#packedFrame').fill('468')
            loc('#packedFrame').press('Tab')
            assert loc('#packedWidth').input_value()=='8193'
            loc('#packedLoad').click()
            assert loc('#packedWidth').input_value()=='8192'
            assert loc('#packedMv').input_value()=='6712'
            assert loc('#packedProfile').input_value()=='7'
            example('long')
            loc('#packedPrev').click()
            assert loc('#packedCursor').input_value()=='23'
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&packedView)')
            assert loc('#packedLab').is_visible() and loc('#packedCursor').input_value()=='23'
            assert page.evaluate('snapshotProject().packed')==dict(profile=0,width=593,mv=23967,cursor=23,frame=10)
            check()
            print(lang,'compressed ROM, prefixes, clocks, replay frames, project and CSV passed',flush=True)
    def verify_port():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1280})
            page.goto(start.as_uri()+'?lang='+lang+'#portLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&portView)')
            page.wait_for_timeout(210)
            assert page.evaluate('currentSection')=='portLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#portExamples [data-example="{name}"]').click()
            def div(n):
                return loc(f'#portRows [data-div="{n}"]')
            example('late')
            assert loc('#portRows tr').count()==6 and div(2).get_attribute('aria-pressed')=='true'
            assert '0.429469' in loc('#portSummary').inner_text()
            assert '73.358%' in loc('#portReading').inner_text()
            check()
            snap(f'{lang}-port-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('portExport',['--csv']),('portSweep',['--csv','--sweep'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/info.value.suggested_filename
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/port.mjs',*args],cwd=ROOT)
            div(4).focus()
            page.keyboard.press('Enter')
            assert div(4).evaluate('b=>document.activeElement===b')
            loc('#portPeak').click()
            assert '67.241%' in loc('#portReading').inner_text()
            loc('#portEnd').click()
            assert loc('#portCursor').input_value()=='4096'
            loc('#portCursor').press('Home')
            assert page.evaluate('portView.at.cycles')==0
            graph=loc('#portGraph svg')
            box=graph.bounding_box()
            graph.click(position={'x':box['width']*294/552,'y':box['height']/2})
            assert abs(page.evaluate('portView.at.cycles')-2)<.035
            example('early')
            assert loc('#portCut').is_disabled()
            example('grazing')
            assert '8192' in loc('#portResolution').inner_text()
            assert page.evaluate('portView.run.changed&&portView.run.hit<.522')
            change('portCursor',512)
            assert page.evaluate('portView.at.cycles')==.5
            example('bound')
            loc('#portProve').click()
            assert loc('#pulseLab').is_visible() and loc('#pulseMv').input_value()=='14761'
            loc('#pulseNext').click()
            loc('#pulseSim').click()
            assert loc('#portWidth').input_value()=='1025'
            loc('#portModes').select_option('6')
            loc('#portFit').select_option('9')
            loc('#portDamp').fill('123')
            loc('#portDamp').press('Tab')
            assert page.evaluate('portView.settings.dampingMilli')==123
            loc('#portWidth').fill('0')
            loc('#portWidth').press('Tab')
            assert page.evaluate('portView.run.peak.u')==0
            example('dump')
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&portView)')
            assert loc('#portLab').is_visible() and div(32).get_attribute('aria-pressed')=='true'
            assert page.evaluate('snapshotProject().port')==page.evaluate('PORT_EXAMPLES.dump')
            check()
            print(lang,'port switch, modal motion, stop, energy, project and CSV passed',flush=True)
    def verify_pulse():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1210})
            page.goto(start.as_uri()+'?lang='+lang+'#pulseLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&pulseView)')
            page.wait_for_timeout(210)
            assert page.evaluate('currentSection')=='pulseLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#pulseExamples [data-example="{name}"]').click()
            def limits():
                return loc('#pulseSummary b').all_text_contents()
            example('edge')
            assert limits()==['13847 mV','14761 mV','6283 mV']
            assert loc('#pulseSummary [data-pass=true]').count()==1
            assert '1024' in loc('#pulseDuration').inner_text()
            check()
            snap(f'{lang}-pulse-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('pulseExport',['--csv']),('pulseTiming',['--csv','--timing']),('pulseSave',['--record'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/info.value.suggested_filename
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/pulse.mjs',*args],cwd=ROOT)
                    if control=='pulseSave':
                        subprocess.run([sys.executable,'-B','pulse/replay.py',str(path)],cwd=ROOT,check=True)
            example('next')
            assert '1023' in loc('#pulseDuration').inner_text()
            assert '68%' in loc('#pulseTight').inner_text()
            loc('#pulseLast').click()
            assert loc('#pulseWidth').input_value()=='1023'
            assert loc('#pulseSummary [data-pass=true]').count()==1
            loc('#pulseNext').click()
            assert loc('#pulseSummary [data-pass=true]').count()==0
            example('long')
            assert loc('#pulseLast').is_disabled() and loc('#pulseNext').is_disabled()
            change('pulseWidth',0)
            assert limits()[:2]==['∞','∞']
            graph=loc('#pulseGraph svg')
            box=graph.bounding_box()
            graph.click(position={'x':box['width']*294/552,'y':box['height']/2})
            assert abs(int(loc('#pulseWidth').input_value())-4096)<55
            example('edge')
            change('pulseShunt',200)
            assert limits()[1]=='26915 mV'
            change('pulsePct',50)
            loc('#pulseModel').select_option('stress')
            change('pulseMv',10000)
            assert limits()[1]=='25800 mV'
            example('thin')
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&pulseView)')
            assert loc('#pulseLab').is_visible() and '983' in loc('#pulseDuration').inner_text()
            assert page.evaluate('snapshotProject().pulse')==dict(model='stretch',lengthUm=300,pct=79,shuntPct=25,width=1024,mv=12000)
            loc('#pulseLocate').click()
            assert loc('#robustLab').is_visible() and loc('#robustLength').input_value()=='300'
            assert loc('#robustPct').input_value()=='79' and loc('#robustFit').input_value()=='5'
            check()
            print(lang,'pulse duration, energy, exports, independent replay and project passed',flush=True)
    def verify_fold():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1210})
            page.goto(start.as_uri()+'?lang='+lang+'#foldLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&foldView)')
            page.wait_for_timeout(210)
            assert page.evaluate('currentSection')=='foldLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#foldExamples [data-example="{name}"]').click()
            def field(key):
                return loc(f'#foldTable [data-row="{key}"] td').all_text_contents()
            example('triple')
            assert field('tag')==['935','679']
            assert field('three')==['148','0']
            assert field('minimum')==['4','6']
            assert loc('#foldWitness').is_disabled()
            assert '304 → 356' in loc('#foldAllCounts').inner_text()
            assert loc('#foldNetwork path[data-on=true]').count()==15
            check()
            snap(f'{lang}-fold-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('foldExport',[]),('foldAll',['--all'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/info.value.suggested_filename
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/fold.mjs','--csv',*args],cwd=ROOT)
            tap=loc('#foldTaps button[data-tap="1"]')
            tap.focus()
            tap.press('Space')
            assert tap.get_attribute('aria-pressed')=='false'
            assert field('supports')==['189','4'] and field('three')==['148','4']
            assert loc('#foldNetwork path[data-on=true]').count()==14
            loc('#foldWitness').click()
            assert page.evaluate('foldView.mixed.overclaim') and page.evaluate('foldState.flips')==1073741848
            loc('#foldRemove').click()
            assert field('supports')==['189','189']
            example('v8')
            assert field('three')==['148','12']
            loc('#foldAttach').click()
            assert field('supports')==['189','0']
            example('five')
            assert field('limit')[1]=='9959 mV' and page.evaluate('foldView.mixed.overclaim')
            change('foldRequest',0)
            assert loc('#foldSource').input_value()=='0'
            change('foldSource',1421)
            change('foldMv',0)
            assert field('three')==['0','0']
            example('other')
            assert field('limit')[1]=='11109 mV'
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&foldView)')
            assert loc('#foldLab').is_visible()
            assert page.evaluate('snapshotProject().fold')==dict(request=935,source=951,mv=9958,flips=32771,taps=32767)
            loc('#foldReturn').click()
            assert loc('#guardLab').is_visible() and loc('#guardSource').input_value()=='951'
            assert loc('#guardBits button[aria-pressed=true]').count()==3
            loc('#guardExamples [data-example="single"]').click()
            page.evaluate("jumpLab('foldLab')")
            loc('#foldLoad').click()
            assert field('limit')==['9957 mV','9957 mV']
            check()
            print(lang,'fold wiring, paired faults, tap count, replay and CSV passed',flush=True)
    def verify_guard():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1210})
            page.goto(start.as_uri()+'?lang='+lang+'#guardLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&guardView)')
            page.wait_for_timeout(190)
            assert page.evaluate('currentSection')=='guardLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#guardExamples [data-example="{name}"]').click()
            def bit(pos):
                return loc(f'#guardBits button[data-position="{pos}"]')
            example('single')
            assert loc('#guardBits button').count()==31
            assert bit(3).get_attribute('aria-pressed')=='true'
            assert loc('#guardCorrection').inner_text()=='#3' and loc('#guardOutput').inner_text()=='9957 mV'
            assert loc('#guardBits button[data-type="V"]').count()==14
            assert loc('#guardBits button[data-type="T"]').count()==11
            check()
            snap(f'{lang}-guard-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('guardExport',[]),('guardSweep',['--triples'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/info.value.suggested_filename
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/guard.mjs','--csv',*args],cwd=ROOT)
            bit(1).focus()
            bit(1).press('Space')
            assert bit(1).get_attribute('aria-pressed')=='true'
            assert 'S = 2 ' in loc('#guardXor').inner_text()
            assert page.evaluate('guardView.decoded.status')==2
            loc('#guardClear').click()
            assert loc('#guardBits button[aria-pressed=true]').count()==0
            loc('#guardRestore').click()
            assert bit(3).get_attribute('aria-pressed')=='true'
            change('guardFrame',511)
            assert '986504' in loc('#guardWireTime').inner_text()
            assert loc('#guardRequest').input_value()=='867'
            change('guardRequest',0)
            assert loc('#guardSource').input_value()=='0'
            change('guardSource',2047)
            loc('#guardClear').click()
            change('guardSource',2047)
            assert page.evaluate('guardView.decoded.status')==3
            change('guardRequest',1422)
            assert loc('#guardGo').is_disabled() and loc('#guardSweep').is_disabled()
            example('missing')
            assert 'S = 31 ' in loc('#guardXor').inner_text()
            example('triple')
            assert loc('#guardOutput').inner_text()=='9959 mV' and page.evaluate('guardView.overclaim')
            assert '148' in loc('#guardClaims').inner_text()
            bit(5).click()
            assert not page.evaluate('guardView.overclaim')
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&guardView)')
            assert loc('#guardLab').is_visible()
            assert page.evaluate('snapshotProject().guard')==dict(frame=5,request=935,source=935,mv=9958,flips=9)
            loc('#guardRestore').click()
            assert page.evaluate('guardView.overclaim')
            loc('#guardGo').click()
            assert loc('#robustLab').is_visible() and loc('#robustMv').input_value()=='9958'
            assert loc('#robustFit').input_value()=='3' and '9/10' in loc('#robustMeaning').inner_text()
            check()
            print(lang,'guard faults, keyboard, transmitted frames, project, refit link and CSV passed',flush=True)
    def verify_robust():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1210})
            page.goto(start.as_uri()+'?lang='+lang+'#robustLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&robustView)')
            page.wait_for_timeout(190)
            assert page.evaluate('currentSection')=='robustLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#robustExamples [data-example="{name}"]').click()
            def limits():
                return loc('#robustSummary b').all_text_contents()
            example('paired')
            assert limits()==['9978 mV','9957 mV','9641 mV']
            assert loc('#robustSummary [data-pass=true]').count()==2
            assert '316 mV' in loc('#robustDelta').inner_text()
            assert '10/10' in loc('#robustMeaning').inner_text()
            check()
            snap(f'{lang}-robust-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('robustExport',[]),('robustWitness',['--materials'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/info.value.suggested_filename
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/robust.mjs','--csv',*args],cwd=ROOT)
            loc('#robustBeyond').click()
            assert '9/10' in loc('#robustMeaning').inner_text()
            assert loc('#robustSummary [data-pass=true]').count()==1
            loc('#robustHighest').click()
            graph=loc('#robustScatter svg')
            box=graph.bounding_box()
            graph.click(position={'x':box['width']*85/552,'y':box['height']*219/292})
            assert loc('#robustFit').input_value()=='10'
            assert loc('#robustLocate').is_disabled()
            graph=loc('#robustBars svg')
            box=graph.bounding_box()
            graph.click(position={'x':box['width']*300/552,'y':box['height']/2})
            assert loc('#robustFit').input_value()=='5'
            assert '9964 mV' in loc('#robustSelected').inner_text()
            change('robustPct',50)
            change('robustMv',9391)
            loc('#robustWorst').click()
            assert loc('#robustFit').input_value()=='1'
            loc('#robustModel').select_option('stress')
            loc('#robustLength').select_option('300')
            loc('#robustHighest').click()
            assert limits()==['7278 mV','7185 mV','6970 mV']
            example('tie')
            assert '1 / 5' in loc('#robustDelta').inner_text()
            loc('#robustFit').select_option('5')
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&robustView)')
            assert loc('#robustLab').is_visible() and '9597 mV' in loc('#robustSelected').inner_text()
            assert page.evaluate('snapshotProject().robust')==dict(model='stress',lengthUm=240,pct=60,mv=9597,fit=5)
            loc('#robustLocate').click()
            assert loc('#refit').is_visible() and '260 µm' in loc('#refitSelection').inner_text()
            assert loc('#refitOrder').input_value()=='12' and loc('#refitModel').input_value()=='stress'
            check()
            print(lang,'material hull, independent minima, linked refit, replay and exports passed',flush=True)
    def verify_barrier():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1180})
            page.goto(start.as_uri()+'?lang='+lang+'#barrierLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&barrierView)')
            page.wait_for_timeout(160)
            assert page.evaluate('currentSection')=='barrierLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#barrierExamples [data-example="{name}"]').click()
            def verdict():
                return loc('#barrierVerdict').get_attribute('data-proved')=='true'
            example('edge')
            assert verdict()
            assert '9708 mV' in loc('#barrierCut').inner_text()
            assert '+434 mV' in loc('#barrierGain').inner_text()
            assert loc('#barrierMargins [data-pass=true]').count()==3
            check()
            snap(f'{lang}-barrier-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,arg in [('barrierExport','--csv'),('barrierRecord','--record')]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/info.value.suggested_filename
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/barrier.mjs',arg],cwd=ROOT)
                    if arg=='--record':
                        subprocess.run([sys.executable,'-B','barrier/replay.py',str(path)],cwd=ROOT,check=True)
            loc('#barrierNext').click()
            assert not verdict() and loc('#barrierTight').is_disabled()
            assert loc('#barrierMargins [data-pass=false]').count()==2
            loc('#barrierMv').press('ArrowLeft')
            assert verdict()
            loc('#barrierEnds').uncheck()
            assert not verdict()
            loc('#barrierBest').click()
            assert verdict() and loc('#barrierMv').input_value()=='9274'
            assert loc('#barrierPct').input_value()=='67'
            loc('#barrierEnds').check()
            change('barrierMv',8000)
            loc('#barrierTight').click()
            assert loc('#barrierPct').input_value()=='34'
            graph=loc('#barrierGraph svg')
            box=graph.bounding_box()
            graph.click(position={'x':box['width']*504/700,'y':box['height']/2})
            assert loc('#barrierPct').input_value()=='60'
            loc('#barrierModel').select_option('stress')
            loc('#barrierLength').select_option('300')
            loc('#barrierBest').click()
            assert verdict() and loc('#barrierMv').input_value()=='7217'
            loc('#barrierMath summary').click()
            assert loc('#barrierFractions li').count()==3
            check()
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&barrierView)')
            assert loc('#barrierLab').is_visible() and verdict()
            assert page.evaluate('snapshotProject().barrier')==dict(model='stress',lengthUm=300,pct=57,mv=7217,ends=True)
            check()
            print(lang,'energy certificate, exact replay, one mV boundary, CSV and project passed',flush=True)
    def verify_ring():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1280})
            page.goto(start.as_uri()+'?lang='+lang+'#ringLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&ringView)')
            page.wait_for_timeout(200)
            assert page.evaluate('currentSection')=='ringLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#ringExamples [data-example="{name}"]').click()
            example('split')
            assert '1.034609' in loc('#ringMany').inner_text()
            assert '65.0457%' in loc('#ringOnePeak').inner_text()
            assert loc('#ringReference div').count()==8
            assert loc('#ringReference .ring-selected b').inner_text()=='1.034615'
            assert loc('#ringReference b').last.inner_text()=='1.008249'
            assert loc('#ringTick').get_attribute('max')=='1060'
            loc('#ringLedger summary').click()
            assert loc('#ringEnergy dd').all_text_contents()[4]=='0.045753'
            check()
            snap(f'{lang}-ring-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('ringExport',[]),('ringProfileExport',['--shape'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/(control+'.csv')
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/ring.mjs','--csv',*args],cwd=ROOT)
            example('four')
            assert loc('#ringTick').get_attribute('max')=='4096'
            loc('#ringPeak').click()
            assert loc('#ringTick').input_value()=='896'
            assert '66.0964%' in loc('#ringPoint').inner_text()
            loc('#ringEnd').click()
            assert loc('#ringTick').input_value()=='4096'
            loc('#ringTerms').select_option('6')
            assert '1.245008' in loc('#ringMany').inner_text()
            loc('#ringTick').press('Home')
            assert '1.000000' in loc('#ringPoint').inner_text()
            svg=loc('#ringHistory svg')
            box=svg.bounding_box()
            svg.click(position={'x':box['width']*114.5/552,'y':box['height']/2})
            assert abs(int(loc('#ringTick').input_value())-512)<25
            loc('#ringModel').select_option('stress')
            loc('#ringLength').select_option('300')
            change('ringDamping',0)
            change('ringDrive',960)
            assert loc('#ringReference div').count()==0
            assert loc('#ringEnergy dd').all_text_contents()[2]=='0.000000'
            example('early')
            assert '1.524535' in loc('#ringPoint').inner_text()
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&ringView)')
            assert loc('#ringLab').is_visible() and '1.524535' in loc('#ringPoint').inner_text()
            assert page.evaluate('snapshotProject().ring')==dict(model='stretch',lengthUm=240,voltagePermille=925,dampingMilli=25,count=4,tick=512)
            check()
            print(lang,'beam motion, truncation, energy, stop, replay and CSV passed',flush=True)
    def verify_spectrum():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1180})
            page.goto(start.as_uri()+'?lang='+lang+'#spectrumLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&spectrumView)')
            page.wait_for_timeout(180)
            assert page.evaluate('currentSection')=='spectrumLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#spectrumExamples [data-example="{name}"]').click()
            def signals():
                return loc('#spectrumSignals dd').all_text_contents()
            example('odd')
            assert signals()==['1.007071','-1.007071','0.000000','2.014143']
            assert loc('#spectrumModes b').all_text_contents()==['0.163977','2.082805','3.600743','5.279683']
            check()
            snap(f'{lang}-spectrum-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('spectrumExport',[]),('spectrumProfile',['--shape'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/(control+'.csv')
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/spectrum.mjs','--csv',*args],cwd=ROOT)
            loc('#spectrumModes button').first.click()
            assert signals()[-1]=='0.000000'
            loc('#spectrumSplit').press('ArrowRight')
            assert float(signals()[-1])>0
            svg=loc('#spectrumShape svg')
            box=svg.bounding_box()
            svg.click(position={'x':box['width']*194/552,'y':box['height']/2})
            assert abs(int(loc('#spectrumSplit').input_value())-30)<=1
            assert float(signals()[-1])<0
            example('offset')
            assert signals()[-1]=='0.339152'
            example('limit')
            assert loc('#spectrumValues dd').last.inner_text()=='0.249984'
            loc('#spectrumLevel').press('End')
            assert loc('#spectrumModes b').first.inner_text()=='0.000000'
            assert loc('#spectrumValues dd').last.inner_text()=='—'
            svg=loc('#spectrumScaling svg')
            svg.click(position={'x':svg.bounding_box()['width']*.9,'y':65})
            assert loc('#spectrumLevel').input_value()=='23'
            loc('#spectrumLength').select_option('300')
            loc('#spectrumModel').select_option('stress')
            change('spectrumLevel',10)
            change('spectrumSplit',25)
            loc('#spectrumModes button').last.click()
            assert loc('#spectrumModes b').last.inner_text()=='5.593305'
            assert signals()[-1]=='0.523282'
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&spectrumView)')
            assert loc('#spectrumLab').is_visible() and signals()[-1]=='0.523282'
            assert page.evaluate('snapshotProject().spectrum')==dict(model='stress',lengthUm=300,level=50000,splitPct=25,mode=4)
            loc('#spectrumFold').click()
            assert loc('#flex').is_visible() and '8.309741 V' in loc('#flexStatus').inner_text()
            check()
            print(lang,'modal spectrum, split readout, neutral mode, charts, replay and CSV passed',flush=True)
    def verify_endurance():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1220})
            page.goto(start.as_uri()+'?lang='+lang+'#enduranceLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&enduranceView)')
            page.wait_for_timeout(150)
            assert page.evaluate('currentSection')=='enduranceLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#enduranceExamples [data-example="{name}"]').click()
            def sampled():
                return loc('#enduranceMatch').get_attribute('data-sample')=='true'
            example('delay')
            assert sampled()
            assert '513' in loc('#enduranceTickNo').inner_text()
            assert '9223372036854780417' in loc('#enduranceCounter').inner_text()
            assert loc('#enduranceRows tr').count()==6
            assert loc('#enduranceRows tr').last.locator('td').all_text_contents()==['1','1']
            loc('#enduranceExamples button').first.blur()
            check()
            snap(f'{lang}-endurance-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('enduranceTicks',[]),('enduranceMinutes',['--minutes'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/(control+'.csv')
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/endurance.mjs','--csv',*args],cwd=ROOT)
            loc('#enduranceTick').press('ArrowLeft')
            assert loc('#enduranceRows tr').last.locator('td').all_text_contents()==['0','0']
            loc('#enduranceEvents button').last.click()
            assert loc('#enduranceRows tr').last.locator('td').all_text_contents()==['1','1']
            example('rearm')
            assert loc('#enduranceRows tr').last.locator('td').all_text_contents()==['0','0']
            loc('#enduranceOffset').fill('16')
            page.evaluate('renderEndurance()')
            assert loc('#enduranceOffset').input_value()=='16'
            loc('#enduranceApply').click()
            assert not sampled()
            assert loc('#enduranceRows tr').last.locator('td').last.inner_text()=='—'
            loc('#enduranceOffset').fill('555932098')
            loc('#enduranceApply').click()
            assert not loc('#enduranceOffset').evaluate('e=>e.validity.valid')
            assert page.evaluate('enduranceState.offset')==16
            example('last')
            assert sampled() and '9223373191280394239' in loc('#enduranceCounter').inner_text()
            loc('#enduranceMinute').press('Home')
            assert page.evaluate('enduranceState.offset')==1873427
            loc('#enduranceThread').select_option('0')
            assert page.evaluate('enduranceState.offset')==1854412
            change('enduranceMinute',11)
            assert sampled() and '16:42:41Z' in loc('#enduranceMinuteDetail').inner_text()
            assert loc('#enduranceOffset').input_value()=='20842142'
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&enduranceView)')
            assert loc('#enduranceLab').is_visible()
            assert page.evaluate('snapshotProject().endurance')==dict(profile='control',offset=20842142,tick=2047)
            assert sampled() and '16:42:41Z' in loc('#enduranceMinuteDetail').inner_text()
            check()
            loc('#enduranceCoverage summary').click()
            assert '559,808,241' in loc('#enduranceShared').inner_text()
            assert loc('#enduranceSplit dd').all_text_contents()==['16','588','600','559,807,037']
            check()
            loc('#enduranceCoverage summary').click()
            example('delay')
            loc('#enduranceMain').click()
            assert page.evaluate('enduranceState')==dict(profile='main',offset=2,tick=513)
            assert loc('#enduranceMinute').get_attribute('max')=='540'
            assert loc('#enduranceThread option').count()==6
            assert '6,668,288' in loc('#enduranceSamples').inner_text()
            assert '633' in loc('#endurancePairReport').inner_text()
            loc('#enduranceFirstInput').click()
            assert 'hold_minus_one' in loc('#endurancePinList').inner_text()
            assert page.evaluate('enduranceState.tick')==2
            assert loc('#endurancePrevious').is_disabled()
            assert loc('#enduranceDifferences [data-different=true]').count()==0
            loc('#enduranceFirstOutput').click()
            assert loc('#enduranceDifferences [data-different=true]').count()==1
            assert loc('#enduranceDifferences [data-field=run_length] b').inner_text()=='1 / 0'
            assert loc('#enduranceDifferences [data-field=alarm]').is_disabled()
            assert '8157 / 1500' in loc('#endurancePairNow').inner_text()
            loc('#enduranceNext').click()
            assert page.evaluate('enduranceState.tick')==5
            loc('#endurancePrevious').click()
            assert page.evaluate('enduranceState.tick')==3
            loc('#endurancePrevious').blur()
            page.evaluate("el('enduranceLab').scrollIntoView()")
            check()
            snap(f'{lang}-endurance-main-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('enduranceTicks',[]),('enduranceMinutes',['--minutes']),('endurancePairSave',['--compare'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/(control+'.csv')
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/endurance.mjs','--profile','main','--csv',*args],cwd=ROOT)
            loc('#prefixLab summary').click()
            loc('#prefixSave:enabled').wait_for()
            assert '280' in loc('#prefixResult').inner_text()
            assert loc('#prefixRows button').count()==5
            loc('#prefixDiff').check()
            assert '565' in loc('#prefixResult').inner_text()
            loc('#prefixWait').check()
            assert '807' in loc('#prefixResult').inner_text()
            assert '162' in loc('#prefixProof').inner_text()
            assert loc('#prefixRows button').count()==7
            loc('#prefixLab').evaluate("e=>e.scrollIntoView({block:'center'})")
            check()
            snap(f'{lang}-prefix-{width}')
            with tempfile.TemporaryDirectory() as folder:
                with page.expect_download() as info:loc('#prefixSave').click()
                path=Path(folder)/'prefix.csv'
                info.value.save_as(path)
                assert path.read_bytes()==subprocess.check_output(['node','tools/prefix.mjs','--wait','--differences','--csv'],cwd=ROOT)
            check()
            loc('#prefixDiff').uncheck()
            assert '792' in loc('#prefixResult').inner_text()
            loc('#prefixRows [data-offset="2"]').click()
            assert page.evaluate('enduranceState')==dict(profile='main',offset=2,tick=513)
            assert loc('#enduranceRows tr').last.locator('td').all_text_contents()==['1','1']
            loc('#prefixLab summary').click()
            loc('#enduranceFirstOutput').click()
            loc('#enduranceDifferences [data-field=overflow]').click()
            assert page.evaluate('enduranceState.tick')==294
            loc('#enduranceControl').click()
            assert page.evaluate('enduranceState')==dict(profile='control',offset=2,tick=294)
            assert loc('#enduranceDifferences [data-field=overflow]').get_attribute('data-different')=='true'
            loc('#enduranceMain').click()
            loc('#enduranceThread').select_option('5')
            assert page.evaluate('enduranceState.offset')==5567135
            loc('#enduranceMinute').press('End')
            assert sampled() and '540 / 540' in loc('#enduranceMinuteNo').inner_text()
            assert loc('#endurancePairSave').is_disabled() and loc('#endurancePairBody').is_hidden()
            last=page.evaluate('enduranceState.offset')
            assert last>2**31 and last%6==5
            check()
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&enduranceView)')
            assert page.evaluate('snapshotProject().endurance')==dict(profile='main',offset=last,tick=294)
            assert sampled() and loc('#enduranceThread').input_value()=='5'
            loc('#enduranceControl').click()
            assert page.evaluate('enduranceState')==dict(profile='control',offset=2,tick=513)
            assert loc('#endurancePairSave').is_enabled() and loc('#endurancePairBody').is_visible()
            check()
            print(lang,'both runs, cross-run outputs, checkpoints, replay and CSV passed',flush=True)
    def verify_diagnosis():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1170})
            page.goto(start.as_uri()+'?lang='+lang+'#diagnosisLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&diagnosisView)')
            page.wait_for_timeout(150)
            assert page.evaluate('currentSection')=='diagnosisLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#diagnosisExamples [data-example="{name}"]').click()
            def verdict():
                return loc('#diagnosisAlarm').get_attribute('data-verdict')
            example('late')
            assert verdict()=='multiple'
            assert '134' in loc('#diagnosisAlarm').inner_text()
            assert loc('#diagnosisOptions button').count()==3
            assert loc('#diagnosisBits button').count()==13
            loc('#diagnosisExamples button').first.blur()
            check()
            snap(f'{lang}-diagnosis-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('diagnosisSave',[]),('diagnosisMap',['--map'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/(control+'.csv')
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/diagnosis.mjs','--csv',*args],cwd=ROOT)
            loc('#diagnosisOptions button').last.click()
            assert '241100' in loc('#diagnosisDetail').inner_text()
            assert '#132, #134' in loc('#diagnosisProof').inner_text()
            loc('#diagnosisOptions button').nth(1).click()
            assert '384' in loc('#diagnosisProof').inner_text() and '#' not in loc('#diagnosisProof').inner_text()
            loc('#diagnosisObserver').click()
            assert loc('#observerLab').is_visible()
            assert page.evaluate('snapshotProject().observer')==dict(id=134,edit=132,code=989,reopen=False)
            assert loc('#observerVerdict').get_attribute('data-status')=='2'
            loc('#sectionNext').click()
            example('unique')
            assert verdict()=='unique'
            example('located')
            assert verdict()=='located'
            loc('#diagnosisIndex').press('Home')
            assert page.evaluate('diagnosisState.id')==0
            loc('#diagnosisBits button').last.click()
            assert verdict()=='clear'
            loc('#diagnosisIndex').press('End')
            assert page.evaluate('diagnosisState.id')==383
            example('silent')
            assert '1141' in loc('#diagnosisCount').inner_text()
            loc('#diagnosisReverse').click()
            assert page.evaluate('diagnosisState.order')=='AB'
            loc('#diagnosisCode').fill('624')
            page.evaluate('renderDiagnosis()')
            assert loc('#diagnosisCode').input_value()=='624'
            loc('#diagnosisApply').click()
            assert verdict()=='impossible'
            example('seven')
            assert loc('#diagnosisOptions button').count()==7
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&diagnosisView)')
            assert loc('#diagnosisLab').is_visible()
            assert page.evaluate('snapshotProject().diagnosis')==dict(order='BA',id=99,code=1008)
            assert loc('#diagnosisOptions button').count()==7
            loc('#diagnosisObserver').click()
            assert page.evaluate('snapshotProject().observer')==dict(id=483,edit=483,code=1008,reopen=False)
            check()
            print(lang,'fault location, order, correction list, cross-replay and CSV passed',flush=True)
    def verify_observer():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1060})
            page.goto(start.as_uri()+'?lang='+lang+'#observerLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&observerView)')
            page.wait_for_timeout(150)
            assert page.evaluate('currentSection')=='observerLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#observerExamples [data-example="{name}"]').click()
            def status():
                return int(loc('#observerVerdict').get_attribute('data-status'))
            example('hole')
            assert status()==2
            assert loc('#observerCodes button').count()==20
            assert loc('#observerBytes code.changed').count()==0
            assert '787700' in loc('#observerGraph').inner_text()
            loc('#observerExamples button').first.blur()
            check()
            snap(f'{lang}-observer-{width}')
            loc('#observerCodes button').first.click()
            assert status()==2 and loc('#observerInput').input_value()=='637'
            assert loc('#observerBytes code.changed').count()==1
            loc('#observerInput').fill('625')
            page.evaluate('renderObserver()')
            assert loc('#observerInput').input_value()=='625'
            loc('#observerApply').click()
            assert status()==0
            loc('#observerOriginal').click()
            assert status()==2
            example('split')
            assert '2500' in loc('#observerWidth').inner_text()
            loc('#observerNext').click()
            assert loc('#observerCodes button').count()==33
            loc('#observerPrevious').click()
            assert loc('#observerPosition').inner_text()=='769 / 799'
            loc('#observerCursor').press('End')
            assert status()==1 and loc('#observerNext').is_disabled()
            loc('#observerCursor').press('Home')
            assert status()==0 and loc('#observerPrevious').is_disabled() and loc('#observerStart').is_disabled()
            example('blocked')
            assert status()==3
            loc('#observerPrevious').click()
            loc('#observerStart').check()
            loc('#observerApply').click()
            loc('#observerNext').click()
            assert status()==0 and page.evaluate('observerView.changes')==[776,777]
            example('corrupt')
            assert status()==3 and '254' in loc('#observerChanges').inner_text()
            with tempfile.TemporaryDirectory() as folder:
                with page.expect_download() as info:loc('#observerSave').click()
                path=Path(folder)/'observer.csv'
                info.value.save_as(path)
                assert path.read_bytes()==subprocess.check_output(['node','tools/observer.mjs','--case','corrupt','--csv'],cwd=ROOT)
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&observerView)')
            assert loc('#observerLab').is_visible()
            assert page.evaluate('snapshotProject().observer')==dict(id=131,edit=130,code=624,reopen=False)
            assert status()==3 and '254' in loc('#observerChanges').inner_text()
            check()
            print(lang,'observer branches, single edit, restart, replay and CSV passed',flush=True)
    def verify_tube():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1100})
            page.goto(start.as_uri()+'?lang='+lang+'#tubeLab')
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&tubeView)')
            page.wait_for_timeout(150)
            assert page.evaluate('currentSection')=='tubeLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#tubeExamples [data-example="{name}"]').click()
            def outcomes():
                return loc('#tubeDecision b').evaluate_all('els=>els.map(e=>e.dataset.result)')
            example('missed')
            assert loc('#tubeChoices button').count()==15
            assert '2082' in loc('#tubeLocal').inner_text()
            assert '408.303536' in loc('#tubeReadings').inner_text()
            assert outcomes()==['within','over','within','over']
            loc('#tubeExamples button').first.blur()
            check()
            snap(f'{lang}-tube-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('tubeTicks',[]),('tubeSamples',['--samples'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/(control+'.csv')
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/tube.mjs','--csv',*args],cwd=ROOT)
            loc('#tubeCursor').press('End')
            assert loc('#tubeNumber').inner_text()=='128/128'
            assert loc('#tubeZoom').get_attribute('aria-pressed')=='false'
            assert loc('#tubeNumber').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            loc('#tubeZoom').click()
            assert loc('#tubeNumber').inner_text()=='21/128'
            example('boundary')
            assert outcomes()==['within','boundary','within','boundary']
            loc('#tubeInput').fill('408.303537')
            page.evaluate('renderTube()')
            assert loc('#tubeInput').input_value()=='408.303537'
            loc('#tubeApply').click()
            assert outcomes()==['within']*4
            example('largest')
            assert loc('#tubeChoices button').count()==11
            assert outcomes()==['within','over','over','over']
            loc('#tubeEnvelope').click()
            assert loc('#envelopeLab').is_visible()
            assert loc('#envelopeNumber').inner_text()=='105'
            assert page.evaluate('snapshotProject().burst.order')=='BA'
            loc('#sectionNext').click()
            loc('#tubeChoices button').last.click()
            assert '5860' in loc('#tubeLocal').inner_text()
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&tubeView)')
            assert loc('#tubeLab').is_visible()
            assert page.evaluate('snapshotProject().tube')==dict(order='BA',index=10,cap=2783140000)
            assert '5860' in loc('#tubeLocal').inner_text()
            check()
            print(lang,'continuous peak, branches, interval decisions, replay and CSV passed',flush=True)
    def verify_envelope():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1160})
            page.goto(start.as_uri()+'?lang='+lang+'#envelopeLab')
            page.wait_for_function('()=>Boolean(atlasArchive&&uartCapture&&envelopeView)')
            page.wait_for_timeout(120)
            assert page.evaluate('currentSection')=='envelopeLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#envelopeExamples [data-example="{name}"]').click()
            example('ramp')
            assert loc('#envelopeCursor').input_value()=='65'
            assert '476.704' in loc('#envelopeFocus').inner_text()
            assert '17.400' in loc('#envelopeBands').inner_text()
            assert loc('#envelopeConflict').is_disabled()
            loc('#envelopeExamples button').first.blur()
            check()
            snap(f'{lang}-envelope-{width}')
            with tempfile.TemporaryDirectory() as folder:
                with page.expect_download() as info:loc('#envelopeCsv').click()
                path=Path(folder)/'sets.csv'
                info.value.save_as(path)
                assert path.read_bytes()==subprocess.check_output(['node','tools/envelope.mjs','--csv'],cwd=ROOT)
            loc('#envelopeSpeed').select_option('300')
            loc('#envelopeCursor').press('Home')
            assert loc('#envelopeNumber').inner_text()=='0'
            loc('#envelopeConflict').click()
            assert loc('#envelopeNumber').inner_text()=='65'
            assert loc('#envelopeBands').inner_text().count('∅')==2
            assert loc('#envelopeCheck').get_attribute('data-flag')=='true'
            loc('#envelopeZoom').click()
            assert '1600' in loc('#envelopePlot').text_content()
            loc('#envelopeSpeed').select_option('500')
            loc('#envelopeCell').select_option('25')
            loc('#envelopeSteps').select_option('4')
            assert '16.900' in loc('#envelopeBands').inner_text()
            example('split')
            assert loc('#envelopeNumber').inner_text()=='8'
            assert '1598.6000' in loc('#envelopeBands').inner_text()
            loc('#envelopeBurst').click()
            assert loc('#burstLab').is_visible()
            assert loc('#burstPhase').input_value()=='2'
            assert loc('#burstNumber').inner_text()=='8'
            loc('#burstCursor').press('ArrowLeft')
            loc('#burstEnvelope').click()
            assert loc('#envelopeNumber').inner_text()=='7'
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&envelopeView)')
            assert loc('#envelopeLab').is_visible()
            assert page.evaluate('snapshotProject().envelope')==dict(speed=16000,cell=100,substeps=4)
            assert page.evaluate('snapshotProject().burst')==dict(order='AB',phase=2,shortError=-1,longError=1,index=7)
            assert loc('#envelopeNumber').inner_text()=='7'
            check()
            print(lang,'speed envelopes, set history, contradiction, replay and CSV passed',flush=True)
    def verify_burst():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1160})
            page.goto(start.as_uri()+'?lang='+lang+'#burstLab')
            page.wait_for_function('()=>Boolean(atlasArchive&&uartCapture&&burstView)')
            page.wait_for_timeout(120)
            assert page.evaluate('currentSection')=='burstLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            def example(name):
                loc(f'#burstExamples [data-example="{name}"]').click()
            example('ramp')
            assert loc('#burstCursor').input_value()=='65'
            assert '+10.487' in loc('#burstVerdict').inner_text()
            assert loc('#burstOffsets [data-state=miss]').count()==5
            assert loc('#burstOffsets [data-state=reject]').count()==4
            loc('#burstExamples button').first.blur()
            check()
            snap(f'{lang}-burst-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('burstCsv',[]),('burstAll',['--all'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/(control+'.csv')
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/burst.mjs','--csv',*args],cwd=ROOT)
            loc('#burstSummary button').last.click()
            assert loc('#burstCursor').input_value()=='64'
            assert loc('#burstReject').is_disabled()
            loc('#burstCursor').press('End')
            assert loc('#burstNumber').inner_text()=='191'
            loc('#burstMiss').click()
            assert page.evaluate('burstFocus.decision.state')=='miss'
            example('return')
            assert '-24.260' in loc('#burstVerdict').inner_text()
            example('partial')
            assert loc('#burstCursor').get_attribute('max')=='190'
            assert '6144' in loc('#burstEnd').inner_text()
            loc('#burstPhase').select_option('1')
            loc('#burstArea').select_option('50')
            loc('#burstBias').select_option('40')
            assert page.evaluate('snapshotProject().meter.areaPct')==50
            assert page.evaluate('burstView.primary.run.settings.biasPct')==40
            assert page.evaluate('snapshotProject().burst.phase')==1
            example('step')
            loc('#burstReject').click()
            assert page.evaluate('burstFocus.decision.status')==3
            loc('#burstCursor').press('Home')
            assert '1.629' in loc('#burstVerdict').inner_text()
            loc('#burstOffsets button').nth(5).click()
            assert page.evaluate('burstFocus.decision.state')=='cover'
            loc('#burstDecode').click()
            assert loc('#decoderLab').is_visible()
            assert [loc('#decoder'+k).input_value() for k in ['A','B']]==['1024','1029']
            loc('#sectionNext').click()
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&burstView)')
            assert loc('#burstLab').is_visible()
            assert page.evaluate('snapshotProject().burst')==dict(order='AB',phase=0,shortError=0,longError=1,index=0)
            assert page.evaluate('burstFocus.decision.state')=='cover'
            check()
            print(lang,'moving pairs, clock order, coverage, replay and CSV passed',flush=True)
    def verify_decoder():
        for width,lang in [(1440,'zh-CN'),(320,'en')]:
            page.set_viewport_size({'width':width,'height':1120})
            page.goto(start.as_uri()+'?lang='+lang+'#decoderLab')
            page.wait_for_function('()=>Boolean(atlasArchive&&uartCapture&&decoderView)')
            page.wait_for_timeout(120)
            assert page.evaluate('currentSection')=='decoderLab'
            assert loc('#singleToggle').get_attribute('aria-pressed')=='true'
            assert loc('#decoderRanks dd').last.inner_text()=='322'
            assert '#3606' in loc('#decoderRecord').inner_text()
            def example(i):
                loc('#decoderExamples button').nth(i).click()
            example(3)
            assert loc('#decoderCursor').input_value()=='6'
            assert 'response 1' in loc('#decoderSignals').inner_text() and 'take 0' in loc('#decoderSignals').inner_text()
            assert loc('#decoderBytes b').all_text_contents()==['03 CA','04 EA','4C 5C','4D 24']
            loc('#decoderExamples button').nth(3).blur()
            check()
            snap(f'{lang}-decoder-{width}')
            with tempfile.TemporaryDirectory() as folder:
                for control,args in [('decoderCsv',['--first','970','--second','1258','--stalls','5']),('decoderRecords',['--frames'])]:
                    with page.expect_download() as info:loc('#'+control).click()
                    path=Path(folder)/(control+'.csv')
                    info.value.save_as(path)
                    assert path.read_bytes()==subprocess.check_output(['node','tools/decoder.mjs',*args,'--csv'],cwd=ROOT)
            loc('#decoderCursor').press('End')
            assert 'ready 1' in loc('#decoderSignals').inner_text()
            loc('#decoderCursor').press('ArrowLeft')
            assert 'take 1' in loc('#decoderSignals').inner_text()
            example(1)
            assert loc('#decoderStatus').inner_text().startswith('3 ')
            assert '48400' in loc('#decoderBounds').inner_text()
            assert loc('#decoderBytes b').count()==0
            loc('#decoderNext').click()
            assert loc('#decoderPrevious').is_disabled()
            assert '5015' in loc('#decoderRecord').inner_text()
            assert loc('#decoderA').input_value()=='625'
            assert 'tail 1' in loc('#decoderSignals').inner_text()
            example(4)
            assert loc('#decoderStatus').inner_text().startswith('1 ')
            loc('#decoderPrevious').click()
            assert loc('#decoderNext').is_disabled() and '#3635' in loc('#decoderRecord').inner_text()
            loc('#decoderPair').click()
            assert loc('#dualPlan').input_value()=='59'
            loc('#dualDecode').click()
            assert loc('#decoderRanks dd').last.inner_text()=='322'
            loc('#decoderB').fill('1836')
            page.evaluate('renderDecoder(true)')
            assert loc('#decoderB').input_value()=='1836'
            loc('#decoderWait').select_option('13')
            assert loc('#decoderStatus').inner_text().startswith('2 ')
            loc('#projectButton').click()
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            page.goto(start.as_uri()+fragment)
            page.reload()
            page.wait_for_function('()=>Boolean(uartCapture&&atlasArchive&&decoderView)')
            assert loc('#decoderLab').is_visible()
            assert page.evaluate('snapshotProject().decoder')==dict(first=1023,second=1836,stalls=13)
            assert loc('#decoderStatus').inner_text().startswith('2 ')
            check()
            print(lang,'decoder handshakes, stalls, rounding, records and CSV passed',flush=True)
    def verify_base():
        page.goto(start.as_uri())
        check()
        assert loc('#sectionIndex b').inner_text()=='01 / 46'
        # Keep the full-page regression, now reached via the explicit mode switch.
        loc('#singleToggle').click()
        assert loc('#singleNav').is_hidden()
        check()
        ids=page.locator('[id]').evaluate_all('nodes=>nodes.map(n=>n.id)')
        assert len(ids)==len(set(ids)),[key for key in set(ids) if ids.count(key)>1]
        assert loc('#rearFlex path').count()>0 and loc('#frontFlex path').count()>0
        print('default',loc('#metrics').inner_text(),flush=True)
        assert f"{summary['step']['hitUs']:.2f}" in loc('#metrics').inner_text()
        assert f"{100*summary['ramp']['peakGapFraction']:.2f}" in loc('#metrics').inner_text()
        assert loc('#grid button').count()==186
        for lang in LANGUAGES:
            if lang=='en':loc('#lang').click()
            assert loc('html').get_attribute('lang')==lang
            for width in WIDTHS:
                page.set_viewport_size({'width':width,'height':970})
                page.evaluate('scrollTo(0,0)')
                check()
                if width in [1440,390,1024]:snap(f'{lang}-{width}')
                for name in ['branch','sensor','travel']:
                    select(name)
                    check()
                if width in (1440,390,320):
                    page.keyboard.press('Control+k')
                    assert loc('#directory').is_visible()
                    loc('#findLab').fill('ADC')
                    assert loc('#labResults button').count()==1
                    page.keyboard.press('Enter')
                    assert loc('#phaseLab').evaluate('e=>e===document.activeElement')
                    page.keyboard.press('Alt+2')
                    assert loc('#sweep').evaluate('e=>e===document.activeElement')
                    page.keyboard.press('/')
                    assert loc('#directory').is_visible()
                    loc('#findLab').fill('放电 resistor')
                    assert loc('#labResults button').count()==1
                    loc('#findLab').fill('no lab with this exact text')
                    assert loc('#labResults button').count()==0
                    loc('#findLab').fill('')
                    page.keyboard.press('ArrowUp')
                    assert loc('#labResults button').last.evaluate('e=>e===document.activeElement')
                    page.keyboard.press('Home')
                    page.keyboard.press('ArrowDown')
                    assert loc('#labResults button').nth(1).evaluate('e=>e===document.activeElement')
                    page.keyboard.press('Enter')
                    assert loc('#sweep').evaluate('e=>e===document.activeElement')
                    loc('#grid button').first.focus()
                    page.keyboard.press('ArrowRight')
                    assert loc('#grid button').nth(1).evaluate('e=>e===document.activeElement')
                    page.keyboard.press('Alt+7')
                    assert loc('#design').evaluate('e=>e===document.activeElement')
                    assert loc('#designMap button').count()==528
                    assert loc('#designCode').input_value()=='1504'
                    assert '3868 / 4512' in loc('#designTable').inner_text()
                    check()
                    snap(lang+'-design-'+str(width))
                    loc('#designMap [aria-selected=true]').focus()
                    page.keyboard.press('ArrowRight')
                    page.keyboard.press('ArrowDown')
                    assert loc('#designCode').input_value()=='1536'
                    assert loc('#designHold').input_value()=='2'
                    loc('#designAuto').click()
                    assert loc('#designCode').input_value()=='1504'
                    loc('#designExample').click()
                    assert '1696' in loc('#designChoice').inner_text()
                    assert '9.3750' in loc('#designProbe').inner_text()
                    assert '32 / 5408' in loc('#designTable').inner_text()
                    assert loc('#designNote.exceeded').count()==1
                    assert loc('#voltagePct').input_value()=='92'
                    change('designCap',5)
                    page.keyboard.press('Alt+8')
                    assert loc('#noise').evaluate('e=>e===document.activeElement')
                    loc('#noiseRule').select_option('0')
                    loc('#noiseExample').click()
                    assert loc('#noiseAmp').input_value()=='64'
                    assert '98.55%' in loc('#noiseRates').inner_text()
                    assert '35.66%' in loc('#noiseRates').inner_text()
                    assert loc('#phaseIndex').input_value()=='22'
                    assert '7.73%' in loc('#noiseSummary').inner_text()
                    check()
                    snap(lang+'-noise-'+str(width))
                    change('noiseClock',0)
                    assert '#1 ' in loc('#noiseCount').inner_text()
                    loc('#noiseRule').select_option('2')
                    loc('#noiseExample').click()
                    assert '6.75%' in loc('#noiseRates').inner_text()
                    assert '40.31%' in loc('#noiseRates').inner_text()
                    loc('#noiseAmp').select_option('0')
                    assert loc('#noiseRates td:first-of-type').all_inner_texts()==['0.00%']*3
                    page.keyboard.press('Alt+9')
                    assert loc('#cutoff').evaluate('e=>e===document.activeElement')
                    loc('#cutExample').click()
                    assert loc('#cutRule').input_value()=='0'
                    assert loc('#cutDelay').input_value()=='32'
                    assert loc('#phaseIndex').input_value()=='3'
                    assert loc('#cutPlot polyline').count()==2
                    assert loc('#cutPlot circle').count()==2
                    assert '7.6960' in loc('#cutEvents').inner_text()
                    assert '6.9336' in loc('#cutEvents').inner_text()
                    assert '3228' in loc('#cutStats').inner_text()
                    check()
                    snap(lang+'-cutoff-'+str(width))
                    loc('#cutZoom').click()
                    loc('#cutBars button').first.click()
                    assert loc('#cutPlot circle').count()==1
                    assert '4293' in loc('#cutStats').inner_text()
                    loc('#cutDelay').select_option('64')
                    assert '1955' in loc('#cutStats').inner_text()
                    assert loc('#cutEvents dd').nth(2).inner_text()=='—'
                    assert loc('#rcExport').is_disabled()
                    assert loc('#rcLive').is_hidden()
                    loc('#cutStats button').first.click()
                    assert loc('#cutOutcome').inner_text()==('避免触限' if lang=='zh-CN' else 'Stop avoided')
                    page.keyboard.press('Alt+0')
                    assert loc('#discharge').evaluate('e=>e===document.activeElement')
                    loc('#rcExample').click()
                    assert loc('#phaseIndex').input_value()=='16'
                    assert loc('#rcTicks').input_value()=='32'
                    assert loc('#rcShunt').input_value()=='25'
                    assert '66.04%' in loc('#rcResult').inner_text()
                    assert '8.5475' in loc('#rcOutcome').inner_text()
                    assert '941' in loc('#rcDetail').inner_text()
                    assert loc('#rcScope polyline').count()==3
                    assert loc('#rcEnergy dd').count()==5
                    assert '1.5306 V' in loc('#rcReadings').inner_text()
                    check()
                    snap(lang+'-discharge-'+str(width))
                    change('rcCursor',0)
                    assert '627.69 fC' in loc('#rcReadings').inner_text()
                    loc('#rcCursor').press('ArrowRight')
                    assert loc('#rcCursor').input_value()=='1'
                    loc('#rcTable button').first.click()
                    assert loc('#rcTicks').input_value()=='4'
                    assert '209' in loc('#rcDetail').inner_text()
                    loc('#rcZoom').click()
                    assert '120.0000' in loc('#rcReadings').inner_text()
                    loc('#rcShunt').select_option('100')
                    assert '262' in loc('#rcDetail').inner_text()
                    loc('#rcReplay').click()
                    assert loc('#rcLive').is_visible()
                    loc('#rcBack').click()
                    assert loc('#cutoff').evaluate('e=>e===document.activeElement')
                    loc('#cutExample').click()
                    loc('#phaseExample').click()
                    page.keyboard.press('Control+k')
                    loc('#findLab').fill('262144')
                    page.keyboard.press('Enter')
                    assert loc('#comparison').evaluate('e=>e===document.activeElement')
                    loc('#cmpFast').click()
                    assert '8.7500' in loc('#cmpTable').inner_text()
                    assert '7.5000' in loc('#cmpTable').inner_text()
                    assert loc('#cmpPhases .leftOnly').count()==13
                    assert loc('#cmpPhases button').count()==32
                    loc('#cmpSlow').click()
                    assert '15.6009' in loc('#cmpTable').inner_text()
                    assert '62.63%' in loc('#cmpTable').inner_text()
                    assert '1695' in loc('#cmpReason').inner_text()
                    assert ('还差 1 码' if lang=='zh-CN' else '1 below threshold') in loc('#cmpReason').inner_text()
                    assert loc('#cmpPhases .rightOnly').count()==1
                    assert loc('#cmpPhases button').nth(14).get_attribute('aria-pressed')=='true'
                    check()
                    snap(lang+'-comparison-'+str(width))
                    loc('#cmpCheck').click()
                    assert loc('#sensitivity').evaluate('e=>e===document.activeElement')
                    loc('#senseRemove').click()
                    assert loc('#senseMap button').count()==24
                    assert loc('#senseMap .stopRemoved').count()==22
                    assert '1695 → 1696' in loc('#senseDelta').inner_text()
                    assert '15.6009' in loc('#senseTable').inner_text()
                    check()
                    snap(lang+'-sensitivity-'+str(width))
                    loc('#senseMap button').nth(21).press('End')
                    assert '#23' in loc('#senseOutcome').inner_text()
                    loc('#senseAuto').click()
                    assert '#21' in loc('#senseOutcome').inner_text()
                    loc('#senseAdd').click()
                    assert '1698 → 1695' in loc('#senseDelta').inner_text()
                    assert loc('#senseMap .stopAdded').count()==1
                    loc('#senseNeither').click()
                    assert loc('#senseAuto').is_disabled()
                    assert loc('#senseMap .sameCut').count()==4
                    page.keyboard.press('Control+k')
                    loc('#findLab').fill('atlas')
                    page.keyboard.press('Enter')
                    assert loc('#atlas').evaluate('e=>e===document.activeElement')
                    assert '8,388,608' in loc('#atlasStatus').inner_text()
                    assert '70,705' in loc('#atlasCounts').inner_text()
                    assert '59,714' in loc('#atlasCounts').inner_text()
                    assert '3.25' in loc('#atlasBin').inner_text()
                    assert loc('#atlasChart button').count()==32
                    assert loc('#atlasCells button').count()==16
                    check()
                    snap(lang+'-atlas-'+str(width))
                    page.keyboard.press('Control+k')
                    loc('#findLab').fill('UART')
                    page.keyboard.press('Enter')
                    assert loc('#uart').evaluate('e=>e===document.activeElement')
                    loc('#uartLimit').click()
                    assert '81,928' in loc('#uartCounts').inner_text()
                    assert loc('#uartFirst').is_disabled()
                    loc('#uartLate').click()
                    assert '81,902' in loc('#uartCounts').inner_text()
                    assert '#129' in loc('#uartReadout').inner_text()
                    assert '0x60 → 0x60' in loc('#uartReadout').inner_text()
                    assert '120.0001056' in loc('#uartMargin').inner_text()
                    assert loc('#uartPlot circle').count()==10
                    assert loc('#uartPlot').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
                    check()
                    snap(lang+'-uart-'+str(width))
                    loc('#uartNextError').click()
                    assert '#130' in loc('#uartReadout').inner_text()
                    assert not loc('#uartPlot circle').count()
                    loc('#uartEarly').click()
                    assert '#2939' in loc('#uartReadout').inner_text()
                    assert '107.9999886' in loc('#uartMargin').inner_text()
                    loc('#uartData').click()
                    assert '5,641' in loc('#uartCounts').inner_text()
                    loc('#uartMatched').click()
                    assert loc('#uartReplay').is_hidden()
                    loc('#uartDirectory summary').click()
                    loc('#uartCase').select_option('23248')
                    loc('#uartOffset').select_option('14')
                    loc('#uartRule').select_option('3')
                    loc('#uartDelay').select_option('32')
                    loc('#uartFind').click()
                    assert '#23248' in loc('#uartFrame').inner_text()
                    assert loc('#uartRecord button').count()==16
                    loc('#uartRecord button[aria-pressed=true]').press('End')
                    assert loc('#uartRecord button').last.get_attribute('aria-pressed')=='true'
                    check()
                    loc('#uartDirectory summary').click()
                    loc('#uartReplay').click()
                    assert loc('#cutoff').evaluate('e=>e===document.activeElement')
                    assert loc('#cutRule').input_value()=='3' and loc('#cutDelay').input_value()=='32'
                    loc('#uartMatched').click()
                    page.keyboard.press('Control+k')
                    loc('#findLab').fill('beam')
                    page.keyboard.press('Enter')
                    assert loc('#beam').evaluate('e=>e===document.activeElement')
                    assert loc('#beamModels button').count()==5 and loc('#beamLengths button').count()==9
                    assert '11.36' in loc('#beamRounding').inner_text() and '11.37' in loc('#beamRounding').inner_text()
                    assert '11.156' in loc('#beamValues').inner_text()
                    check()
                    snap(lang+'-beam-'+str(width))
                    loc('#beamModels button[aria-pressed=true]').press('End')
                    assert loc('#beamModels button').last.get_attribute('aria-pressed')=='true'
                    loc('#beamLengths button[aria-pressed=true]').press('ArrowRight')
                    assert '250 µm' in loc('#beamSelection').inner_text()
                    loc('#beamModels button').nth(3).click()
                    loc('#beamLengths button').nth(2).click()
                    loc('#beamContinue').click()
                    assert loc('#repeats').evaluate('e=>e===document.activeElement')
                    assert '#1953000' in loc('#repeatSummary').inner_text()
                    assert loc('#repeatHist button').count()==42 and loc('#repeatChoices button').count()==45
                    assert loc('#repeatChoices button[aria-pressed=true]').count()==9
                    assert '5 / 1,953,125' in loc('#repeatBin').inner_text()
                    check()
                    snap(lang+'-repeats-'+str(width))
                    assert '4.6519 → 4.6578' in loc('#repeatBoundary').inner_text()
                    assert '#1953001' in loc('#repeatFlip').inner_text()
                    loc('#repeatFlip').click()
                    assert '0.18 GPa' in loc('#repeatSummary').inner_text()
                    loc('#repeatMin').click()
                    loc('#repeatBad').click()
                    assert loc('#repeatId').input_value()=='1562250'
                    loc('#repeatMax').click()
                    assert '205.38' in loc('#repeatSummary').inner_text()
                    assert loc('#repeatFlip').is_hidden()
                    loc('#repeatChoices button[aria-pressed=true]').first.press('ArrowLeft')
                    assert loc('#repeatId').input_value()=='123'
                    loc('#repeatHist button[aria-pressed=true]').press('Home')
                    assert loc('#repeatId').input_value()=='1562250'
                    loc('#repeatMin').click()
                    page.keyboard.press('Control+k')
                    loc('#findLab').fill('flex')
                    page.keyboard.press('Enter')
                    assert loc('#flex').evaluate('e=>e===document.activeElement')
                    assert '10.902759 V' in loc('#flexStatus').inner_text()
                    assert loc('#flexOrders button').count()==7
                    loc('#flexCursor').press('ArrowRight')
                    assert loc('#flexCursor').input_value()=='49'
                    loc('#flexPeak').click()
                    loc('#flexCursor').press('ArrowLeft')
                    assert loc('#flexCursor').input_value()=='48'
                    bounds=loc('#flexChart svg').bounding_box()
                    loc('#flexChart svg').click(position={'x':bounds['width']*(50+7.2*20)/552,'y':bounds['height']/2})
                    assert loc('#flexCursor').input_value()=='20'
                    loc('#flexAfter').click()
                    assert loc('#flexCursor').input_value()=='54'
                    assert '42.840%' in loc('#flexMeaning').inner_text()
                    assert loc('#flexChart circle').count()==3
                    assert loc('#flexChart path[stroke-dasharray][fill=none]').count()==2
                    assert loc('#flexDeformed polyline').count()==3
                    check()
                    snap(lang+'-flex-'+str(width))
                    loc('#flexBefore').click()
                    assert loc('#flexCursor').input_value()=='43'
                    loc('#flexCursor').press('Home')
                    assert '0.000000 V' in loc('#flexStatus').inner_text()
                    assert loc('#flexChart circle').count()==2
                    loc('#flexOrders button[aria-pressed=true]').press('Home')
                    loc('#flexPeak').click()
                    assert '11.186555 V' in loc('#flexStatus').inner_text()
                    loc('#flexOrders button').nth(4).click()
                    page.keyboard.press('Control+k')
                    loc('#findLab').fill('refit')
                    page.keyboard.press('Enter')
                    assert loc('#refit').evaluate('e=>e===document.activeElement')
                    assert '0.15919 → 0.15746' in loc('#refitRMSE').inner_text()
                    assert '11.1543 V' in loc('#refitPair').inner_text()
                    assert loc('#refitErrorChart button').count()==9
                    check()
                    snap(lang+'-refit-'+str(width))
                    loc('#refitErrorChart button[aria-pressed=true]').press('ArrowRight')
                    assert '250 µm' in loc('#refitSelection').inner_text()
                    loc('#refitErrorChart button').nth(2).click()
                    loc('#refitModel').select_option('stress')
                    assert '0.15327 V' in loc('#refitRMSE').inner_text()
                    loc('#refitModel').select_option('stretch')
                    loc('#refitPlan').click()
                    assert loc('#allocation').evaluate('e=>e===document.activeElement')
                    assert '14,605' in loc('#planFeasible').inner_text()
                    assert '92.92%' in loc('#planBest').inner_text()
                    assert '65.83%' in loc('#planComparison').inner_text()
                    assert loc('#planCounts i').count()==9
                    assert loc('#planFrontier button').count()==8
                    check()
                    snap(lang+'-allocation-'+str(width))
                    loc('#planNoise').select_option('observed')
                    assert '81.84%' in loc('#planBest').inner_text()
                    loc('#planUse').click()
                    assert '81.84%' in loc('#planComparison').inner_text()
                    loc('#planFrontier button[aria-pressed=true]').press('End')
                    assert loc('#planVerdict.plan-short').count()==1
                    loc('#planReset').click()
                    assert loc('#planVerdict.plan-short').count()==0
                    loc('#planFrom').select_option('0')
                    loc('#planTo').select_option('0')
                    assert loc('#planMove').is_disabled()
                    loc('#planTo').select_option('8')
                    loc('#planMove').click()
                    assert loc('#planCounts b').last.inner_text()=='2'
                    assert loc('#planFrom option').first.is_disabled()
                    loc('#planReset').click()
                    loc('#planNoise').select_option('equal')
                    loc('#planFrontier button').nth(3).click()
                    page.keyboard.press('Control+k')
                    loc('#findLab').fill('witness')
                    page.keyboard.press('Enter')
                    assert loc('#proofLab').evaluate('e=>e===document.activeElement')
                    assert loc('#witnessCases button').count()==6
                    assert loc('#witnessActions button').count()==5
                    assert loc('#witnessFault.fault-visible').count()==1
                    assert loc('#witnessPlot path[stroke-width="2.5"]').count()==8
                    check()
                    snap(lang+'-proof-'+str(width))
                    loc('#witnessTrip').click()
                    assert loc('#witnessCursor').input_value()=='3'
                    loc('#witnessActions [data-action="pause"]').click()
                    assert loc('#witnessTrip').is_disabled()
                    assert loc('#witnessCut').is_disabled()
                    assert loc('#witnessFaultEdge').is_disabled()
                    assert not loc('#witnessDifference').is_disabled()
                    assert loc('#witnessPlot path[stroke-dasharray]').count()>0
                    loc('#witnessUndo').click()
                    loc('#witnessFaultEdge').click()
                    assert loc('#witnessCursor').input_value()=='4'
                    loc('#witnessCases [data-trace="delay511"]').click()
                    assert loc('#witnessCursor').input_value()=='514'
                    loc('#witnessCursor').press('Home')
                    assert loc('#witnessActions button:disabled').count()==5
                    loc('#witnessCut').click()
                    assert '514' in loc('#witnessEdge').inner_text()
                    loc('#witnessCases [data-trace="index255"]').click()
                    assert loc('#witnessMetrics b').first.inner_text()=='256'
                    assert loc('#witnessMetrics b').nth(2).inner_text()=='255'
                    loc('#witnessCases [data-trace="overflow257"]').click()
                    assert loc('#witnessMetrics b').last.inner_text()=='1'
                    loc('#witnessCases [data-trace="priority"]').click()
                    assert '511' in loc('#witnessConfig').inner_text()
                    loc('#witnessCases [data-trace="delay1"]').click()
                    loc('#atlasPrevious').click()
                    assert '1,768' in loc('#atlasBin').inner_text()
                    loc('#atlasNext').click()
                    assert '1,757' in loc('#atlasBin').inner_text()
                    loc('#atlasCells button[aria-pressed=true]').press('Home')
                    assert '2,161,581' in loc('#atlasCounts').inner_text()
                    assert loc('#atlasReplay button').count()==1
                    loc('#atlasCells button[aria-pressed=true]').press('End')
                    assert '314,533' in loc('#atlasCounts').inner_text()
                    loc('#atlasFast').click()
                    assert loc('#atlasChart button').count()==1
                    loc('#atlasPhase').select_option('31')
                    assert '8,192' in loc('#atlasStatus').inner_text()
                    loc('#atlasA').select_option('3')
                    assert loc('#atlasB').input_value()=='1'
                    loc('#atlasBounds').click()
                    loc('#atlas-dampingMin').select_option('250')
                    loc('#atlas-dampingMax').select_option('1')
                    assert loc('#atlas-dampingMin').input_value()=='1'
                    check()
                    loc('#atlasBounds').click()
                    loc('#atlasReset').click()
                    loc('#atlasReplay button').last.click()
                    assert loc('#cmpId').input_value()=='23248'
                    assert loc('#cmpPhases button').nth(14).get_attribute('aria-pressed')=='true'
                    loc('#senseRemove').click()
                    loc('#senseBack').click()
                    assert loc('#comparison').evaluate('e=>e===document.activeElement')
                    loc('#cmpPhases button').nth(14).press('ArrowLeft')
                    assert loc('#cmpPhases button').nth(13).get_attribute('aria-pressed')=='true'
                    assert loc('#cmpPhases button').nth(13).get_attribute('class')=='both'
                    loc('#cmpId').fill('1234567')
                    loc('#cmpId').press('Enter')
                    assert loc('#cmpId').get_attribute('aria-invalid')=='true'
                    assert '23248' in loc('#cmpSetup').inner_text()
                    loc('#cmpId').fill('262143')
                    loc('#cmpId').press('Enter')
                    assert '262143' in loc('#cmpSetup').inner_text()
                    loc('#cmpLeft').select_option('3')
                    assert loc('#cmpRight').input_value()=='1'
                    loc('#cmpSlow').click()
                    loc('#cmpReplay button').last.click()
                    assert '15.6009' in loc('#rcOutcome').inner_text()
                    assert loc('#cutRule').input_value()=='3'
                    assert loc('#rcTicks').input_value()=='16'
                    loc('#cmpFast').click()
                    loc('#phaseExample').click()
                    assert '8.3203' in loc('#phaseVerdict').inner_text()
                    assert loc('#phaseCells button.tripped').count()==8
                    assert loc('#flipRows button').count()==38
                    assert loc('#clockPair tbody tr').count()==4
                    assert '1535' in loc('#clockPair .broken').inner_text()
                    loc('#phaseCells button').nth(10).focus()
                    page.keyboard.press('ArrowLeft')
                    assert loc('#phaseIndex').input_value()=='9'
                    page.keyboard.press('ArrowRight')
                    assert loc('#phaseIndex').input_value()=='10'
                    page.evaluate("document.getElementById('phaseLab').scrollIntoView()")
                    check()
                    snap(lang+'-phase-'+str(width))
                    loc('#swapPhase').click()
                    assert loc('#phaseIndex').input_value()=='9'
                    assert loc('#phaseVerdict').inner_text()==('漏报' if lang=='zh-CN' else 'Miss')
                    loc('#phaseCells button').nth(18).click()
                    assert loc('#clockPair .broken').inner_text()==('无采样' if lang=='zh-CN' else 'No clock')
                    loc('#flipRows button').first.click()
                    assert loc('#phaseIndex').input_value()=='4'
                    assert loc('#parasiticPct').input_value()=='0'
                    assert loc('#bandwidthRatio').input_value()=='0'
                    assert loc('#voltagePct').input_value()=='102'
                    assert loc('#phaseVerdict').inner_text()==('漏报' if lang=='zh-CN' else 'Miss')
                    loc('#pairProfiles button').last.click()
                    loc('#pairFilter').select_option('newMiss')
                    assert '3434' in loc('#pairHeading').inner_text()
                    assert '608' in loc('#pairHeading').inner_text()
                    loc('#pairNext').click()
                    assert loc('#pairIndex').inner_text()=='2 / 3434'
                    loc('#pairBack').click()
                    page.evaluate("document.getElementById('paired').scrollIntoView()")
                    check()
                    snap(lang+'-paired-'+str(width))
                    loc('#pairReplay button').last.click()
                    assert loc('#phaseVerdict').inner_text()==('漏报' if lang=='zh-CN' else 'Miss')
                    assert loc('#parasiticPct').input_value()=='25'
                    assert loc('#bandwidthRatio').input_value()=='1'
                    loc('#pairReplay button').first.click()
                    assert loc('#parasiticPct').input_value()=='0'
                    assert loc('#bandwidthRatio').input_value()=='0'
                    assert 'µs' in loc('#phaseVerdict').inner_text()
                    loc('#pairProfiles button').first.click()
                    assert '691' in loc('#pairHeading').inner_text()
                    loc('#pairFilter').select_option('suppressed')
                    assert loc('#pairIndex').inner_text()=='1 / 544'
                    change('pairHold',16)
                    assert loc('#phaseHold').input_value()=='16'
                    assert loc('#pairFilter').input_value()!='suppressed'
                    loc('#reset').click()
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
            loc('#phaseExample').click()
            for btn,name in [('phaseSave','readout.json'),('phaseExport','phases.csv'),('phaseClocks','clocks.csv'),('flipExport','flips.csv')]:
                with page.expect_download() as info: loc('#'+btn).click()
                assert info.value.suggested_filename=='PullInLab-'+name
                info.value.save_as(temp/name)
            assert json.loads((temp/'readout.json').read_text())==json.loads((ROOT/'examples/readout.json').read_text())
            for kind in ['phases','clocks']:
                assert (temp/(kind+'.csv')).read_bytes()==subprocess.check_output(
                    ['node','tools/run.mjs','examples/readout.json','--'+kind],cwd=ROOT)
            assert len((temp/'flips.csv').read_text().splitlines())==39
            with page.expect_download() as info: loc('#pairExport').click()
            info.value.save_as(temp/'paired.csv')
            assert (temp/'paired.csv').read_bytes()==subprocess.check_output(
                ['node','tools/paired.mjs','--csv','4'],cwd=ROOT)
            with page.expect_download() as info: loc('#designExport').click()
            info.value.save_as(temp/'design.csv')
            assert (temp/'design.csv').read_bytes()==subprocess.check_output(
                ['node','tools/design.mjs','--csv','3','0.625','5'],cwd=ROOT)
            loc('#noiseRule').select_option('0')
            loc('#noiseExample').click()
            with page.expect_download() as info: loc('#noiseExport').click()
            info.value.save_as(temp/'noise.csv')
            assert (temp/'noise.csv').read_bytes()==subprocess.check_output(
                ['node','tools/noise.mjs','--example','0','--csv'],cwd=ROOT)
            loc('#cutExample').click()
            with page.expect_download() as info: loc('#cutExport').click()
            info.value.save_as(temp/'cutoff.csv')
            assert (temp/'cutoff.csv').read_bytes()==subprocess.check_output(
                ['node','tools/cutoff.mjs','--rule','0','--delay','32','--example','coastHit','--csv'],cwd=ROOT)
            loc('#rcExample').click()
            with page.expect_download() as info: loc('#rcExport').click()
            info.value.save_as(temp/'discharge.csv')
            assert (temp/'discharge.csv').read_bytes()==subprocess.check_output(
                ['node','tools/discharge.mjs','--rc','32','--shunt','25','--example','lost','--csv'],cwd=ROOT)
            loc('#cmpSlow').click()
            with page.expect_download() as info: loc('#cmpExport').click()
            info.value.save_as(temp/'comparison.csv')
            assert (temp/'comparison.csv').read_bytes()==subprocess.check_output(
                ['node','tools/comparison.mjs','--id','23248','--phase','14','--csv'],cwd=ROOT)
            loc('#senseRemove').click()
            with page.expect_download() as info: loc('#senseExport').click()
            info.value.save_as(temp/'sensitivity.csv')
            assert (temp/'sensitivity.csv').read_bytes()==subprocess.check_output(
                ['node','tools/sensitivity.mjs','--csv'],cwd=ROOT)
            loc('#senseSide').select_option('left')
            loc('#senseMap button').nth(4).click()
            loc('#atlasReset').click()
            with page.expect_download() as info: loc('#atlasExport').click()
            info.value.save_as(temp/'atlas.csv')
            assert (temp/'atlas.csv').read_bytes()==subprocess.check_output(
                ['node','tools/atlas.mjs','--csv'],cwd=ROOT)
            loc('#atlasSlow').click()
            loc('#beamModels button').last.click()
            loc('#beamLengths button').last.click()
            loc('#repeatMax').click()
            loc('#flexModel').select_option('stress')
            loc('#flexLength').select_option('300')
            loc('#flexOrders button').last.click()
            change('flexCursor',52)
            loc('#refitModel').select_option('stress')
            loc('#refitOrder').select_option('4')
            loc('#refitErrorChart button').last.click()
            loc('#planNoise').select_option('observed')
            loc('#planFrontier button').nth(4).click()
            loc('#planUse').click()
            loc('#witnessCases [data-trace="delay511"]').click()
            change('witnessCursor',89)
            loc('#witnessActions [data-action="arm"]').click()
            loc('#witnessNext').click()
            with page.expect_download() as info: loc('#witnessExport').click()
            info.value.save_as(temp/'witness.csv')
            assert (temp/'witness.csv').read_bytes()==subprocess.check_output(
                ['node','tools/witness.mjs','--trace','delay511','--editEdge','89','--action','arm','--csv'],cwd=ROOT)
            for key,opts in [('refit',[]),('plan',['--plan','--noise','observed','--counts','3,0,1,0,1,1,1,0,2'])]:
                with page.expect_download() as info: loc('#'+key+'Export').click()
                info.value.save_as(temp/(key+'.csv'))
                assert (temp/(key+'.csv')).read_bytes()==subprocess.check_output(
                    ['node','tools/refit.mjs',*opts,'--csv'],cwd=ROOT)
            with page.expect_download() as info: loc('#flexExport').click()
            info.value.save_as(temp/'flex.csv')
            assert (temp/'flex.csv').read_bytes()==subprocess.check_output(
                ['node','tools/flex.mjs','--model','stress','--lengthUm','300','--order','12','--csv'],cwd=ROOT)
            for key,opts in [('beam',[]),('repeat',['--combination','124'])]:
                with page.expect_download() as info: loc('#'+key+'Export').click()
                info.value.save_as(temp/(key+'.csv'))
                assert (temp/(key+'.csv')).read_bytes()==subprocess.check_output(
                    ['node','tools/beam.mjs',*opts,'--csv'],cwd=ROOT)
            loc('#uartLate').click()
            with page.expect_download() as info: loc('#uartExport').click()
            info.value.save_as(temp/'uart.csv')
            assert (temp/'uart.csv').read_bytes()==subprocess.check_output(
                ['node','tools/uart.mjs','--errorPpm=-43751','--csv'],cwd=ROOT)
            loc('#uartPhase').select_option('7')
            loc('#uartGo').click()
            loc('#uartFirst').click()
            assert '#442' in loc('#uartReadout').inner_text()
            loc('#atlasAxis').select_option('damping')
            loc('#atlasChart button').nth(5).click()
            loc('#phaseExample').click()
            loc('#phaseClear').click()
            assert loc('#phaseIndex').input_value()=='0'
            loc('#file').set_input_files(temp/'readout.json')
            loc('#phaseMessage').get_by_text('已载入',exact=False).wait_for()
            assert '8.3203' in loc('#phaseVerdict').inner_text()
            loc('#phaseDrive [data-name="ramp"]').click()
            assert loc('#phaseDrive [data-name="ramp"]').get_attribute('aria-pressed')=='true'
            change('phaseHold',16)
            assert loc('#holdSamples').input_value()=='16'
            assert loc('#flipRows button').count()==0
            loc('#reset').click()
            (temp/'bad.json').write_text('{"voltagepct":10}')
            loc('#file').set_input_files(temp/'bad.json')
            loc('#feedback').get_by_text('参数无效',exact=False).wait_for()
            assert loc('#voltagePct').input_value()=='96'
            loc('#phaseExample').click()
            loc('#pin').click()
            loc('#pin').click()
            assert loc('#pinCount').inner_text()=='1'
            change('phaseIndex',9)
            loc('#pin').click()
            select('sensor')
            select('ramp')
            change('time',42)
            loc('#designFront').select_option('1')
            loc('#designLead').select_option('3')
            change('designCode',1536)
            change('designHold',4)
            loc('#noiseAmp').select_option('8')
            loc('#noiseRule').select_option('1')
            loc('#cutRule').select_option('3')
            loc('#cutDelay').select_option('96')
            loc('#rcTicks').select_option('256')
            loc('#rcShunt').select_option('100')
            loc('#pairProfiles button').last.click()
            loc('#pairFilter').select_option('newMiss')
            loc('#pairNext').click()
            loc('#projectButton').click()
            assert loc('#pinBoard>div').count()==2
            assert '漏报' in loc('#pinBoard>div').last.inner_text()
            with page.expect_download() as info: loc('#projectSave').click()
            info.value.save_as(temp/'project.json')
            data=json.loads((temp/'project.json').read_bytes())
            assert data['comparison']==dict(profile=3,change='newMiss',index=1)
            assert data['design']==dict(profile=1,leadUs=1.25,capPct=5,index=111)
            assert data['noise']==dict(rule=1,amplitude=8)
            assert data['format']=='PullInLab/41' and data['single'] is False and data['lesson'] is None
            assert data['cutoff']==dict(rule=3,delay=96)
            assert data['witness']==dict(trace='delay511',edge=90,edit=dict(edge=89,action='arm'))
            assert data['refit']==dict(model='stress',lengthUm=300,order=4)
            assert data['allocation']==dict(noise='observed',minimum=6,counts=[3,0,1,0,1,1,1,0,2])
            assert data['flex']==dict(model='stress',lengthUm=300,order=12,midpointPct=52)
            assert data['beam']==dict(model='stretch',lengthUm=300) and data['repeatId']==124
            assert data['uart']==dict(errorPpm=-43751,phase=7,byte=442)
            assert data['atlas']['settings']['riseMin']==13
            assert data['atlas']['axis']=='damping' and data['atlas']['bin']==5
            assert data['sensitivity']==dict(side='left',clock=4)
            assert data['policies']==dict(id=23248,phase=14,left=1,right=3,load=16,delay=32)
            assert data['discharge']==dict(rcTicks=256,shuntPct=100)
            assert data['display']['tick']==42 and data['display']['view']=='sensor'
            assert data['display']['drive']=='ramp'
            assert [pin['phase'] for pin in data['pins']]==[10,9]
            loc('#projectLink').click()
            fragment=loc('#projectURL').input_value()
            assert fragment.startswith('#project=') and 'file:' not in fragment
            loc('#pinBoard>div').first.locator('button').last.click()
            assert loc('#pinCount').inner_text()=='1'
            assert loc('#shareBox').is_hidden()
            page.keyboard.press('Escape')
            loc('#cmpFast').click()
            loc('#atlasReset').click()
            loc('#uartMatched').click()
            loc('#beamModels button').first.click()
            loc('#beamLengths button').first.click()
            loc('#repeatMin').click()
            loc('#flexModel').select_option('stretch')
            loc('#flexLength').select_option('240')
            loc('#flexOrders button').first.click()
            loc('#flexPeak').click()
            loc('#refitModel').select_option('stretch')
            loc('#refitOrder').select_option('1')
            loc('#refitErrorChart button').first.click()
            loc('#planNoise').select_option('equal')
            loc('#planReset').click()
            loc('#planFrontier button').first.click()
            loc('#witnessCases [data-trace="delay0"]').click()
            loc('#rcExample').click()
            loc('#cutExample').click()
            loc('#noiseExample').click()
            loc('#designExample').click()
            loc('#reset').click()
            loc('#projectButton').click()
            with page.expect_file_chooser() as chooser: loc('#projectLoad').click()
            chooser.value.set_files(temp/'project.json')
            loc('#project').wait_for(state='hidden')
            assert loc('#pinCount').inner_text()=='2'
            assert loc('#phaseIndex').input_value()=='9'
            assert loc('#time').input_value()=='42'
            assert loc('#pairIndex').inner_text()=='2 / 3434'
            assert loc('#designCode').input_value()=='1536'
            assert loc('#designHold').input_value()=='4'
            assert loc('#noiseAmp').input_value()=='8'
            assert loc('#noiseRule').input_value()=='1'
            assert loc('#cutRule').input_value()=='3'
            assert loc('#cutDelay').input_value()=='96'
            assert loc('#rcShunt').input_value()=='100'
            assert loc('#rcTicks').input_value()=='256'
            assert loc('#cmpId').input_value()=='23248'
            assert loc('#senseSide').input_value()=='left'
            assert loc('#atlasAxis').input_value()=='damping'
            assert loc('#uartPhase').input_value()=='7'
            assert '300 µm' in loc('#beamSelection').inner_text()
            assert loc('#beamModels button').last.get_attribute('aria-pressed')=='true'
            assert loc('#repeatId').input_value()=='124'
            assert loc('#flexModel').input_value()=='stress'
            assert loc('#flexLength').input_value()=='300'
            assert loc('#flexOrders button').last.get_attribute('aria-pressed')=='true'
            assert loc('#flexCursor').input_value()=='52'
            assert loc('#refitModel').input_value()=='stress'
            assert loc('#refitOrder').input_value()=='4'
            assert '300 µm' in loc('#refitSelection').inner_text()
            assert loc('#planNoise').input_value()=='observed'
            assert loc('#planFrontier button').nth(4).get_attribute('aria-pressed')=='true'
            assert '73.65%' in loc('#planComparison').inner_text()
            assert loc('#witnessCursor').input_value()=='90'
            assert '#89' in loc('#witnessResult').inner_text()
            assert loc('#witnessCut').is_disabled()
            assert '#442' in loc('#uartReadout').inner_text()
            assert loc('#atlasChart button').nth(5).get_attribute('aria-pressed')=='true'
            assert '#4 ' in loc('#senseOutcome').inner_text()
            assert page.evaluate('snapshotProject()')==data
            data['pins'][1]['phase']=32
            data['readout']['config']['voltagePct']=0
            (temp/'invalid-project.json').write_text(json.dumps(data))
            loc('#file').set_input_files(temp/'invalid-project.json')
            loc('#feedback').get_by_text('参数无效',exact=False).wait_for()
            assert loc('#voltagePct').input_value()=='96'
            assert loc('#phaseIndex').input_value()=='9'
            page.goto(start.as_uri()+fragment)
            page.reload()
            loc('#pairIndex').get_by_text('2 / 3434',exact=True).wait_for()
            assert loc('#pinCount').inner_text()=='2'
            loc('#projectButton').click()
            loc('#pinBoard>div').first.locator('button').first.click()
            assert loc('#phaseIndex').input_value()=='10'
            assert loc('#project').is_hidden()
        check()
        print('offline, exports, settings, chart and time controls passed')
        verify_sections()
        return verify_lessons()

    try:
        mode=sys.argv[3] if len(sys.argv)>3 else 'all'
        if mode not in ('base','labs','all') or len(sys.argv)>4:
            raise SystemExit('Expected EDGE [HTML [base|labs|all]]')
        def identity():
            return dict(html=sha256(start.read_bytes()).hexdigest(),edge=b.version,
                        script=sha256(Path(__file__).read_bytes()).hexdigest())
        binding=identity()
        base=out/'browser-base.json'
        if mode!='labs':
            exercise_count=verify_base()
            if identity()!=binding or errors:
                raise ValueError('Base suite changed during validation or logged errors')
            if mode=='base':
                base.write_text(json.dumps(dict(binding=binding,exerciseCount=exercise_count))+'\n',encoding='utf-8')
                print('Base browser validation complete',flush=True)
                raise SystemExit(0)
        verify_supply()
        verify_recovery()
        verify_link()
        verify_faults()
        verify_meter()
        verify_loading()
        verify_dual()
        verify_decoder()
        verify_burst()
        verify_envelope()
        verify_tube()
        verify_observer()
        verify_diagnosis()
        verify_endurance()
        verify_spectrum()
        verify_ring()
        verify_barrier()
        verify_robust()
        verify_guard()
        verify_fold()
        verify_pulse()
        verify_port()
        verify_packed()
        verify_gate()
        verify_duration()
        verify_ratio()
        verify_notebook()
        verify_routes()
        if identity()!=binding or errors:
            raise ValueError('Lab suite changed during validation or logged errors')
        # Independent runs can overlap. Combine only once the identical base suite has passed.
        if mode=='labs':
            record=json.loads(base.read_bytes())
            if record['binding']!=binding:
                raise ValueError('Base checks used different HTML, test source or Edge')
            exercise_count=record['exerciseCount']
        evidence = dict(htmlSha256=binding['html'],edge=b.version,
                        languages=LANGUAGES,widths=WIDTHS,offline=True,errors=errors,
                        pairedReplayWidths=[1440,390,320],pairedCsvMatches=True,
                        projectRoundTrip=True,fragmentReplay=True,keyboardNavigation=True,
                        focusNavigation=True,topicFilters=True,legacyProject=True,
                        exerciseCount=exercise_count,exerciseReplay=True,exerciseUndo=True,
                        supplyReplay=True,supplyCsvMatches=True,
                        recoveryReplay=True,recoveryCsvMatches=True,
                        linkReplay=True,linkCsvMatches=True,linkDeferredNavigation=True,
                        faultReplay=True,faultCsvMatches=True,
                        meterReplay=True,meterCsvMatches=True,
                        loadingReplay=True,loadingCsvMatches=True,
                        dualReplay=True,dualCsvMatches=True,
                        decoderReplay=True,decoderCsvMatches=True,burstReplay=True,burstCsvMatches=True,
                        envelopeReplay=True,envelopeCsvMatches=True,tubeReplay=True,tubeCsvMatches=True,observerReplay=True,observerCsvMatches=True,diagnosisReplay=True,diagnosisCsvMatches=True,enduranceReplay=True,enduranceCsvMatches=True,pairedEndurance=True,prefixReplay=True,spectrumReplay=True,spectrumCsvMatches=True,ringReplay=True,ringCsvMatches=True,barrierReplay=True,barrierCsvMatches=True,robustReplay=True,robustCsvMatches=True,guardReplay=True,guardCsvMatches=True,foldReplay=True,foldCsvMatches=True,pulseReplay=True,pulseCsvMatches=True,portReplay=True,portCsvMatches=True,packedReplay=True,packedCsvMatches=True,gateReplay=True,gateCsvMatches=True,durationReplay=True,durationCsvMatches=True,ratioReplay=True,ratioCsvMatches=True,notebookReplay=True,notebookCsvMatches=True,routeNavigation=True,
                        designCsvMatches=True,designReplay=True,noiseCsvMatches=True,noiseReplay=True,
                        cutoffCsvMatches=True,cutoffReplay=True,dischargeCsvMatches=True,dischargeReplay=True,
                        comparisonCsvMatches=True,comparisonReplay=True,sensitivityCsvMatches=True,
                        sensitivityReplay=True,atlasCsvMatches=True,atlasReplay=True,uartCsvMatches=True,uartReplay=True,
                        beamCsvMatches=True,repeatCsvMatches=True,beamReplay=True,repeatReplay=True,
                        flexCsvMatches=True,flexReplay=True,uniqueIds=True,refitReplay=True,planReplay=True,
                        refitCsvMatches=True,planCsvMatches=True,witnessCsvMatches=True,witnessReplay=True)
        (out/'browser.json').write_text(json.dumps(evidence,indent=2)+'\n',encoding='utf-8')
    except Exception:
        print('browser errors:',errors[:4],flush=True)
        snap('error')
        raise
    finally:
        b.close()
