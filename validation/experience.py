"""Compare three independent offline entry points. Pass the existing 018 and 019 HTML files explicitly."""
import argparse
import json
from pathlib import Path
from statistics import median
from hashlib import sha256
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
for arg in ('edge','echo','lane','pull'):
    parser.add_argument(arg,type=Path)
parser.add_argument('--trials',type=int,default=3)
args=parser.parse_args()
if args.edge.resolve(strict=True).name!='msedge.exe' or args.trials<3:
    raise SystemExit('Provide msedge.exe and at least three trials')
entries=[
    ('018',args.echo,'[data-action="language"]'),
    ('019',args.lane,'[data-do="lang"]'),
    ('020',args.pull,'#lang')
]
docs={name:sha256(file.read_bytes()).hexdigest() for name,file,_ in entries}
rows=[]
out=Path(__file__).resolve().parents[1]/'out'
out.mkdir(exist_ok=True)
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=str(args.edge.resolve()),headless=True)
    version=browser.version
    try:
        for width,height in [(1366,768),(390,844)]:
            for iteration in range(args.trials):
                for j in range(len(entries)):
                    name,entry,lang=entries[(iteration+j)%len(entries)]
                    ctx=browser.new_context(offline=True,viewport=dict(width=width,height=height),
                                            reduced_motion='reduce',device_scale_factor=1)
                    page=ctx.new_page()
                    errors=[]
                    page.on('pageerror',lambda e:errors.append(str(e)))
                    page.on('request',lambda r:errors.append(r.url) if r.url.startswith(('http:','https:')) else None)
                    page.goto(entry.resolve(strict=True).as_uri())
                    page.wait_for_timeout(750)
                    data=page.evaluate("""()=>{
                        const nav=performance.getEntriesByType('navigation')[0]
                        const fcp=performance.getEntriesByName('first-contentful-paint')[0]
                        return {height:document.documentElement.scrollHeight,width:document.documentElement.scrollWidth,
                                load:nav.loadEventEnd,paint:fcp.startTime,nodes:document.querySelectorAll('*').length}
                    }""")
                    assert data['width']==width and data['load']>0,(name,data)
                    if iteration==0:
                        page.screenshot(path=out/f'compare-{name}-{width}.png')
                    # Dispatch the same language switch, then wait for two animation frames.
                    # Includes layout and frame scheduling, excludes Playwright input overhead.
                    control=page.locator(lang+':visible').first
                    data['language']=control.evaluate("""el=>new Promise(resolve=>{
                        const t=performance.now()
                        el.click()
                        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now()-t)))
                    })""")
                    assert page.locator('html').get_attribute('lang')=='en' and not errors,(name,errors)
                    rows.append(dict(project=name,viewport=width,iteration=iteration,**data))
                    print(name,width,iteration,round(data['load']),round(data['language']),flush=True)
                    ctx.close()
    finally:
        browser.close()
for name,path,_ in entries:
    assert docs[name]==sha256(path.read_bytes()).hexdigest()
summary=[]
for width in [1366,390]:
    for name,_,_ in entries:
        items=[r for r in rows if r['project']==name and r['viewport']==width]
        summary.append(dict(project=name,viewport=width,**{key:round(median(r[key] for r in items),1)
                            for key in ['height','nodes','load','paint','language']}))
result=dict(edge=version,offline=True,trials=args.trials,sha256=docs,summary=summary,samples=rows)
(out/'experience.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps(summary))
