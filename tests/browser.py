"""Exercise the served, packaged instrument in Chromium: every front-panel control, the pack download with its
progress and the OPFS cache on a reload, and the AudioWorklet output against the offline render sample by sample."""
import argparse,json,os,shutil,sys,tempfile,threading
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from serve import Handler
class Quiet(Handler):
    def log_message(self,*args):pass
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--site',type=Path,default=ROOT);p.add_argument('--private-pack',type=Path)
p.add_argument('--output',type=Path,default=ROOT/'output'/'browser.json');p.add_argument('--pages',type=Path,help='the GitHub Pages folder (default: the site\'s docs/)');p.add_argument('--screenshot',type=Path)
a=p.parse_args();a.output.parent.mkdir(exist_ok=True,parents=True)
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(a.site.resolve())))
threading.Thread(target=server.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{server.server_port}/docs/'
LOADED="document.querySelector('#status').textContent.includes(' · ')||document.querySelector('#status').textContent.startsWith('ERROR')"
try:
    with sync_playwright() as manager,tempfile.TemporaryDirectory() as profile:
        # A persistent profile, as a visitor's browser has: OPFS keeps the decoded pack between visits.
        browser=manager.chromium.launch_persistent_context(profile,viewport={'width':1280,'height':860},
            executable_path=os.getenv('WORKSTATION_CHROMIUM') or (None if Path(manager.chromium.executable_path).exists() else shutil.which('chromium') or shutil.which('chromium-browser')),
            args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        # VERIFIED: (probe 2026-12-11) Chromium 151 opens Web MIDI only with both grants.
        browser.grant_permissions(['midi','midi-sysex']);page=browser.pages[0];errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        # Paths whose failure a check below provokes on purpose.
        allowed=[]
        optional=lambda m:any(m.location.get('url','').endswith(x) for x in allowed)
        page.on('console',lambda m:m.type=='error' and not optional(m) and errors.append('console: '+m.text))
        page.on('requestfailed',lambda r:errors.append(f'request failed: {r.url} {r.failure}'))
        lines=lambda:page.locator('.lcd-line').all_text_contents()
        def lcd(text,row=0,timeout=15000):
            page.wait_for_function("([t,r])=>document.querySelectorAll('.lcd-line')[r]?.textContent.includes(t)",arg=[text,row],timeout=timeout)
        def status(text,timeout=15000):
            page.wait_for_function("t=>document.querySelector('#status').textContent.includes(t)",arg=text,timeout=timeout)
        press=lambda k:page.click('#k-'+k)
        def voices():
            page.wait_for_function("parseInt(document.querySelector('#voices').textContent)>0",timeout=5000)
        def lit(k):return page.locator('#led-'+k).get_attribute('data-lit') is not None
        # The landing page lists the instruments; the LM-1 link opens its front panel.
        page.goto(url);page.click('a[href="lm1/"]');page.wait_for_url('**/docs/lm1/')
        page.wait_for_function(LOADED,timeout=60000)
        # The panel names the instrument at every width (checked again at 390 px below).
        if not page.locator('.lm1-name').is_visible() or page.locator('.lm1-name').inner_text()!='LM-1':raise ValueError('instrument name missing')
        first=page.locator('#status').inner_text()
        if first.startswith('ERROR'):raise ValueError(first)
        offered=page.locator('#collection option').all_text_contents()
        # Human requirement (2026-12-13): a local page offers exactly the collections of the published site, in its order.
        PUBLIC="async()=>(await (await fetch('assets/collections.json')).json()).map(c=>c.label)"
        public=page.evaluate(PUBLIC)
        if offered!=public or not {'Libre Studio','Community samples'}<=set(offered):raise ValueError(f'offered {offered}, published {public}')
        # A second visit reads the decoded pack from OPFS instead of the network.
        if 'cached' not in first:raise ValueError('the public pack was not cached: '+first)
        page.reload();page.wait_for_function(LOADED,timeout=60000)
        again=page.locator('#status').inner_text()
        if 'from the browser cache' not in again:raise ValueError('reload did not use the OPFS cache: '+again)
        cache=dict(first=first,reload=again)
        # A full handoff's private collections appear only when the address asks for them.
        if (a.site/'private'/'collections.json').exists():
            page.goto(url+'lm1/?private');page.wait_for_function(LOADED,timeout=60000)
            offered=page.locator('#collection option').all_text_contents()
        collections=len(offered);private='Supplied patches / libre PCM' in offered
        # Human layout requirement: no progress bar below the panel; right of Load card… the status sits left-aligned and
        # the oscillator count right-aligned on one line.
        tools=page.evaluate("""()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),o=r('#open'),s=r('#status'),v=r('#voices'),t=r('.lm1-tools');
          return {label:document.querySelector('#open').textContent,bars:document.querySelectorAll('progress').length,
            statusAfterButton:s.left-o.right,voicesRight:t.right-v.right,sameLine:Math.abs(s.top-v.top)<2&&v.left>s.left}}""")
        if tools['label']!='Load card…' or tools['bars'] or tools['statusAfterButton']<=0 or abs(tools['voicesRight'])>1 or not tools['sameLine']:
            raise ValueError(f'tool row layout: {tools}')
        library_shown=None
        if private:
            page.select_option('#collection',label='Supplied patches / libre PCM');status('Supplied patches / libre PCM ·',60000)
            press('start');voices();press('start')
            names=page.locator('#collection option').all_text_contents()
            library=next((n for n in names if n.startswith('LM-1 Library')),None)
            if library:
                page.select_option('#collection',label=library);status(library+' ·',180000);lcd('MULTI')
                if not lit('edit-prog'):raise ValueError('EDIT PROG lamp is out in multisound mode')
                press('up');page.keyboard.down('a');voices();page.keyboard.up('a')
                library_shown=dict(collection=library,display=lines())
            if 'LM-1 Originals' in offered:  # the private mix experiment (scripts/originals.py)
                page.select_option('#collection',label='LM-1 Originals');status('LM-1 Originals ·',120000)
                press('start');voices();press('start')
            page.select_option('#collection',label='Libre Studio');status('Libre Studio ·',60000)
        # Program mode: the numeric keys, UP and DOWN.
        lcd('PROG');press('0');press('1');lcd('I01 House 16ft')
        press('up');lcd('I02');press('down');lcd('I01 House 16ft')
        if not lit('prog') or not lit('int') or lit('combi'):raise ValueError('mode lamps do not follow PROG')
        page.click('#audio',timeout=8000)
        try:page.wait_for_function("document.querySelector('#audio').textContent==='Audio enabled'",timeout=7000)
        except Exception:
            print('Audio state:',page.locator('#status').inner_text(),'page errors:',errors,flush=True)
            raise
        # The computer keys play the keyboard; a key in the hand shows as held.
        page.keyboard.down('a');page.wait_for_selector('.keyboard-key[data-down]');voices();page.keyboard.up('a')
        # Cursor A to H and VALUE edit the parameters on line 2; COMPARE bypasses the effects.
        press('cur-a');lcd('→F+00',1);page.locator('#value').fill('127');lcd('→F+45',1)
        page.locator('#value').fill('0');lcd('→F-45',1);press('cur-a')
        press('cur-b');page.locator('#value').fill('127');lcd('→R3.0',1);press('cur-b')
        press('cur-c');page.locator('#value').fill('127');lcd('→EOFF',1);press('compare');lcd('EFFECTS ON',1)
        press('cur-c');press('cur-d');lcd('NO PARAMETER ON D',1)
        page.locator('#master').fill('100')
        page.click('#midi');page.wait_for_function("document.querySelector('#midi').textContent.includes('MIDI inputs')")
        press('start');status('Playing phrase');press('start');status('Stopped')
        press('combi');lcd("COMBI");lcd('Keys + Air')
        if not lit('combi') or lit('prog'):raise ValueError('mode lamps do not follow COMBI')
        press('seq');page.wait_for_function("(()=>{const l=document.querySelectorAll('.lcd-line');return l[0].textContent.startsWith('SEQ')||l[1].textContent.includes('NOT IN THIS BANK')})()")
        press('edit-prog');lcd('MULTI');press('up')
        press('edit-combi');page.wait_for_function("(()=>{const l=document.querySelectorAll('.lcd-line');return l[0].textContent.startsWith('INVENT')||l[1].textContent.includes('NOT IN THIS')})()")
        press('int');press('card');page.wait_for_timeout(50)
        press('global');lcd('GLOBAL  1 COLLECTION');lcd('Libre Studio',1);press('page-up');lcd('GLOBAL  2 BANK');press('page-down');lcd('1 COLLECTION')
        press('prog');lcd('PROG');press('page-up');press('page-down')
        press('rec');lcd('RECORDING IS NOT AVAILABLE',1);press('bank-hold');lcd('BANK HOLD IS NOT AVAILABLE',1)
        # GAIN COMP starts on and toggles the worklet's compensation; its lamp follows.
        if not lit('gain-comp'):raise ValueError('GAIN COMP lamp is off at start')
        press('gain-comp');lcd('GAIN COMP OFF',1)
        if lit('gain-comp'):raise ValueError('GAIN COMP lamp stays lit when off')
        press('gain-comp');lcd('GAIN COMP ON',1);page.keyboard.down('a');voices();page.keyboard.up('a')
        if 'rror' in page.locator('#status').inner_text():raise ValueError('worklet rejected gain compensation')
        # The measure worker's gain reaches the worklet (reported with the oscillator count); off returns to unity.
        gain="(document.querySelector('#voices').dataset.gain??'1.000')"
        page.wait_for_function(gain+"!=='1.000'",timeout=10000);press('gain-comp');page.wait_for_function(gain+"==='1.000'",timeout=10000)
        press('gain-comp');page.wait_for_function(gain+"!=='1.000'",timeout=10000)
        box=page.locator('#joystick').bounding_box();cx,cy=box['x']+box['width']/2,box['y']+box['height']/2
        page.mouse.move(cx,cy);page.mouse.down();page.mouse.move(cx+box['width']/3,cy-box['height']/3,steps=4);page.mouse.up()
        parity=page.evaluate("""async()=>{
            const api=await import('../../dist/index.js'),transport=await import('../../dist/live.js');
            const raw=await(await fetch('../../engines/lm1.wasm')).arrayBuffer(),wasm=await WebAssembly.compile(raw);
            const data=await(await fetch('../../assets/libre.dmw')).arrayBuffer(),rate=32000,frames=18000;
            const events=[{frame:203,data:[144,60,93]},{frame:2053,data:[144,68,71]},{frame:8103,data:[128,60,0]},{frame:12449,data:[128,68,0]}];
            const expected=api.renderEvents(new api.Workstation(wasm,api.readPack(data),rate),events,frames);
            const ctx=new OfflineAudioContext(2,frames,rate);
            const node=await transport.createScheduledWorklet(ctx,new URL('../../dist/worklet.js',location.href),raw,data,events);
            node.connect(ctx.destination);const audio=await ctx.startRendering();
            let maxError=0,peak=0;for(let c=0;c<2;c++){const left=audio.getChannelData(c),right=c?expected.right:expected.left;
              for(let i=0;i<frames;i++){maxError=Math.max(maxError,Math.abs(left[i]-right[i]));peak=Math.max(peak,Math.abs(left[i]));}}
            return {rate,frames,channels:2,maxError,peak};
        }""")
        # Written as 'not <=' so that a NaN in the output (Math.max propagates it) fails too.
        if not parity['maxError']<=1e-6 or not parity['peak']>=.01:raise ValueError(f'worklet mismatch {parity}')
        imported=None
        # Load pack: the private pack, else the package's own Libre Studio pack as a local file.
        page.locator('#file').set_input_files(str((a.private_pack or a.site/'assets'/'libre.dmw').resolve()))
        page.wait_for_function("document.querySelector('#collection').value==='file'",timeout=30000)
        if not a.private_pack:
            lcd('PROG');page.select_option('#collection',label='Libre Studio');status('Libre Studio ·',60000)
        if a.private_pack:
            press('prog');press('0');press('1');lcd("Piano 16'")
            press('compare');press('start');voices();press('start')
            imported=lines()[0].strip()
            if a.screenshot:page.screenshot(path=str(a.screenshot))
            press('seq');lcd('SEQ');press('start');voices();press('start')
            press('edit-combi');lcd('INVENT');press('start');status('LM-1 reference preset');voices();press('start')
        elif a.screenshot:page.screenshot(path=str(a.screenshot))
        # A collection whose pack is missing shows the failure on the display instead of a stuck load bar. The plain
        # address leaves the private list out even when it exists.
        listing=a.site/'private'/'collections.json'
        if not listing.exists():
            listing.parent.mkdir(exist_ok=True);allowed.append('/private/missing.dmw.br')
            listing.write_text(json.dumps([{'label':'Missing pack','url':'../../private/missing.dmw.br','size':8,'sha256':'0'*64}]))
            try:
                page.goto(url+'lm1/');page.wait_for_function(LOADED,timeout=60000)
                if page.locator('#collection option').all_text_contents()!=public:raise ValueError('private list shown without ?private')
                page.goto(url+'lm1/?private');lcd('ERROR',1,30000);page.wait_for_timeout(2000);lcd('ERROR',1)
                if '404' not in page.locator('#status').inner_text():raise ValueError('missing pack not reported: '+page.locator('#status').inner_text())
            finally:listing.unlink();listing.parent.rmdir()
        # Human layout requirements: PAGE keys sit as far from the display as UP/DOWN; on wide panels the model text's
        # last line ends on the bottom of the START/STOP key; the collection selector, named PROG/SEQ DATA, replaces the
        # card slot and sits centered above the display bezel.
        GEOMETRY="""()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),lcd=r('#lcd'),small=document.querySelector('.lm1-model small');
          const shown=getComputedStyle(small.parentElement).display!=='none',range=document.createRange();range.selectNodeContents(small);
          const lines=[...range.getClientRects()],c=document.createElement('canvas').getContext('2d');c.font=getComputedStyle(small).font;
          const sel=r('#collection'),bezel=r('.lm1-bezel');
          return {up:lcd.left-r('#k-up').right,page:r('#k-page-up').left-lcd.right,start:r('#k-start').bottom,
            slot:(sel.left+sel.right-bezel.left-bezel.right)/2,above:bezel.top-sel.bottom,
            legend:document.querySelector('label.lm1-slot').textContent,oldSlot:document.querySelectorAll('.lm1-slot i').length,
            baseline:shown?lines[lines.length-1].bottom-c.measureText('8').fontBoundingBoxDescent:null}}"""
        for w in (1600,1100):
            page.set_viewport_size({'width':w,'height':900});page.wait_for_timeout(200);g=page.evaluate(GEOMETRY)
            if not 0<g['up'] or abs(g['up']-g['page'])>0.5:raise ValueError(f'display gaps differ at {w}px: {g}')
            if abs(g['slot'])>1 or g['above']<0 or not g['legend'].startswith('PROG/SEQ DATA') or g['oldSlot']:
                raise ValueError(f'collection selector is not the centered PROG/SEQ DATA slot at {w}px: {g}')
            if w==1600 and (g['baseline'] is None or abs(g['baseline']-g['start'])>1):raise ValueError(f'model text not on START/STOP: {g}')
        # Human requirement (2026-12-13): the VALUE and MASTER VOLUME readouts sit centred under their faders, dark, not light.
        page.set_viewport_size({'width':1600,'height':900});page.wait_for_timeout(200)
        readouts=page.evaluate("""()=>['master','value'].map(id=>{const i=document.getElementById(id).getBoundingClientRect(),
          o=document.querySelector(`output[for="${id}"]`),r=o.getBoundingClientRect(),c=document.createElement('canvas').getContext('2d');
          c.fillStyle=getComputedStyle(o).backgroundColor;c.fillRect(0,0,1,1);const [R,G,B]=c.getImageData(0,0,1,1).data;
          const probe=document.createElement('div');probe.style.height='var(--fader-cap-height)';o.closest('.fader').append(probe);
          const cap=probe.getBoundingClientRect().height;probe.remove();
          return {id,offset:(r.left+r.right-i.left-i.right)/2,clearance:r.top-i.bottom-cap/2,luminance:(.2126*R+.7152*G+.0722*B)/255};})""")
        # The cap overhangs the slot's end by half its height, so the readout starts below that.
        for r in readouts:
            if abs(r['offset'])>1 or r['clearance']<0 or r['luminance']>.25:raise ValueError(f'fader readout not centred, clear and dark: {readouts}')
        page.set_viewport_size({'width':390,'height':844})
        if not page.locator('.lm1-name').is_visible():raise ValueError('instrument name hidden at 390 px')
        width=page.evaluate('({page:document.documentElement.scrollWidth,viewport:window.innerWidth})')
        if width['page']>width['viewport']+1:raise ValueError(f'mobile overflow {width} {page.evaluate("Array.from(document.querySelectorAll(\"#app *\")).filter(x=>x.getBoundingClientRect().right>innerWidth+1).slice(0,8).map(x=>[x.tagName,x.id,x.className])")}')
        # Human requirement: a static host that publishes only docs/ (GitHub Pages) serves a working instrument. The engine,
        # the worklet and the public pack lie inside docs/.
        hosting=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str((a.pages or a.site/'docs').resolve())))
        threading.Thread(target=hosting.serve_forever,daemon=True).start()
        try:
            hosted=browser.new_page();hosted.on('pageerror',lambda error:errors.append('docs-only: '+str(error)))
            hosted.on('console',lambda m:m.type=='error' and not optional(m) and errors.append('docs-only console: '+m.text))
            hosted.on('requestfailed',lambda r:errors.append(f'docs-only request failed: {r.url} {r.failure}'))
            hosted.goto(f'http://127.0.0.1:{hosting.server_port}/');hosted.click('a[href="lm1/"]');hosted.wait_for_function(LOADED,timeout=120000)
            docs_only=hosted.locator('#status').inner_text()
            if not docs_only.startswith('Libre Studio ·'):raise ValueError('docs-only site did not load the public pack: '+docs_only)
            hosted.click('#k-start');hosted.wait_for_function("parseInt(document.querySelector('#voices').textContent)>0",timeout=10000)
            hosted.click('#k-start')
            # The Community samples collection: its pack, the license naming every author, and the file manifest.
            hosted.select_option('#collection',label='Community samples')
            hosted.wait_for_function("document.querySelector('#status').textContent.startsWith('Community samples ·')",timeout=120000)
            community=hosted.locator('#status').inner_text()
            hosted.click('#k-start');hosted.wait_for_function("parseInt(document.querySelector('#voices').textContent)>0",timeout=10000)
            hosted.click('#k-start')
            served=hosted.evaluate("""async()=>{const t=await (await fetch('assets/community/LICENSE.md')).text();
              const m=await (await fetch('assets/community/manifest.json')).json();return {license:t.includes('CC0 1.0'),slots:m.slots.length}}""")
            if not served['license'] or served['slots']!=235:raise ValueError(f'community license or manifest not served: {served}')
            # A rendered collection: its programs and a combination play rendered multisamples.
            label='Libre Studio GM'
            hosted.select_option('#collection',label=label)
            hosted.wait_for_function(f"document.querySelector('#status').textContent.startsWith({json.dumps(label+' ·')})",timeout=180000)
            rendered=hosted.locator('#status').inner_text()
            for mode in ('prog','combi'):
                hosted.click('#k-'+mode);hosted.click('#k-start')
                hosted.wait_for_function("parseInt(document.querySelector('#voices').textContent)>0",timeout=10000);hosted.click('#k-start')
            hosted.close()
        finally:hosting.shutdown()
        if errors:raise ValueError(errors)
        result=dict(chromium=browser.browser.version if browser.browser else None,worklet=parity,panel=True,cache=cache,mobileWidth=width,
                    privateFactoryPiano=imported,library=library_shown,collections=collections,docsOnly=docs_only,community=community,rendered=rendered,pageErrors=errors)
        a.output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result));browser.close()
finally:server.shutdown();server.server_close()
