"""Check the 46 report exports offline with an explicit Microsoft Edge executable."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import struct
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def download(page, selector):
    with page.expect_download() as event:
        page.locator(selector).click()
    item = event.value
    body = item.path().read_bytes()
    item.delete()
    return item.suggested_filename, body


def check_report(page, section, width):
    result = page.evaluate("""section => {
      jumpLab(section)
      const {report,canvas,png,html}=reportCapture()
      const d=new DOMParser().parseFromString(html,'text/html')
      const ctx=canvas.getContext('2d')
      const preview=document.createElement('canvas')
      preview.width=120
      preview.height=100
      const g=preview.getContext('2d')
      g.drawImage(canvas,0,0,120,100)
      const pixels=new Uint32Array(g.getImageData(0,15,120,50).data.buffer)
      const missing=report.readings.filter(id=>!el(section).contains(el(id)))
      return {
        active:report.section,width:canvas.width,height:canvas.height,colors:new Set(pixels).size,
        sectionInk:ctx.getImageData(0,0,1,1).data[3],readings:report.values.length,missing,
        image:d.querySelectorAll('img').length===1 && d.querySelector('img').getAttribute('src')===png,
        clean:!d.querySelector('script,iframe,object,a,svg,form,link,[onload],[onerror],[style]'),
        title:d.querySelector('h1').textContent===report.number+' · '+report.title,
        language:d.documentElement.lang,source:d.querySelector('footer').textContent.includes(report.source),
        settings:d.querySelectorAll('dt').length,bytes:png.length
      }
    }""", section)
    assert result['active'] == section and result['language'] == ('zh-CN' if width == 1400 else 'en'), result
    assert result['width'] >= 1200 and 500 <= result['height'] <= 6501 and result['bytes'] > 8000, result
    assert result['sectionInk'] == 255 and result['colors'] >= 8, result
    assert result['readings'] and not result['missing'] and result['settings'], result
    assert all(result[key] for key in ['clean', 'source', 'title', 'image']), result


def check_downloads(page):
    page.evaluate("jumpLab('experiment')")
    page.locator('#measurementOpen').click()
    page.locator('#measurementDemo').click()
    page.locator('#measurementReport').click()
    page.wait_for_selector('#reportPreview', state='visible')
    overlay_image = page.locator('#reportPreview').get_attribute('src')
    overlay_name, overlay_html = download(page, '#reportHtml')
    assert overlay_name == 'PullInLab-01-overlay.html'
    assert overlay_image.encode() in overlay_html and b'synthetic-displacement.csv' not in overlay_html
    assert b'measurement.' in overlay_html and b'<script' not in overlay_html
    assert all(key in overlay_html for key in [b'timeRmse', b'skippedGaps', b'coverage', b'timePeakUs'])
    page.locator('#reportClose').click()
    page.wait_for_selector('#measurementDialog', state='visible')
    page.keyboard.press('Escape')
    page.wait_for_selector('#measurementDialog', state='hidden')
    values = page.evaluate('externalReportData()')
    assert values['source'] == 'synthetic' and values['count'] == 14, values
    page.locator('#reportOpen').click()
    page.wait_for_selector('#reportPreview', state='visible')
    assert page.locator('#reportDialog').evaluate('(d)=>d.scrollWidth<=d.clientWidth+1')
    assert page.locator('#reportPng').is_enabled() and page.locator('#reportHtml').is_enabled()
    image = page.locator('#reportPreview').get_attribute('src')
    name, png = download(page, '#reportPng')
    assert name == 'PullInLab-01-experiment.png'
    assert png.startswith(b'\x89PNG\r\n\x1a\n')
    width, height = struct.unpack_from('>II', png, 16)
    assert width >= 1200 and height >= 500
    filename, data = download(page, '#reportHtml')
    assert filename == 'PullInLab-01-experiment.html'
    html = data.decode('utf-8')
    assert "script-src 'none'" in html and 'synthetic-displacement.csv' not in html
    assert image != overlay_image and image in html and base64.b64decode(image.split(',')[1]) == png
    assert not re.search(r'<(?:script|svg|object|iframe|link|form)\b', html, re.I)
    page.locator('#reportClose').click()
    with page.context.browser.new_context(offline=True, java_script_enabled=False) as isolated:
        frozen = isolated.new_page()
        requests = []
        frozen.on('request', lambda q: requests.append(q.url))
        frozen.set_content(html)
        assert frozen.locator('img').evaluate('(img)=>img.complete&&img.naturalWidth') == width
        assert not requests, requests
        fields = frozen.locator('dt').evaluate_all(
            '(nodes)=>Object.fromEntries(nodes.map(n=>[n.textContent,JSON.parse(n.nextElementSibling.textContent)]))')
        for k, value in values.items():
            assert fields[k] == value, (k, fields.get(k), value)
    # Use an actual file selection with two out-of-window rows. The report
    # contains the overlap statistics and never the local filename.
    page.locator('#measurementOpen').click()
    page.locator('#measurementFile').set_input_files({
        'name': 'private-source.csv', 'mimeType': 'text/csv',
        'buffer': b'time_us,displacement_um\n500,0.123456789\n501,0.25\n'
    })
    page.wait_for_function("()=>externalReportData()?.source==='file'")
    page.keyboard.press('Escape')
    page.wait_for_selector('#measurementDialog', state='hidden')
    external = page.evaluate("""()=>{
      const {html,report}=reportCapture()
      return [report.measurement,html.includes('private-source.csv'),html.includes('0.123456789')]
    }""")
    sample, filename_leaked, value_leaked = external
    assert not filename_leaked and not value_leaked
    assert sample['source']=='file' and sample['count']==sample['excluded']==2 and sample['rmse'] is None
    page.evaluate("jumpLab('beam')")
    assert page.evaluate('reportCapture().report.measurement===null')
    page.locator('#reportOpen').click()
    page.wait_for_selector('#reportPreview', state='visible')
    assert page.locator('#reportDialog').evaluate('(d)=>d.scrollWidth<=d.clientWidth+1')
    page.keyboard.press('Escape')
    page.wait_for_selector('#reportDialog', state='hidden')
    return len(data), len(png)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('edge', type=Path)
    parser.add_argument('html', type=Path, nargs='?', default=ROOT/'docs/index.html')
    args = parser.parse_args()
    edge, html = args.edge.resolve(), args.html.resolve()
    if edge.name != 'msedge.exe' or not edge.is_file() or not html.is_file():
        parser.error('Supply an existing msedge.exe and local HTML file')
    digest = hashlib.sha256(html.read_bytes()).hexdigest()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=str(edge), headless=True)
        ctx = browser.new_context(offline=True, reduced_motion='reduce', viewport={'width': 1400, 'height': 950})
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('request', lambda r: errors.append(r.url) if r.url.startswith(('http:', 'https:')) else None)
        page.on('console', lambda m: errors.append(m.text[:180]) if m.type == 'error' else None)
        page.set_default_timeout(12000)
        page.goto(html.as_uri())
        page.wait_for_selector('#enduranceRows tr', state='attached')
        page.evaluate("()=>{if(!singleSection)el('singleToggle').click()}")
        sections = page.evaluate('SECTIONS')
        assert len(sections) == 46
        sizes = []
        for width in (1400, 390):
            page.set_viewport_size({'width': width, 'height': 950})
            if width == 390:
                page.locator('#lang').click()
            for section in sections:
                check_report(page, section, width)
            sizes.append(check_downloads(page))
            assert not errors, errors[:3]
        assert hashlib.sha256(html.read_bytes()).hexdigest() == digest
        print(json.dumps(dict(edge=browser.version, htmlSha256=digest, sections=len(sections),
                              widths=[1400, 390], languages=['zh-CN', 'en'], htmlPngBytes=sizes)))
        browser.close()


if __name__ == '__main__':
    main()
