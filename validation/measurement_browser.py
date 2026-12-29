"""Exercise CSV overlay and residual exports on an explicit offline Edge binary."""
import argparse
import csv
import io
import json
from hashlib import sha256
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check(page, width, language):
    page.set_viewport_size(dict(width=width, height=860))
    loc = page.locator
    if loc('html').get_attribute('lang') != language:
        loc('#lang').click()
    assert loc('html').get_attribute('lang') == language

    def report():
        return page.evaluate('()=>externalReportData()')

    def choose(name, data):
        loc('#measurementFile').set_input_files(dict(name=name, mimeType='text/csv', buffer=data))

    def close():
        page.keyboard.press('Escape')
        loc('#measurementDialog').wait_for(state='detached')

    def layout():
        assert loc('#measurementChart svg').count() == 1
        assert loc('#measurementDialog').evaluate('(d)=>d.scrollWidth<=d.clientWidth+1')
        assert page.evaluate('()=>document.body.scrollWidth<=innerWidth')

    assert report() is None
    loc('#measurementOpen').click()
    loc('#measurementDemo').click()
    original = report()
    assert original['source'] == 'synthetic' and original['matched'] == 14
    assert abs(original['rmse'] - .005) < 1e-9
    assert abs(original['timeRmse'] - .00753324706739) < 1e-10
    assert original['coveredUs'] == 8.125 and original['largestGapUs'] == .625
    assert '0.00753325' in loc('#measurementIntegral').inner_text()
    loc('#measurementGap').fill('0.5')
    loc('#measurementApply').click()
    assert report()['timeRmse'] is None and report()['skippedGaps'] == 13
    assert report()['matched'] == 14 and report()['coveredUs'] == 0
    assert loc('#measurementChart path[stroke-dasharray]').get_attribute('d').count('M') == 14
    loc('#measurementGap').fill('0')
    loc('#measurementApply').click()
    assert loc('#measurementStatus.measurementError').is_visible()
    loc('#measurementDiscard').click()
    assert loc('#measurementGap').input_value() == '0.5'
    loc('#measurementGap').fill('')
    loc('#measurementApply').click()
    assert report() == original
    layout()
    loc('#measurementCursor').press('Home')
    assert loc('#measurementCursor').input_value() == '0'
    assert '0.005' in loc('#measurementReading').inner_text()
    with page.expect_download() as demo:
        loc('#measurementTemplate').click()
    assert demo.value.path().read_bytes() == (ROOT / 'examples/synthetic-displacement.csv').read_bytes()
    close()

    loc('#presets [data-name="damped"]').click()
    loc('#measurementOpen').click()
    damped = report()
    assert damped['rmse'] > .01
    close()
    fragment = page.evaluate('projectFragment(snapshotProject(),PAIR_DATA)')
    loc('#presets [data-name="split"]').click()
    loc('#measurementOpen').click()
    previous = loc('#measurementChart').inner_html()
    assert report() == original
    loc('#measurementReport').click()
    loc('#reportPreview').wait_for()
    page.evaluate('(fragment)=>{location.hash=fragment}',fragment)
    loc('#measurementDialog').wait_for(state='detached')
    assert loc('#reportDialog').is_hidden()
    loc('#measurementOpen').click()
    assert report() == damped and loc('#measurementChart').inner_html() != previous
    with page.expect_download() as restored:
        loc('#measurementDownload').click()
    rows = list(csv.reader(io.StringIO(restored.value.path().read_text(encoding='utf8'))))
    residuals = [float(row[6]) for row in rows[1:] if row[7]=='1']
    assert len(residuals) == damped['matched']
    assert abs((sum(r*r for r in residuals)/len(residuals))**.5-damped['rmse']) < 1e-9
    close()
    loc('#presets [data-name="split"]').click()
    loc('#measurementOpen').click()
    assert report() == original

    choose('instrument.csv', b'"d,nm","time (ns)"\n1,0\n2,500\n3,650\n')
    loc('#measurementName').filter(has_text='instrument.csv').wait_for()
    assert loc('#measurementOutput').is_hidden()
    assert report() == original
    for name, value in [('TimeColumn', '1'), ('TimeUnit', 'ns'), ('ValueColumn', '0'), ('ValueUnit', 'nm')]:
        loc('#measurement' + name).select_option(value)
    loc('#measurementApply').click()
    applied = report()
    assert applied['source'] == 'file' and applied['count'] == 3 and applied['endUs'] == .65
    assert 'instrument.csv' not in json.dumps(applied)
    assert page.evaluate('()=>!JSON.stringify(snapshotProject()).includes("instrument.csv")')
    layout()
    with page.expect_download() as download:
        loc('#measurementDownload').click()
    fields = list(csv.reader(io.StringIO(download.value.path().read_text(encoding='utf8'))))
    assert len(fields) == 4 and fields[1] == ['2', 'step', '0', '0', '0.001', '0', '0.001', '1']

    choose('bad.csv', b'time_us,displacement_um\n1,0\n1,0\n')
    loc('#measurementStatus.measurementError').wait_for()
    assert '3' in loc('#measurementStatus').inner_text()
    assert applied == report()
    loc('#measurementDiscard').click()
    loc('#measurementOffset').fill('500')
    loc('#measurementApply').click()
    assert report()['matched'] == 0 and report()['rmse'] is None
    close()
    loc('#measurementOpen').click()
    assert report()['matched'] == 0
    loc('#measurementRemove').click()
    assert report() is None
    close()

    with page.expect_download() as travel:
        loc('#export').click()
    loc('#measurementOpen').click()
    choose('traces.csv', travel.value.path().read_bytes())
    loc('#measurementOutput').wait_for()
    assert report()['rmse'] == 0 and report()['drive'] == 'step'
    loc('#measurementDrive').select_option('ramp')
    loc('#measurementApply').click()
    assert report()['rmse'] == 0 and report()['drive'] == 'ramp'
    assert report()['timeRmse'] == 0 and abs(report()['coverage'] - 1) < 1e-12
    layout()
    loc('#measurementRemove').click()
    close()
    return dict(width=width, language=language, synthetic=original, mapped=applied, travelRoundTrip=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('edge', type=Path)
    parser.add_argument('page', type=Path, nargs='?', default=ROOT / 'docs/index.html')
    args = parser.parse_args()
    edge = args.edge.resolve(strict=True)
    if edge.name != 'msedge.exe' or not edge.is_file():
        parser.error('Pass the full path to msedge.exe')
    target = args.page.resolve(strict=True)
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=str(edge), headless=True)
        try:
            context = browser.new_context(offline=True, accept_downloads=True, reduced_motion='reduce')
            page = context.new_page()
            page.set_default_timeout(8000)
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text[:160]) if m.type == 'error' else None)
            page.on('request', lambda r: errors.append(r.url) if r.url.startswith(('https:', 'http:')) else None)
            page.goto(target.as_uri())
            cases = [check(page, width, lang) for width, lang in [(1366, 'zh-CN'), (320, 'en')]]
            assert not errors, errors[:5]
            print(json.dumps(dict(edge=browser.version, htmlSha256=sha256(target.read_bytes()).hexdigest(),
                                  offline=True, cases=cases, errors=errors), indent=2))
        finally:
            browser.close()


if __name__ == '__main__':
    main()
