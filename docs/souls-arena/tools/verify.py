#!/usr/bin/env python3
"""The Pillar Warden v4.2 — Playwright verification + evidence capture (PC-only, CC0 GLB remake + affordance + graphic/feel pass).

  python3 tools/verify.py           # local static server on /workspace/work/souls-arena
  python3 tools/verify.py --docs    # local static server on .work/portfolio/docs (pre-push check)
  python3 tools/verify.py --live    # https://gigaminkyu.github.io/portfolio/souls-arena/

v4.2 changes vs v4.1 (95 checks kept, +26 graphic / hit-feel checks):
  * SQUASH & STRETCH — muted elastic scale pulse (volume preserving) on the Warden and the knight at heavy hits,
    parries, the knight being hurt and the riposte (≤ 9.5 % / 7.5 %, 140 ms decay, frozen during hit-stop).
  * HIT REACTION — the Warden recoils backwards on heavy blows, and drops into a low knee-buckle (silhouette
    compression + bow + torso tilt + sword-down dust) on stagger / stun / riposte / phase shift, clamped to the floor.
  * PLANAR REFLECTION — polished centre slab + puddle patches mirror the scene (small HalfFloat target, oblique clip
    plane, every 3rd frame); the centre closes when the basin collapses, puddles stay.
  * WARM SHEEN (subsurface feel) — Fresnel / back-lit warm rim patched onto both GLB knights + a translucent
    fresnel heat shell on an erupting fire chimney.
  * MOTION BLUR — velocity-gated 8-tap radial post pass, only for heavy swings / dashes / dodges / perfect dodge /
    camera punch; clamped to 3.4 % of the screen and fully bypassed at rest.
  * CLOTH CLIPPING — Verlet cape collides with torso + leg capsules, stays behind the back plane and above the
    real floor (basin aware); both rigs get a floor-clearance clamp so the static GLB (robe hem, cape, sword tip)
    never sinks into the flagstones; the sword anchor is lifted by `footY` so ribbon / blade glow sit on the blade.

Screenshots -> /workspace/reports/evidence-2026-12-28/souls-v40-0{1..6}-*.png + souls-v41-0{1..2}-*.png + souls-v42-0{1..5}-*.png (1280x720)
Report      -> /workspace/reports/evidence-2026-12-28/souls-arena-v42-verify-{kind}.json
Audio       -> /workspace/reports/evidence-2026-12-28/souls-arena-v42-audio.json
Exit code 0 only when every check passes.
"""
import functools, http.server, json, os, pathlib, re, socketserver, sys, threading, time, urllib.request
from playwright.sync_api import sync_playwright

MODE = 'live' if '--live' in sys.argv else ('docs' if '--docs' in sys.argv else 'local')
ROOT = pathlib.Path({'local': '/workspace/work/souls-arena',
                     'docs': '/workspace/.work/portfolio/docs/souls-arena',
                     'live': '/workspace/work/souls-arena'}[MODE])
OUT = pathlib.Path('/workspace/reports/evidence-2026-12-28')
OUT.mkdir(parents=True, exist_ok=True)
PORT = 8877
BASE = 'https://gigaminkyu.github.io/portfolio/souls-arena/'
URL = BASE if MODE == 'live' else f'http://127.0.0.1:{PORT}/index.html'
ARGS = ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        "--disable-gpu-sandbox", "--disable-gpu-watchdog", "--autoplay-policy=no-user-gesture-required",
        "--disable-dev-shm-usage"]
_CHROME_TMP = '/workspace/.chrome-tmp'
os.makedirs(_CHROME_TMP, exist_ok=True)
CHROME_ENV = dict(os.environ); CHROME_ENV['TMPDIR'] = _CHROME_TMP
if os.path.isdir('/workspace/.pklibs/usr/lib/x86_64-linux-gnu'):
    CHROME_ENV['LD_LIBRARY_PATH'] = '/workspace/.pklibs/usr/lib/x86_64-linux-gnu'

HANGUL = re.compile(r'[\uac00-\ud7a3\u3131-\u318e]')
SRC_FILES = ['index.html', 'style.css', 'favicon.svg'] + ['src/' + n for n in [
    'main.js', 'game.js', 'arena.js', 'rigs.js', 'effects.js', 'textures.js', 'audio.js', 'hud.js', 'util.js', 'models.js', 'pbr.js']] + [
    'packages/choir-of-ash-audio.js', 'packages/pillar-occlusion-xray.js', 'packages/last-breath-killcam.js']
GLB_FILES = ['player-knight.glb', 'boss-warden.glb', 'knight-echo.glb', 'gothic-window.glb',
             'wall-brazier.glb', 'knight-statue.glb', 'tomb-greatsword.glb', 'lion-banner.glb', 'bone-throne.glb']
TEX_FILES = ['dark_brick_wall_diff_1k.jpg', 'dark_brick_wall_nor_gl_1k.jpg', 'dark_brick_wall_arm_1k.jpg',
             'cobblestone_floor_08_diff_1k.jpg', 'cobblestone_floor_08_nor_gl_1k.jpg', 'cobblestone_floor_08_arm_1k.jpg']
BANNED = re.compile(
    r"felt a wave|was overcome|heart pounded|chill ran down|breathed a sigh|said softly|replied coldly|"
    r"whispered, her voice|said, nodding|weak smile|However,|Nevertheless,|Moreover,|Furthermore,|"
    r"not merely .* but|He realized that|It became clear|That day taught|From that day on|promised himself|"
    r"\bancient\b|\beternal\b|\bforgotten\b|\bwhispers\b|\bdestiny\b|\bshall\b|\bbehold\b|\babyss\b|\bvoid\b|"
    r"\bsoul(s)?\b|\brise, ashen", re.I)

HANGUL_JS = r"""() => {
  const rx = /[\uac00-\ud7a3\u3131-\u318e]/g;
  const collect = (root) => {
    if (!root) return [];
    const txt = ((root.innerText || '') + '\n' + (root.textContent || ''));
    const out = (txt.match(rx) || []).slice(0, 8);
    root.querySelectorAll('*').forEach((el) => {
      ['aria-label', 'title', 'placeholder', 'alt'].forEach((a) => {
        const v = el.getAttribute && el.getAttribute(a);
        if (v && rx.test(v)) { rx.lastIndex = 0; out.push(el.tagName + '[' + a + ']=' + v.slice(0, 40)); }
      });
    });
    return out;
  };
  return {
    lang: document.documentElement.lang,
    title: document.title,
    titleHangul: document.title.match(rx) || [],
    bodyHangul: collect(document.body),
    startHangul: collect(document.getElementById('startScreen')),
    endHangul: collect(document.getElementById('endScreen')),
    visibleText: (document.body.innerText || '').slice(0, 4000),
  };
}"""

VISIBLE_TEXT_JS = r"""() => {
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const parts = [];
  for (const id of ['startScreen', 'endScreen', 'pauseOverlay', 'hudPlayer', 'hudBoss', 'banner', 'prompt', 'subtitle', 'inscription', 'hintStrip', 'legend', 'comboCounter', 'skillBar', 'tut']) {
    const el = document.getElementById(id);
    if (vis(el)) parts.push(el.innerText || '');
  }
  return parts.join('\n');
}"""


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


class S(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    srv = None
    if MODE != 'live':
        srv = S(('127.0.0.1', PORT), functools.partial(Q, directory=str(ROOT)))
        threading.Thread(target=srv.serve_forever, daemon=True).start()

    report = {
        'mode': MODE, 'url': URL, 'version': 'v4.2', 'started_at': time.strftime('%Y-%m-%d %H:%M:%S KST'),
        'screenshots': {}, 'checks': {}, 'failures': [], 'states': {}, 'http': None, 'hangul': {}, 'copy': {}, 'audio': {},
        'models': {}, 'feel': {}, 'affordance': {}, 'v42': {},
    }

    def check(name, ok, detail=None):
        report['checks'][name] = {'ok': bool(ok), 'detail': detail}
        if not ok:
            report['failures'].append(f'{name}: {detail}')
        print(('PASS ' if ok else 'FAIL ') + name + ('' if detail is None else ' :: ' + str(detail)[:230]))

    def adv(page, seconds, until=None):
        n = max(1, int(round(seconds * 60)))
        if until is None:
            return page.evaluate('(n) => window.__SOULS_DEBUG__.advanceN ? window.__SOULS_DEBUG__.advanceN(n) : (() => { let s = null; for (let i = 0; i < n; i++) s = window.__SOULS_DEBUG__.advance(1/60); return s; })()', n)
        st = None
        for _ in range(n):
            st = page.evaluate('window.__SOULS_DEBUG__.advance(1/60)')
            if until(st):
                break
        return st

    def st(page):
        return page.evaluate('window.__SOULS_DEBUG__.getState()')

    def v42(page):
        return page.evaluate('window.__SOULS_DEBUG__.v42()')

    def mb(page):
        return page.evaluate('window.__SOULS_DEBUG__.motionBlur()')

    def ensure_ctx(page, tag=''):
        try:
            lost = page.evaluate("() => window.__SOULS_DEBUG__.renderer.getContext().isContextLost()")
        except Exception:
            lost = True
        if lost:
            try:
                page.wait_for_function("() => !window.__SOULS_DEBUG__.renderer.getContext().isContextLost()", timeout=15000)
            except Exception:
                pass
            try:
                page.evaluate("() => { window.__SOULS_DEBUG__.step(0); return 1; }")
            except Exception:
                pass
            page.wait_for_timeout(350)
        try:
            return not page.evaluate("() => window.__SOULS_DEBUG__.renderer.getContext().isContextLost()")
        except Exception:
            return False

    def shot(page, fname, settle_ms=320, hide_banner=True, clear_text=True):
        if hide_banner:
            page.evaluate("() => { const d = window.__SOULS_DEBUG__; d.hideBanner(); const c = document.getElementById('comboCounter'); if (c) c.style.transition = 'none'; }")
        if clear_text:
            page.evaluate("""() => { for (const id of ['subtitle', 'inscription']) { const el = document.getElementById(id); if (el) { el.classList.remove('show'); el.textContent = ''; el.style.opacity = '0'; } } }""")
        ensure_ctx(page, fname)
        for _w in range(3):                      # v4.2: a lost software-GL context can return a black frame — wait it out first
            try:
                lost = page.evaluate("() => window.__SOULS_DEBUG__.renderer.getContext().isContextLost()")
            except Exception:
                lost = False
            if not lost:
                break
            page.wait_for_timeout(700)
            ensure_ctx(page, fname)
        try:
            page.evaluate("() => window.__SOULS_DEBUG__.renderOnce()")   # v4.2: fresh planar reflection + blur pass for every shot
        except Exception:
            pass
        page.wait_for_timeout(settle_ms)
        path = OUT / fname
        for attempt in range(4):
            try:
                page.screenshot(path=str(path))
            except Exception:
                ensure_ctx(page, fname)
                page.wait_for_timeout(400)
                continue
            if not path.exists() or path.stat().st_size > 62000:
                break
            try:
                page.evaluate("() => { window.__SOULS_DEBUG__.step(0); window.__SOULS_DEBUG__.renderOnce(); }")
            except Exception:
                pass
            page.wait_for_timeout(max(settle_ms, 350))
        if path.exists():
            report['screenshots'][fname] = {'path': str(path), 'bytes': path.stat().st_size}
        return path.exists() and path.stat().st_size > 40000

    def reset_duel(page, px=0.0, pz=2.2, bx=0.0, bz=-0.3, ember=0, freeze_boss=True, lock=True):
        page.evaluate("""([px, pz, bx, bz, ember, freeze, lock]) => {
            const d = window.__SOULS_DEBUG__; const g = d.game;
            d.setOverview(false); d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.cooldown99 = true;
            g.introActive = false; document.body.classList.remove('intro', 'epilogue', 'killcam-on');
            if (freeze) g.boss.cooldown = 999;
            g.boss.pos.set(bx, 0, bz); g.boss.yaw = 0; g.boss.state = 'idle'; g.boss.stateT = 0; g.boss.hp = g.boss.maxHp; g.boss.phase = 1; g.boss.posture = 0;
            g.player.pos.set(px, 0, pz); g.player.yaw = Math.PI; g.player.stamina = 100; g.player.ember = ember;
            g.player.hp = g.player.maxHp; g.lockOn = lock; g._camInit = false;
            g.input.x = 0; g.input.y = 0;
        }""", [px, pz, bx, bz, ember, freeze_boss, lock])

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=ARGS, env=CHROME_ENV)

        # ==================================================================== STATIC CHECKS
        try:
            req = urllib.request.Request(URL, headers={'Cache-Control': 'no-cache'})
            with urllib.request.urlopen(req, timeout=30) as r:
                html = r.read().decode('utf-8', 'replace'); report['http'] = r.status
        except Exception as e:
            html = ''; report['http'] = None
        check('http_200', report['http'] == 200 and 'THE PILLAR WARDEN' in html, report['http'])

        served_hangul = HANGUL.findall(html)
        src_counts = {}
        for f in SRC_FILES:
            try:
                if MODE == 'live':
                    with urllib.request.urlopen(BASE + f, timeout=30) as r:
                        src_counts[f] = len(HANGUL.findall(r.read().decode('utf-8', 'replace')))
                else:
                    pp = ROOT / f
                    src_counts[f] = len(HANGUL.findall(pp.read_text(encoding='utf-8'))) if pp.exists() else -1
            except Exception:
                src_counts[f] = -1
        report['hangul']['served_html'] = len(served_hangul)
        report['hangul']['source'] = src_counts
        report['hangul']['source_total'] = sum(v for v in src_counts.values() if v >= 0)
        check('v4_zero_hangul_served_html', len(served_hangul) == 0, served_hangul[:6])
        check('v4_zero_hangul_game_source', all(v == 0 for v in src_counts.values()), {k: v for k, v in src_counts.items() if v != 0})

        # copy audit (static HTML text)
        copy_hits = []
        htxt = re.sub(r'<script.*?</script>', ' ', html, flags=re.S)
        htxt = re.sub(r'<[^>]+>', ' ', htxt)
        for m in BANNED.finditer(htxt.replace('Souls-Like', '').replace('souls-like', '')):
            copy_hits.append(m.group(0))
        report['copy']['static_hits'] = copy_hits
        check('v4_copy_banned_zero', len(copy_hits) == 0, copy_hits[:6])

        # PC-only markup: no touch UI elements anywhere in the shipped HTML/CSS/JS
        check('v4_pc_no_touchui_markup', ('id="touchUI"' not in html and 'class="tbtn' not in html and 'id="joystick"' not in html
                                          and 'howto-list-touch' not in html and 'id="pauseBtn"' not in html and 'id="joyZone"' not in html), None)
        css_local = (ROOT / 'style.css').read_text(encoding='utf-8') if (ROOT / 'style.css').exists() else ''
        js_local = ''
        for f in ['src/main.js', 'src/game.js', 'src/rigs.js']:
            fp = ROOT / f
            if fp.exists(): js_local += fp.read_text(encoding='utf-8')
        check('v4_pc_no_touch_css_or_js', ('.tbtn' not in css_local and '.touch-ui' not in css_local and '.joystick' not in css_local
                                           and 'body.touch' not in css_local and 'joyStart' not in js_local and '.tbtn' not in js_local and 'howto-list-touch' not in js_local),
              {'css_tbtn': css_local.count('.tbtn'), 'js_joy': js_local.count('joyStart')})
        check('v4_desktop_note_markup', 'id="desktopNote"' in html and 'Best played on desktop (keyboard &amp; mouse)' in html, None)

        # ---- asset inventory on disk (local/docs) or over HTTP (live)
        model_bytes = 0; missing = []
        if MODE == 'live':
            for fn in GLB_FILES:
                try:
                    rq = urllib.request.Request(BASE + 'assets/models/' + fn, method='HEAD')
                    with urllib.request.urlopen(rq, timeout=30) as r:
                        cl = int(r.headers.get('Content-Length') or 0); model_bytes += cl
                        if r.status != 200 or cl < 500000: missing.append((fn, r.status, cl))
                except Exception as e:
                    missing.append((fn, str(e)[:60]))
            tex_probe = []
            for fn in TEX_FILES:
                try:
                    with urllib.request.urlopen(BASE + 'assets/tex/' + fn, timeout=30) as r:
                        tex_probe.append((fn, r.status, len(r.read())))
                except Exception as e:
                    tex_probe.append((fn, 'ERR', str(e)[:40]))
            tex_ok = all(t[1] == 200 and t[2] > 50000 for t in tex_probe)
            credits_ok = None
            try:
                with urllib.request.urlopen(BASE + 'CREDITS.md', timeout=30) as r:
                    cm = r.read().decode('utf-8', 'replace'); credits_ok = ('CC0' in cm) and all(f in cm for f in GLB_FILES)
            except Exception:
                credits_ok = False
        else:
            for fn in GLB_FILES:
                fp = ROOT / 'assets/models' / fn
                if fp.exists(): model_bytes += fp.stat().st_size
                else: missing.append(fn)
            tex_ok = all((ROOT / 'assets/tex' / fn).exists() and (ROOT / 'assets/tex' / fn).stat().st_size > 50000 for fn in TEX_FILES)
            cm = (ROOT / 'CREDITS.md').read_text(encoding='utf-8') if (ROOT / 'CREDITS.md').exists() else ''
            credits_ok = ('CC0' in cm) and all(f in cm for f in GLB_FILES)
        report['models']['files'] = len(GLB_FILES) - len(missing)
        report['models']['model_bytes'] = model_bytes
        check('v4_glb_files_present', len(missing) == 0, missing[:4])
        check('v4_glb_total_size_le_20mb', 5_000_000 < model_bytes <= 20 * 1024 * 1024, round(model_bytes / 1e6, 2))
        check('v4_pbr_textures_present', tex_ok, None)
        check('v4_credits_md', bool(credits_ok), credits_ok)

        # ==================================================================== DESKTOP 1280x720 — boot & model load
        ctx = browser.new_context(viewport={'width': 1280, 'height': 720}, device_scale_factor=1)
        page = ctx.new_page()
        logs = {'console_error': [], 'pageerror': [], 'failed_requests': [], 'requests': []}
        page.on('console', lambda m: logs['console_error'].append(m.text[:400]) if m.type == 'error' else None)
        page.on('pageerror', lambda e: logs['pageerror'].append(str(e)[:600]))
        page.on('request', lambda r: logs['requests'].append(r.url))
        page.on('requestfailed', lambda r: logs['failed_requests'].append(r.url + ' :: ' + str(r.failure)))
        page.on('response', lambda r: logs['failed_requests'].append(f'{r.status} {r.url}') if r.status >= 400 else None)

        def recycle_page():
            """v4.1: close the software-GL tab (it can die after the offline-audio renders) and boot a clean one."""
            nonlocal ctx, page
            try: ctx.close()
            except Exception: pass
            ctx = browser.new_context(viewport={'width': 1280, 'height': 720}, device_scale_factor=1)
            page = ctx.new_page()
            page.on('console', lambda m: logs['console_error'].append(m.text[:400]) if m.type == 'error' else None)
            page.on('pageerror', lambda e: logs['pageerror'].append(str(e)[:600]))
            page.on('request', lambda r: logs['requests'].append(r.url))
            page.on('requestfailed', lambda r: logs['failed_requests'].append(r.url + ' :: ' + str(r.failure)))
            page.on('response', lambda r: logs['failed_requests'].append(f'{r.status} {r.url}') if r.status >= 400 else None)
            page.goto(URL + '?quality=high', wait_until='domcontentloaded')
            page.wait_for_function('window.__SOULS_DEBUG__ && window.__SOULS_DEBUG__.ready()', timeout=60000)
            page.evaluate("() => { const d = window.__SOULS_DEBUG__; d.start(); const g = d.game; if (g.introActive) d.skipIntro(); if (g.tutorial.active) d.skipTutorial(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; }")
            page.wait_for_timeout(350)
            return page

        page.goto(URL + '?quality=high', wait_until='domcontentloaded')
        try:
            page.wait_for_function('window.__SOULS_DEBUG__ && window.__SOULS_DEBUG__.ready()', timeout=60000)
            ready_ok = True
        except Exception as e:
            ready_ok = False
        check('v4_models_ready', ready_ok, page.evaluate("() => !!window.__SOULS_DEBUG__") if True else None)

        # title screen screenshot (01-start) — key art + loaded state
        page.wait_for_timeout(700)
        title_txt = page.inner_text('#startScreen') if ready_ok else ''
        check('v4_title_ready_copy', ('ENTER THE HALL' in title_txt) and ('TRAINING' in title_txt), title_txt[:120].replace('\n', ' | '))
        load_line_after = page.inner_text('#loadLine') if page.query_selector('#loadLine') else ''
        check('v4_loadline_cleared', load_line_after.strip() == '', repr(load_line_after))
        shot(page, 'souls-v40-01-start.png', settle_ms=400, hide_banner=False)
        start_visible = page.evaluate("() => { const el = document.getElementById('startScreen'); const r = el.getBoundingClientRect(); return r.width > 0 && !el.hidden && getComputedStyle(el).opacity !== '0'; }")
        check('v4_title_screen_visible', bool(start_visible))

        # model info after load
        minfo = page.evaluate('window.__SOULS_DEBUG__.modelInfo()') if ready_ok else {}
        report['models']['info'] = minfo
        check('v4_player_glb_mounted', minfo.get('player', {}).get('attached') is True and minfo['player']['triangles'] == 18594, minfo.get('player'))
        check('v4_boss_glb_mounted', minfo.get('boss', {}).get('attached') is True and minfo['boss']['triangles'] == 15585, minfo.get('boss'))
        check('v4_glb_texture_maps', minfo.get('player', {}).get('textureMaps', 0) >= 3 and minfo.get('boss', {}).get('textureMaps', 0) >= 3, [minfo.get('player', {}).get('textureMaps'), minfo.get('boss', {}).get('textureMaps')])
        check('v4_props_placed', minfo.get('props', {}).get('placed', 0) >= 18, minfo.get('props'))
        check('v4_pbr_maps_applied', (minfo.get('pbr') or {}).get('floor') is True and (minfo.get('pbr') or {}).get('wall') is True and (minfo.get('pbr') or {}).get('stoneMats') is True, minfo.get('pbr'))
        check('v4_silhouette_glb', minfo.get('silhouetteMeshes', 0) >= 2, minfo.get('silhouetteMeshes'))
        check('v4_sword_anchor_player', minfo.get('player', {}).get('swordLine', {}).get('length', 0) > 0.9, minfo.get('player', {}).get('swordLine'))
        check('v4_sword_anchor_boss', minfo.get('boss', {}).get('swordLine', {}).get('length', 0) > 1.2, minfo.get('boss', {}).get('swordLine'))

        # zero external requests (everything local / same host)
        host_ok = [u for u in logs['requests'] if not (u.startswith('http://127.0.0.1') or u.startswith(BASE) or u.startswith('data:') or u.startswith('blob:'))]
        check('v4_no_external_requests', len(host_ok) == 0, host_ok[:5])
        # DOM still PC-clean after boot
        dom_clean = page.evaluate("""() => ({
            touchUI: !!document.getElementById('touchUI'), tbtn: document.querySelectorAll('.tbtn').length,
            joy: !!document.getElementById('joystick'), howtoTouch: document.querySelectorAll('.howto-list-touch').length,
            pauseBtn: !!document.getElementById('pauseBtn'), bodyTouch: document.body.classList.contains('touch'),
            desktopNoteDisplay: getComputedStyle(document.getElementById('desktopNote')).display,
        })""")
        check('v4_dom_pc_only', dom_clean['touchUI'] is False and dom_clean['tbtn'] == 0 and dom_clean['joy'] is False and dom_clean['howtoTouch'] == 0 and dom_clean['pauseBtn'] is False and dom_clean['bodyTouch'] is False, dom_clean)
        check('v4_desktop_note_hidden_on_desktop', dom_clean['desktopNoteDisplay'] == 'none', dom_clean['desktopNoteDisplay'])

        # title Hangul / copy
        hang = page.evaluate(HANGUL_JS)
        check('v4_title_zero_hangul', hang['lang'] == 'en' and len(hang['titleHangul']) == 0 and len(hang['startHangul']) == 0, hang['title'])
        tcopy = [m.group(0) for m in BANNED.finditer(hang['visibleText'].replace('Souls-Like', '').replace('souls-like', ''))]
        check('v4_title_copy_banned_zero', len(tcopy) == 0, tcopy[:6])

        # high-tier renderer / PBR state on the title
        pbr_title = page.evaluate("""() => { const d = window.__SOULS_DEBUG__; const r = d.renderer;
            return { tone: r.toneMapping === 4, exposure: +r.toneMappingExposure.toFixed(2), shadows: r.shadowMap.enabled, pcfSoft: r.shadowMap.type === 2,
                     env: !!d.scene.environment, fogExp2: !!(d.scene.fog && d.scene.fog.isFogExp2), quality: d.getQuality(), ...d.pbr() }; }""")
        report['states']['pbr_title'] = pbr_title
        check('v4_pbr_renderer_settings', pbr_title['tone'] and pbr_title['shadows'] and pbr_title['pcfSoft'] and pbr_title['env'] and pbr_title['fogExp2'], pbr_title)
        post = page.evaluate('window.__SOULS_DEBUG__.post()')
        check('v4_post_bloom_high', post['composer'] is True and post['bloom'] is True, post)

        # ==================================================================== START + intro skip + tutorial
        page.evaluate("() => window.__SOULS_DEBUG__.start()")
        page.wait_for_timeout(900)
        s0 = st(page)
        report['states']['after_start'] = {k: s0.get(k) for k in ['started', 'introActive', 'playerState', 'bossState', 'tutorialActive', 'playerModelAttached', 'bossModelAttached', 'silhouetteMeshes']}
        check('v4_started', s0['started'] is True, s0['lastAction'])
        # intro: either running or skippable
        if s0.get('introActive'):
            page.evaluate('window.__SOULS_DEBUG__.skipIntro()')
            adv(page, 0.2)
        page.evaluate("() => { const d = window.__SOULS_DEBUG__; const g = d.game; if (g.tutorial.active) d.skipTutorial(); d.pause(); d.hideBanner(); g.boss.cooldown = 999; }")
        adv(page, 0.1)
        s1 = st(page)
        check('v4_in_game_glb_state', s1['playerModelAttached'] and s1['bossModelAttached'] and s1['playerModelTri'] == 18594, {'p': s1['playerModelTri'], 'sil': s1['silhouetteMeshes']})
        hang2 = page.evaluate(HANGUL_JS)
        check('v4_game_zero_hangul', len(hang2['bodyHangul']) == 0 and len(hang2['titleHangul']) == 0 and len(hang2['endHangul']) == 0, hang2['bodyHangul'][:4])
        gcopy = [m.group(0) for m in BANNED.finditer(page.evaluate(VISIBLE_TEXT_JS).replace('Souls-Like', '').replace('souls-like', ''))]
        check('v4_game_copy_banned_zero', len(gcopy) == 0, gcopy[:6])

        # ==================================================================== FEEL / COMBAT CHECKS
        F = page.evaluate("""() => {
          const d = window.__SOULS_DEBUG__, g = d.game, out = {};
          const reset = (px=0,pz=-2.0,bx=0,bz=-4.4,lock=true) => {
            d.reset(); d.hideBanner(); g.pause(); g.boss.cooldown = 999; g.boss.lastAttack = '';
            g.player.pos.set(px,0,pz); g.boss.pos.set(bx,0,bz); g.player.yaw = Math.PI; g.boss.yaw = 0;
            g.lockOn = lock; g.player.stamina = 100; g.player.ember = 100; g.player.hp = g.player.maxHp;
            g.boss.state = 'idle'; g.boss.stateT = 0; g.boss.hp = g.boss.maxHp; g.input.x = 0; g.input.y = 0;
            g.step(1/60); g.step(1/60);
          };
          // 1. LIGHT hit — hitstop 45 ms, flash, dir shake, sparks, mesh hit
          reset();
          d.attackLight();
          let guard = 0; while (g.counters.hitCount === 0 && guard++ < 30) g.step(1/60);
          out.light = { hitCount: g.counters.hitCount, hitstop: +g.hitstop.toFixed(3), combo: g.comboLabel, bossFlash: +g.boss.hitFlash.toFixed(2),
                        dirShake: g.effects.lastDirShake, sparks: g.effects.sparkPool.filter(s => s.active).length, trail: d.getState().trailSamples,
                        hitSound: g.audio.lastHit, emissive: +g.bossRig.materials[0].emissiveIntensity.toFixed(2) };
          // 2. HEAVY hit — hitstop 95 ms + ring + dust
          reset();
          d.attackHeavy();
          guard = 0; while (g.counters.hitCount === 0 && guard++ < 40) g.step(1/60);
          out.heavy = { hitCount: g.counters.hitCount, hitstop: +g.hitstop.toFixed(3), combo: g.comboLabel,
                        rings: g.effects.rings.filter(r => r.active).length, dirShake: g.effects.lastDirShake };
          // 3. input buffer 160 ms
          reset();
          d.attackLight(); g.step(1/60); d.attackLight();
          out.buffer = { type: g.player.buffer && g.player.buffer.type, t: +g.player.bufferT.toFixed(3) };
          // 4. drift forgiveness (lock off, 20 deg off-line)
          reset(0,-2.0,3.0,-5.5,false);
          g.player.yaw = 0; g.input.x = 0.34; g.input.y = 1.0;
          d.attackLight();
          const angToBoss = Math.atan2(3.0, -3.5);
          const err = Math.abs(Math.atan2(Math.sin(g.player.yaw - angToBoss), Math.cos(g.player.yaw - angToBoss)));
          out.drift = { assist: g.player.driftAssist, count: g.counters.driftAssistCount, err: +err.toFixed(3), locked: g.lockOn };
          g.input.x = 0; g.input.y = 0;
          // 5. dodge choice — lock-on + side = quickstep · away = roll · lock-off = roll
          reset(0,-2.0,0,-5.2,true); g.input.x = 1; d.dodge(); g.step(1/60);
          out.choiceQuick = { state: g.player.state, kind: g.player.dodgeKind };
          reset(0,-2.0,0,-5.2,true); g.input.x = 0; g.input.y = -1; d.dodge(); g.step(1/60);
          out.choiceAway = { state: g.player.state, kind: g.player.dodgeKind };
          reset(0,-2.0,0,-5.2,false); g.input.x = 1; d.dodge(); g.step(1/60);
          out.choiceFree = { state: g.player.state, kind: g.player.dodgeKind };
          g.input.x = 0; g.input.y = 0;
          // 6. quickstep — ghosts, i-frames, FOV snap, distance
          reset(0,-2.0,0,-5.2,true);
          const p0 = g.player.pos.clone();
          d.quickstep(-1, 0.12);
          let maxGhost = 0, iframe = false, fovMax = 0;
          for (let i = 0; i < 22; i++) { g.step(1/60); const s = d.getState(); maxGhost = Math.max(maxGhost, s.afterimagesActive); if (g.player.iframe) iframe = true; fovMax = Math.max(fovMax, g.dodgeFovKick); }
          out.quickstep = { maxGhost, iframe, fovMax: +fovMax.toFixed(2), dist: +p0.distanceTo(g.player.pos).toFixed(2), spawned: g.afterimageSpawned };
          // 7. perfect dodge → slowmo 0.22@0.35 · counter window 1.2 · duck · afterimages
          reset(0,-2.0,0,-4.6,true);
          d.quickstep(1, 0.0); g.step(1/60); g.step(1/60);
          const pre = { iframe: g.player.iframe, state: g.player.state };
          const r1 = g.bossAttackPlayer(24, { x: -1, z: 0 }, 0.3, { parryable: true, source: 'sweep' });
          const pd = d.getState();
          out.perfect = { pre, result: r1, count: pd.perfectDodgeCount, counterWindow: pd.counterWindow, slowmo: +pd.slowmo.toFixed(2), scale: pd.slowmoScale,
                          duck: pd.lastDuck && { amount: pd.lastDuck.amount, db: +pd.lastDuck.db.toFixed(1), hold: pd.lastDuck.hold }, ghosts: pd.afterimagesActive, action: pd.lastAction };
          // 8. counter-step slash from the window
          g.boss.pos.set(g.player.pos.x + 3.0, 0, g.player.pos.z - 1.0); g.boss.state = 'idle';
          const hpB = g.boss.hp;
          d.attackLight();
          const csState = g.player.state;
          guard = 0; while (g.player.state === 'counter_step' && guard++ < 50) g.step(1/60);
          out.counterStep = { state: csState, started: g.counters.counterStepCount, dmg: +(hpB - g.boss.hp).toFixed(1), combo: g.comboLabel, action: g.lastAction };
          // 9. oneshot protection: 50 HP → 80 dmg → 1 HP once → next lethal kills
          reset(0,-2.0,0,-4.6,true);
          g.player.hp = 50;
          const r2 = g.bossAttackPlayer(80, { x: 0, z: 1 }, 0.3, { parryable: false, source: 'slam' });
          const os1 = d.getState();
          g.player.state = 'idle'; g.player.iframe = false;
          const r3 = g.bossAttackPlayer(80, { x: 0, z: 1 }, 0.3, { parryable: false, source: 'slam' });
          out.oneshot = { first: r2, hpAfterFirst: os1.playerHp, saved: os1.oneshotSavedCount, used: os1.oneshotUsed, action: os1.lastAction, hitstop: os1.hitstop,
                          second: r3, dead: g.player.dead, hpAfterSecond: g.player.hp, playerFlash: os1.playerFlashT };
          // 10. parry — 130 ms · 0.25 s @ 0.35 · duck 0.30 (-10.5 dB) + bell
          reset(0,-2.0,0,-4.6,true);
          g.audio.init();
          d.pressParry(); g.step(1/60); g.step(1/60);
          const pr = g.bossAttackPlayer(22, { x: 0, z: 1 }, 0.3, { parryable: true, source: 'sweep' });
          const pa = d.getState();
          out.parry = { result: pr, count: pa.parryCount, hitstop: pa.hitstop, slowmo: pa.slowmo, scale: pa.slowmoScale,
                        duck: pa.lastDuck && { amount: pa.lastDuck.amount, db: +pa.lastDuck.db.toFixed(1), hold: pa.lastDuck.hold },
                        bell: g.audio.lastBell, rings: g.effects.rings.filter(r => r.active).length, action: pa.lastAction };
          // 11. recovery roll-cancel (heavy back half)
          reset(0,-2.0,0,-4.4,false); d.attackHeavy();
          let steps = 0;
          while (g.player.state === 'heavy' && steps++ < 60) {
            if (g.player.stateT > g.player.hitTime + (g.player.dur - g.player.hitTime) * 0.55) { d.dodge(); break; }
            g.step(1/60);
          }
          out.rollCancel = { state: g.player.state, count: g.counters.cancelRollCount };
          // 12. riposte hitstop 150 ms + zoom punch
          reset(0,-2.0,0,-4.2,true);
          g.boss.state = 'stagger'; g.boss.stateDur = 2.6; g.boss.stateT = 0;
          d.attackLight();  // → riposte
          const ripState = g.player.state;
          const hc0 = g.counters.hitCount;
          guard = 0; while (g.counters.hitCount === hc0 && g.player.state === 'riposte' && guard++ < 80) g.step(1/60);
          out.riposte = { state: ripState, count: g.counters.riposteCount, hit: g.counters.hitCount - hc0, hitstop: +g.hitstop.toFixed(3), slowmo: +g.slowmoT.toFixed(2), camZoom: +g.camZoom.toFixed(2), combo: g.comboLabel };
          // 13. directional camera shake decay (blow vector stored, oscillation is zero-mean)
          reset(0,-2.0,0,-4.4,true); d.attackHeavy();
          guard = 0; while (g.counters.hitCount === 0 && guard++ < 40) g.step(1/60);
          g.step(1/60);
          out.camFx = { dirShake: g.effects.lastDirShake ? { x: +g.effects.lastDirShake.x.toFixed(2), z: +g.effects.lastDirShake.z.toFixed(2), amount: g.effects.lastDirShake.amount, dur: g.effects.lastDirShake.dur } : null,
                        shakeNow: [+g.effects.shakeDirX.toFixed(3), +g.effects.shakeDirZ.toFixed(3)], camPunch: +g.camPunch.toFixed(2), camZoom: +g.camZoom.toFixed(2) };
          let lastAbs = 0;
          for (let i = 0; i < 20; i++) { g.step(1/60); lastAbs = Math.abs(g.effects.shakeDirX) + Math.abs(g.effects.shakeDirZ); }
          out.camFx.decayedTo = +lastAbs.toFixed(3);
          return out;
        }""")
        report['feel'] = F
        check('v4_light_hit_45ms', F['light']['hitCount'] == 1 and abs(F['light']['hitstop'] - 0.045) < 0.001 and F['light']['combo'] == 'J', F['light'])
        check('v4_light_flash_sparks_trail', F['light']['bossFlash'] >= 0.5 and F['light']['sparks'] >= 4 and F['light']['trail'] > 0 and F['light']['emissive'] > 1.005, {'flash': F['light']['bossFlash'], 'sparks': F['light']['sparks'], 'trail': F['light']['trail'], 'emissive': F['light']['emissive']})
        check('v4_hit_material_audio', (F['light'].get('hitSound') or {}).get('kind') == 'armor', F['light'].get('hitSound'))
        check('v4_heavy_hit_95ms_ring', F['heavy']['hitCount'] == 1 and abs(F['heavy']['hitstop'] - 0.095) < 0.001 and F['heavy']['rings'] >= 1 and F['heavy']['combo'] == 'K', F['heavy'])
        check('v4_input_buffer_160ms', F['buffer']['type'] == 'light' and abs(F['buffer']['t'] - 0.16) < 0.002, F['buffer'])
        check('v4_drift_forgiveness', F['drift']['assist'] is True and F['drift']['count'] >= 1 and F['drift']['err'] < 0.2 and F['drift']['locked'] is False, F['drift'])
        check('v4_dodge_choice_quickstep', F['choiceQuick']['state'] == 'quickstep' and F['choiceQuick']['kind'] == 'quickstep', F['choiceQuick'])
        check('v4_dodge_choice_roll_away', F['choiceAway']['state'] == 'roll' and F['choiceAway']['kind'] == 'roll', F['choiceAway'])
        check('v4_dodge_choice_roll_lockoff', F['choiceFree']['state'] == 'roll' and F['choiceFree']['kind'] == 'roll', F['choiceFree'])
        check('v4_quickstep_afterimage_iframe_fov', F['quickstep']['maxGhost'] >= 3 and F['quickstep']['iframe'] is True and 2.4 <= F['quickstep']['fovMax'] <= 4.2 and 2.8 <= F['quickstep']['dist'] <= 4.2, F['quickstep'])
        check('v4_perfect_dodge', F['perfect']['result'] == 'dodged' and F['perfect']['count'] == 1 and abs(F['perfect']['counterWindow'] - 1.2) < 0.05
              and abs(F['perfect']['slowmo'] - 0.22) < 0.02 and abs(F['perfect']['scale'] - 0.35) < 0.01 and F['perfect']['ghosts'] >= 3
              and F['perfect']['duck'] and F['perfect']['duck']['amount'] <= 0.3 and F['perfect']['duck']['db'] <= -10, F['perfect'])
        check('v4_counter_step_slash', F['counterStep']['state'] == 'counter_step' and F['counterStep']['started'] == 1 and F['counterStep']['dmg'] >= 40 and F['counterStep']['combo'] == 'COUNTER STEP', F['counterStep'])
        check('v4_oneshot_protection', F['oneshot']['first'] == 'hit' and abs(F['oneshot']['hpAfterFirst'] - 1) < 0.01 and F['oneshot']['saved'] == 1 and F['oneshot']['used'] is True
              and F['oneshot']['action'] == 'oneshot_saved' and abs(F['oneshot']['hitstop'] - 0.065) < 0.001 and F['oneshot']['playerFlash'] > 0, F['oneshot'])
        check('v4_oneshot_second_hit_kills', F['oneshot']['second'] == 'hit' and F['oneshot']['dead'] is True and F['oneshot']['hpAfterSecond'] == 0, F['oneshot'])
        check('v4_parry_130ms_slowmo_duck_bell', F['parry']['result'] == 'parried' and abs(F['parry']['hitstop'] - 0.13) < 0.001 and abs(F['parry']['slowmo'] - 0.25) < 0.02
              and abs(F['parry']['scale'] - 0.35) < 0.01 and F['parry']['duck'] and abs(F['parry']['duck']['amount'] - 0.30) < 0.01 and F['parry']['duck']['db'] <= -10 and F['parry']['bell'] is not None
              and F['parry']['rings'] >= 1, F['parry'])
        check('v4_roll_cancel_back_half', F['rollCancel']['state'] == 'roll' and F['rollCancel']['count'] == 1, F['rollCancel'])
        check('v4_riposte_150ms', F['riposte']['state'] == 'riposte' and F['riposte']['count'] == 1 and F['riposte']['hit'] == 1 and abs(F['riposte']['hitstop'] - 0.15) < 0.001 and F['riposte']['camZoom'] > 0.5, F['riposte'])
        check('v4_dir_shake_decay', F['camFx']['dirShake'] is not None and (abs(F['camFx']['dirShake']['x']) + abs(F['camFx']['dirShake']['z'])) > 0.99 and abs(F['camFx']['dirShake']['amount'] - 0.55) < 0.2 and F['camFx']['decayedTo'] < 0.05 and F['camFx']['camPunch'] > 0.2, F['camFx'])

        # v4.2: swap in a clean software-GL tab between the heavy sections (keeps SwiftShader from dying under accumulated state)
        recycle_page()

        # ==================================================================== PRESERVED v3.1 SYSTEMS
        # SIX OATHS
        oaths = page.evaluate("() => window.__SOULS_DEBUG__.game.arena.pillars.map(p => ({ oath: p.oath, intact: p.intact }))")
        check('v4_six_oaths_present', len(oaths) == 6 and [o['oath'] for o in oaths] == ['HOLD', 'WAIT', 'COUNT', 'BURN', 'KNEEL', 'REMAIN'], [o['oath'] for o in oaths])
        page.evaluate("() => { const d = window.__SOULS_DEBUG__; d.reset(); d.pause(); d.game.bannerCd = 99; d.hideBanner(); d.triggerOathBroken(2); }")
        adv(page, 0.2)
        s_oath = st(page)
        check('v4_oath_break', s_oath['intactPillars'] == 5 and s_oath['oaths'][2]['intact'] is False and s_oath['pillarShatterCount'] >= 1, s_oath['intactPillars'])

        # camera occlusion + x-ray silhouette on the GLB mesh
        page.evaluate("() => { const d = window.__SOULS_DEBUG__; d.reset(); d.pause(); d.game.bannerCd = 99; d.hideBanner(); d.game.boss.cooldown = 999; }")
        occ = page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            g.boss.pos.set(0, 0, -4.6); g.player.pos.set(0, 0, 9.6);
            d.triggerCameraOcclusion(0);
            for (let i = 0; i < 40; i++) g.step(1/60);
            const a = d.getState(); const idx = a.occludedPillars[0] ?? 0; const fade = g.arena.pillars[idx].fadeOp; const op = g.arena.pillars[idx].shaftMat.opacity;
            return { occludedPillars: a.occludedPillars.slice(), playerOccluded: a.playerOccluded, silhouetteVisible: a.playerSilhouetteVisible, silhouetteK: a.silhouetteK, fade: +fade.toFixed(2), opacity: +op.toFixed(2), silhouetteMeshes: a.silhouetteMeshes }; }""")
        report['states']['occlusion'] = occ
        check('v4_camera_occlusion_fade_silhouette', len(occ['occludedPillars']) >= 1 and occ['playerOccluded'] is True and occ['silhouetteVisible'] is True and abs(occ['fade'] - 0.24) < 0.06 and abs(occ['opacity'] - 0.24) < 0.08 and occ['silhouetteMeshes'] >= 2, occ)

        # phase shift → 1.6 s invulnerable, floor collapse, fire chimneys
        page.evaluate("() => { const d = window.__SOULS_DEBUG__; d.reset(); d.pause(); d.hideBanner(); d.game.bannerCd = 99; d.game.boss.cooldown = 999; d.triggerOathBroken(0); }")
        adv(page, 0.15)
        ps = page.evaluate("() => { const d = window.__SOULS_DEBUG__, g = d.game; const r = d.triggerPhaseShift(); return { phase: r.bossPhase, state: r.bossState, dur: r.stateDur }; }")
        adv(page, 2.9)
        s_ps = st(page)
        report['states']['phase2'] = {'ps': ps, 'basin': s_ps['basinActive'], 'chimneys': s_ps['chimneys'], 'phase': s_ps['bossPhase'], 'state': s_ps['bossState']}
        check('v4_phase_shift_collapse', ps['state'] == 'phase_shift' and abs(ps['dur'] - 1.6) < 0.01 and s_ps['bossPhase'] == 2 and s_ps['basinActive'] is True and s_ps['chimneys'] > 0, report['states']['phase2'])

        # killcam (LAST BREATH)
        kc = page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game; const r = d.playKillcam('kill'); const a = d.getState().killcam;
            for (let i = 0; i < 30; i++) g.step(1/60);
            const ok = g.skipKillcam(); g.step(1/60); const b = d.getState().killcam;
            return { kind: r && r.kind, activeA: a && a.active, dur: a && a.dur, skipAccepted: ok, afterSkip: b && b.active, skippedFlag: b && b.skipped }; }""")
        check('v4_killcam_play_skip', kc['activeA'] is True and kc['skipAccepted'] is True and kc['afterSkip'] is False and kc['skippedFlag'] is True, kc)

        # endings A / B
        ea = page.evaluate("""() => { const d = window.__SOULS_DEBUG__; d.reset(); d.pause(); d.hideBanner(); const g = d.game; g.bannerCd = 99;
            g.over = true; g.victory = true; g.killcam.active = false; g.epilogueActive = false; g.endShown = false; g.endT = 0;
            d.triggerEndingChoice('kneel'); for (let i=0;i<200;i++){ g.step(1/60); if (g.endingShown) break; } return d.getState(); }""")
        check('v4_ending_a', ea.get('endingShown') != '' or ea.get('choiceActive') is True or ea.get('epilogueActive') is True, {'shown': ea.get('endingShown'), 'choice': ea.get('choiceActive'), 'epi': ea.get('epilogueActive')})
        page.evaluate("() => { const d = window.__SOULS_DEBUG__; const g = d.game; if (g.endShown) d.game.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; }")

        # practice beats tutorial — 4 steps + SKIP
        tut = page.evaluate("""() => { const d = window.__SOULS_DEBUG__; d.reset(); d.pause(); d.hideBanner(); const g = d.game; g.bannerCd = 99;
            d.startTutorial(true); g.step(1/60);
            const a = d.tutorialState(); const steps = [...document.querySelectorAll('.tut-step')].map(e => e.textContent.trim());
            d.skipTutorial(); g.step(1/60); const b = d.tutorialState(); return { a, steps, b }; }""")
        report['states']['tutorial'] = tut
        check('v4_tutorial_4_beats_skip', tut['a'].get('active') is True and len(tut['steps']) == 4 and tut['b'].get('active') is False and 'SKIP' in page.inner_text('#tut').upper(), tut['steps'])

        # pause / settings / localStorage profile
        prof = page.evaluate("""() => { const d = window.__SOULS_DEBUG__; const g = d.game; d.setPaused(false); g.setVow('unbound'); g.saveProfile();
            const raw = localStorage.getItem('pillarwarden.v3.profile'); const p = raw ? JSON.parse(raw) : null; g.setVow('none');
            const q = document.getElementById('qualitySel'); return { saved: !!p, vow: p && p.vow, quality: p && p.quality, overlay: !!document.getElementById('pauseOverlay'), qualityOptions: q ? q.options.length : 0 }; }""")
        check('v4_profile_pause_settings', prof['saved'] is True and prof['overlay'] is True and prof['qualityOptions'] == 3, prof)

        # keyboard + mouse bindings present in main.js (PC-only input map)
        kb = page.evaluate("""() => { const d = window.__SOULS_DEBUG__; const g = d.game; d.setPaused(false); d.reset(); d.pause(); g.bannerCd = 99; d.hideBanner();
            const out = {};
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ' })); g.step(1/60); out.j = g.player.state;
            d.reset(); d.pause(); g.bannerCd = 99; d.hideBanner();
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); g.step(1/60); out.space = g.player.state;
            d.reset(); d.pause(); g.bannerCd = 99; d.hideBanner();
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' })); g.step(1/60); out.shift = g.player.state;
            d.reset(); d.pause(); g.bannerCd = 99; d.hideBanner();
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' })); g.step(1/60); out.f = g.player.state;
            d.reset(); d.pause(); g.bannerCd = 99; d.hideBanner(); g.player.ember = 100;
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' })); g.step(1/60); out.e = g.player.state;
            d.reset(); d.pause(); g.bannerCd = 99; d.hideBanner(); g.player.ember = 100;
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' })); g.step(1/60); out.q = g.player.state;
            return out; }""")
        check('v4_keyboard_bindings', kb['j'] == 'attack' and kb['space'] == 'quickstep' and kb['shift'] == 'quickstep' and kb['f'] == 'parry' and kb['e'] == 'cinder' and kb['q'] == 'lance', kb)

        # ==================================================================== v4.1 AFFORDANCE PASS
        # ① OATH PILLARS: restrained amber seam shell + oath rune ring when whole → hot seams, bright ring, more dust when cracked
        PILLAR = page.evaluate("""() => {
          const d = window.__SOULS_DEBUG__, g = d.game, a = g.arena, out = {};
          d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999;
          g.player.pos.set(0, 0, 0); g.boss.pos.set(0, 0, -0.5); g.boss.state = 'stagger'; g.boss.stateDur = 99; g.boss.stateT = 0;
          for (let i = 0; i < 45; i++) g.step(1/60);
          const aff0 = d.affordance();
          out.intact = aff0.pillars[0];
          out.seamAll = aff0.pillars.map(q => q.seamOpacity);
          // damage pillar 1 (hp 2 -> 1): seam level, crack shell and ring step up
          a.damagePillar(a.pillars[1], 1, { x: 0.4, z: 0.9 });
          for (let i = 0; i < 40; i++) g.step(1/60);
          out.cracked = d.affordance().pillars[1];
          const c0 = a.pillars[1].crumbCount; for (let i = 0; i < 60; i++) g.step(1/60); out.crackedDustPerSec = a.pillars[1].crumbCount - c0;
          const c1 = a.pillars[0].crumbCount; for (let i = 0; i < 60; i++) g.step(1/60); out.intactDustPerSec = a.pillars[0].crumbCount - c1;
          // shatter pillar 2 -> seam + ring go dark
          a.damagePillar(a.pillars[2], 2, { x: 0, z: 1 });
          for (let i = 0; i < 12; i++) g.step(1/60);
          out.broken = d.affordance().pillars[2];
          return out;
        }""")
        report['affordance']['pillars'] = PILLAR
        pi, pc, pb = PILLAR['intact'], PILLAR['cracked'], PILLAR['broken']
        check('v41_pillar_intact_restrained_seam_ring',
              pi['intact'] is True and pi['hp'] == 2 and 0.12 <= pi['seamOpacity'] <= 0.28 and pi['crackOpacity'] == 0
              and 0.18 <= pi['ringOpacity'] <= 0.36 and pi['ringVisible'] is True
              and all(0.1 < q < 0.28 for q in PILLAR['seamAll']), pi)
        check('v41_pillar_cracked_seam_brightens',
              pc['intact'] is True and pc['hp'] == 1 and pc['seamLevel'] >= pi['seamLevel'] * 2.0 and pc['seamOpacity'] >= 0.3
              and pc['seamOpacity'] >= pi['seamOpacity'] * 1.5 and pc['crackOpacity'] > 0.6 and pc['ringOpacity'] >= pi['ringOpacity'] * 1.3, pc)
        check('v41_pillar_cracked_dust_increase',
              PILLAR['crackedDustPerSec'] >= 4 and PILLAR['crackedDustPerSec'] > PILLAR['intactDustPerSec'] + 2,
              {'cracked': PILLAR['crackedDustPerSec'], 'intact': PILLAR['intactDustPerSec']})
        check('v41_pillar_broken_ring_dark',
              pb['intact'] is False and pb['ringOpacity'] <= 0.02 and pb['seamOpacity'] <= 0.02 and pb['ringVisible'] is False, pb)

        # ② BRAZIERS: amber highlight + teeter sway near the player OR the Warden; toppling pours embers along the fall vector
        BRAZ = page.evaluate("""() => {
          const d = window.__SOULS_DEBUG__, g = d.game, a = g.arena, out = {};
          d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999;
          g.player.pos.set(0, 0, 0); g.boss.pos.set(0, 0, -0.5); g.boss.state = 'stagger'; g.boss.stateDur = 99; g.boss.stateT = 0;
          for (let i = 0; i < 55; i++) g.step(1/60);
          out.far = d.affordance().braziers.map(q => q.hl);
          // player near brazier 2 (4.4,-4.4), Warden parked in the centre
          g.player.pos.set(3.1, 0, -3.4); g.boss.pos.set(0, 0, 0.4);
          let pk = 0, sway = 0, ring = 0, bowl = 0, glow = 0;
          for (let i = 0; i < 90; i++) { g.step(1/60); const q = d.affordance().braziers[2];
            pk = Math.max(pk, q.hl); sway = Math.max(sway, Math.abs(q.innerRotZ)); ring = Math.max(ring, q.hlRingOpacity);
            bowl = Math.max(bowl, q.bowlEmissive); glow = Math.max(glow, q.hlGlowOpacity); }
          out.nearPlayer = { peak: +pk.toFixed(3), sway: +sway.toFixed(4), ring: +ring.toFixed(3), bowl: +bowl.toFixed(3), glow: +glow.toFixed(3),
                             hl: d.affordance().braziers.map(q => +q.hl.toFixed(2)) };
          // Warden near brazier 0 (4.4,4.4): boss 1.7 m away, player within 4.6 m of the boss but > 4.2 m from every brazier
          g.player.pos.set(0.5, 0, 0.5); g.boss.pos.set(3.2, 0, 3.2); g.boss.state = 'stagger'; g.boss.stateDur = 99; g.boss.stateT = 0;
          let bpk = 0;
          for (let i = 0; i < 70; i++) { g.step(1/60); bpk = Math.max(bpk, d.affordance().braziers[0].hl); }
          out.nearBoss = { peak: +bpk.toFixed(3), hl: d.affordance().braziers.map(q => +q.hl.toFixed(2)) };
          // topple brazier 0 toward the Warden: dir = (3.2-4.4, 3.2-4.4)
          const bz = a.braziers[0];
          const dir = { x: 3.2 - bz.x0, z: 3.2 - bz.z0 }; const dl = Math.hypot(dir.x, dir.z); const ux = dir.x / dl, uz = dir.z / dl;
          const spillBefore = bz.spillCount;
          a.toppleBrazier(bz, dir);
          let spillMax = 0, topplingSeen = false, dirSnap = null, toppled = false;
          let dotSum = 0, nDot = 0;
          for (let i = 0; i < 40; i++) {
            g.step(1/60);
            const q = d.affordance().braziers[0];
            if (q.state === 'toppling') topplingSeen = true;
            spillMax = Math.max(spillMax, q.spillCount); dirSnap = q.spillDir;
            if (i === 7) {
              for (const em of g.effects.emberPool) { if (!em.active) continue;
                const dxp = em.sprite.position.x - bz.x0, dzp = em.sprite.position.z - bz.z0;
                if (Math.hypot(dxp, dzp) > 3.6) continue; const sp = Math.hypot(em.vx, em.vz); if (sp < 0.3) continue;
                dotSum += (em.vx * ux + em.vz * uz) / sp; nDot++; }
            }
            if (q.state === 'toppled') { toppled = true; break; }
          }
          out.spill = { before: spillBefore, spillMax, topplingSeen, toppled, dirSnap, wantDir: [+ux.toFixed(3), +uz.toFixed(3)],
                        fireZones: a.activeFireCount(), emberAlign: nDot ? +(dotSum / nDot).toFixed(2) : 0, emberN: nDot };
          return out;
        }""")
        report['affordance']['braziers'] = BRAZ
        npv, nbv, spv = BRAZ['nearPlayer'], BRAZ['nearBoss'], BRAZ['spill']
        check('v41_brazier_far_no_highlight', all(q <= 0.02 for q in BRAZ['far']), BRAZ['far'])
        check('v41_brazier_highlight_near_player',
              npv['peak'] >= 0.7 and npv['ring'] >= 0.35 and npv['bowl'] >= 0.5 and npv['glow'] >= 0.15 and npv['sway'] >= 0.008
              and npv['hl'][2] >= 0.7 and max(npv['hl'][0], npv['hl'][1], npv['hl'][3]) <= 0.05, npv)
        check('v41_brazier_highlight_near_boss',
              nbv['peak'] >= 0.7 and nbv['hl'][0] >= 0.7 and max(nbv['hl'][1], nbv['hl'][2], nbv['hl'][3]) <= 0.05, nbv)
        check('v41_brazier_topple_spill_directional',
              spv['topplingSeen'] is True and spv['toppled'] is True and spv['spillMax'] >= 8 and spv['fireZones'] >= 1
              and abs(spv['dirSnap'][0] - spv['wantDir'][0]) < 0.01 and abs(spv['dirSnap'][1] - spv['wantDir'][1]) < 0.01
              and spv['emberN'] >= 6 and spv['emberAlign'] >= 0.35, spv)

        # ③ PARRY-WINDOW GLINT: sharp cross on blade + chest rune, only PARRY_GLINT_LEAD before a parryable strike;
        #    pressing on the glint parries the blow; non-parryable charge never glints; delayed slam glints in slam_hold only
        GLINT = page.evaluate("""() => {
          const d = window.__SOULS_DEBUG__, g = d.game, out = {};
          d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999;
          g.player.pos.set(0, 0, -1.2); g.player.yaw = Math.PI; g.boss.pos.set(0, 0, -4.2); g.boss.yaw = 0; g.lockOn = true;
          g.player.hp = g.player.maxHp; g.player.stamina = 100; g.input.x = 0; g.input.y = 0;
          g.setBossState('sweep_tele', 0.72);
          let glintFrame = -1, pressFrame = -1, hitFrame = -1, gl = null, early = null;
          for (let i = 0; i < 90; i++) {
            g.step(1/60);
            const s = d.getState(), q = d.affordance();
            if (i === 9) early = { active: s.parryGlintActive, count: s.parryGlintCount,
                                  rem: +((g.boss.state === 'sweep_tele' ? (g.boss.stateDur - g.boss.stateT) + 0.07 : -1)).toFixed(3) };
            if (s.parryGlintActive && glintFrame < 0) {
              glintFrame = i;
              gl = { kind: s.parryGlintKind, lead: s.parryGlintLead, count: s.parryGlintCount, sprites: q.glint.sprites,
                     bladePos: s.parryGlintPos, chest: q.glint.chest, state: g.boss.state, stateT: +g.boss.stateT.toFixed(3), dur: q.glint.dur };
              d.pressParry(); pressFrame = i;
            }
            if (pressFrame >= 0 && g.counters.parryCount > 0 && hitFrame < 0) { hitFrame = i; break; }
            if (pressFrame >= 0 && (g.player.state === 'hurt' || g.player.state === 'knock')) { hitFrame = i; break; }
          }
          // was the glint absent while the strike was still far off? (frame 10 of the 0.72 s telegraph → rem ≈ 0.68)
          out.sweep = { glintFrame, pressFrame, hitFrame, gapFrames: hitFrame - glintFrame, gl, early, parried: g.counters.parryCount,
                        playerState: g.player.state, playerHp: g.player.hp, lastAction: g.lastAction };
          // the glint is short-lived: 45 frames later (hitstop + slow-mo + recovery) no glint remains
          for (let i = 0; i < 45; i++) g.step(1/60);
          const sAfter = d.getState();
          out.afterExpire = { active: sAfter.parryGlintActive, sprites: sAfter.glintsActive };
          // (b) non-parryable charge → no glint at all
          d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999;
          g.player.pos.set(0, 0, 4.0); g.boss.pos.set(0, 0, -1.0); g.lockOn = true;
          const c0 = g.parryGlintCount;
          g.setBossState('charge_tele', 0.7); g.boss.atkDir.set(0, 0, 1);
          for (let i = 0; i < 40; i++) g.step(1/60);
          out.charge = { count0: c0, count1: g.parryGlintCount, state: g.boss.state };
          // (c) delayed slam: no glint inside slam_tele, glint at the end of slam_hold; a press on it parries the slam
          d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999;
          g.player.pos.set(0, 0, -1.0); g.player.yaw = Math.PI; g.boss.pos.set(0, 0, -4.4); g.boss.yaw = 0; g.lockOn = true;
          g.player.hp = g.player.maxHp; g.player.stamina = 100; g.input.x = 0; g.input.y = 0;
          g.boss.slamDelayed = true; g.boss.atkPoint.set(0, 0, -1.0);
          const s0 = g.parryGlintCount;
          g.setBossState('slam_tele', 0.72);
          let teleGlint = false, holdGlint = false, holdFireState = '', parriedSlam = false, sawHit = false;
          for (let i = 0; i < 140; i++) {
            g.step(1/60);
            const s = d.getState();
            if (g.boss.state === 'slam_tele' && s.parryGlintCount > s0) teleGlint = true;
            if (g.boss.state === 'slam_hold' && s.parryGlintCount > s0 && !holdGlint) { holdGlint = true; holdFireState = g.boss.state; d.pressParry(); }
            if (holdGlint && g.counters.parryCount > 0) { parriedSlam = true; break; }
            if (g.player.state === 'hurt' || g.player.state === 'knock' || g.boss.state === 'slam_hit' || g.boss.state === 'recover') { sawHit = true; break; }
          }
          out.delayedSlam = { teleGlint, holdGlint, holdFireState, parriedSlam, sawHit, parryCount: g.counters.parryCount, playerHp: g.player.hp,
                              count: g.parryGlintCount - s0 };
          return out;
        }""")
        report['affordance']['glint'] = GLINT
        sw, gx, dl_ = GLINT['sweep'], (GLINT['sweep'].get('gl') or {}), GLINT['delayedSlam']
        ea = sw.get('early') or {}
        check('v41_parry_glint_fires_before_parryable_strike',
              bool(gx) and gx.get('kind') == 'sweep_tele' and 0.12 <= gx.get('lead', 0) <= 0.165 and gx.get('count') == 1
              and gx.get('sprites', 0) >= 3 and 1.0 <= gx.get('bladePos', [0, 0, 0])[1] <= 3.6 and 2.5 <= gx.get('chest', [0, 0, 0])[1] <= 4.2
              and abs(gx.get('dur', 0) - 0.20) < 0.001 and ea.get('active') is False and ea.get('rem', 0) > 0.5, {'gl': gx, 'early': ea})
        check('v41_parry_glint_reaction_parries',
              sw['parried'] == 1 and sw['playerState'] == 'parry_success' and sw['playerHp'] == 100 and 6 <= sw['gapFrames'] <= 13, sw)
        check('v41_parry_glint_short_lived',
              GLINT['afterExpire']['active'] is False and GLINT['afterExpire']['sprites'] == 0, GLINT['afterExpire'])
        check('v41_parry_glint_not_on_unparryable',
              GLINT['charge']['count1'] == GLINT['charge']['count0'] and GLINT['charge']['state'] in ('charge_tele', 'charge_go'), GLINT['charge'])
        check('v41_parry_glint_delayed_slam_only_in_hold',
              dl_['teleGlint'] is False and dl_['holdGlint'] is True and dl_['holdFireState'] == 'slam_hold'
              and dl_['parriedSlam'] is True and dl_['parryCount'] == 1, dl_)

        # v4.2: fresh tab before the graphic/feel block as well
        recycle_page()

        # ==================================================================== v4.2 GRAPHIC / HIT-FEEL PASS
        # squash & stretch · boss recoil / kneel · planar reflection + sheen + chimney aura · motion blur · cloth / floor clamp
        report['v42']['reflection0'] = page.evaluate('window.__SOULS_DEBUG__.reflection()')
        V42 = page.evaluate("""() => {
          const d = window.__SOULS_DEBUG__, g = d.game, out = {};
          const resetA = (px=0, pz=-2.0, bx=0, bz=-4.2, lock=true) => {
            g.reset(); d.hideBanner(); g.pause(); g.boss.cooldown = 999; g.boss.lastAttack = '';
            g.player.pos.set(px,0,pz); g.player.yaw = Math.PI; g.boss.pos.set(bx,0,bz); g.boss.yaw = 0; g.lockOn = lock;
            g.player.stamina = 100; g.player.ember = 100; g.player.hp = g.player.maxHp;
            g.boss.state = 'idle'; g.boss.stateT = 0; g.boss.hp = g.boss.maxHp; g.boss.phase = 1; g.boss.posture = 0; g.input.x = 0; g.input.y = 0;
            g.step(1/60); g.step(1/60);
          };
          // ---- 1. idle baseline
          resetA(0, -2.0, 0, -4.2, true); g.step(1/60);
          const v0 = d.v42(); const mb0 = d.motionBlur();
          out.idle = { bossY: v0.squash.boss.y, playerY: v0.squash.player.y, blurK: v0.blur.k, mb: mb0,
            bodyX: v0.reaction.bodyX, modelPivotX: v0.reaction.modelPivotX, sheenBossK: v0.sheen.boss.k,
            bossMinY: v0.cloth.floorClamp.bossMinY, playerMinY: v0.cloth.floorClamp.playerMinY };
          // ---- 2. heavy hit: squash both actors + reel + blur, frozen in hit-stop, then decay
          resetA(0, -2.0, 0, -4.2, true);
          d.attackHeavy();
          let guard = 0; while (g.counters.hitCount === 0 && guard++ < 40) g.step(1/60);
          const v1 = d.v42(); const mb1 = d.motionBlur(); const hs1 = g.hitstop;
          g.step(1/60);
          const v1b = d.v42(); const hs1b = g.hitstop;
          out.heavy = { squashBoss: v1.squash.boss, squashPlayer: v1.squash.player, volBoss: v1.squash.volumeErrBoss, volPlayer: v1.squash.volumeErrPlayer,
            maxAmpBoss: v1.squash.maxAmpBoss, maxAmpPlayer: v1.squash.maxAmpPlayer, total: v1.squash.total,
            holdT: v1b.squash.boss.t, holdY: v1b.squash.boss.y, hitstop: +hs1.toFixed(3), hitstopAfter: +hs1b.toFixed(3),
            reel: v1.reaction.reel, reelShape: v1.reaction.reelShape, bodyX: v1.reaction.bodyX, modelPivotX: v1.reaction.modelPivotX, reelCount: v1.reaction.reelCount,
            blur: v1.blur, mb: mb1 };
          guard = 0; while (g.hitstop > 0 && guard++ < 30) g.step(1/60);
          g.step(1/60); g.step(1/60); g.step(1/60);
          const v1c = d.v42();
          out.heavyReel = { reelShape: v1c.reaction.reelShape, bodyX: v1c.reaction.bodyX, modelPivotX: v1c.reaction.modelPivotX, reelT: v1c.reaction.reelT };
          for (let i = 0; i < 36; i++) g.step(1/60);
          const v2 = d.v42();
          out.heavyAfter = { bossY: v2.squash.boss.y, playerY: v2.squash.player.y, blurK: v2.blur.k, mb: d.motionBlur(), bodyX: v2.reaction.bodyX };
          // ---- 3. light hit: small squash + small reel
          resetA(0, -2.0, 0, -4.2, true);
          d.attackLight();
          guard = 0; while (g.counters.hitCount === 0 && guard++ < 30) g.step(1/60);
          const v3 = d.v42();
          out.light = { bossK: v3.squash.boss.k, bossY: v3.squash.boss.y, reel: v3.reaction.reel, reelShape: v3.reaction.reelShape, blurK: v3.blur.k };
          // ---- 4. parry → boss compress + player stretch; then the knight is hurt → knight compress
          resetA(0, -2.0, 0, -4.6, true);
          d.pressParry(); g.step(1/60); g.step(1/60);
          g.bossAttackPlayer(22, { x: 0, z: 1 }, 0.3, { parryable: true, source: 'sweep' });
          g.step(1/60);
          const v4 = d.v42(); const mb4 = d.motionBlur();
          out.parry = { bossK: v4.squash.boss.k, bossY: v4.squash.boss.y, playerK: v4.squash.player.k, playerY: v4.squash.player.y, playerXZ: v4.squash.player.xz,
            volBoss: v4.squash.volumeErrBoss, volPlayer: v4.squash.volumeErrPlayer, reel: v4.reaction.reel, blurK: v4.blur.k, mb: mb4 };
          resetA(0, -2.0, 0, -4.6, true);
          g.player.state = 'idle'; g.player.iframe = false;
          g.bossAttackPlayer(20, { x: 0, z: 1 }, 0.3, { parryable: false, source: 'slam' });
          g.step(1/60);
          const v5 = d.v42();
          out.hurt = { playerK: v5.squash.player.k, playerY: v5.squash.player.y, playerXZ: v5.squash.player.xz, bossK: v5.squash.boss.k, volPlayer: v5.squash.volumeErrPlayer, blurK: v5.blur.k };
          // ---- 5. stagger kneel (posture break) + stunned state
          resetA(0, -2.0, 0, -4.2, true);
          g.boss.posture = 90; g.addBossPosture(20);
          for (let i = 0; i < 50; i++) g.step(1/60);
          const v6 = d.v42();
          out.stagger = { state: v6.reaction.state, kneelK: v6.reaction.kneelK, bodyX: v6.reaction.bodyX, bodyY: v6.reaction.bodyY, bodyZ: v6.reaction.bodyZ,
            headX: v6.reaction.headX, spineX: v6.reaction.spineX, modelPivotZ: v6.reaction.modelPivotZ,
            kneelComp: v6.squash.boss.kneelComp, totalY: v6.squash.boss.totalY, scaleY: v6.squash.boss.scaleY, baseScale: v6.squash.boss.baseScale,
            floorPenRaw: v6.reaction.kneelPenRaw, floorRaised: v6.reaction.kneelRaised, bossMinY: v6.cloth.floorClamp.bossMinY,
            kneelCount: v6.reaction.kneelCount, squashPeak: v6.squash.boss.peak, squashMaxAmp: v6.squash.maxAmpBoss,
            sheenK: v6.sheen.boss.k, volBoss: v6.squash.volumeErrBoss };
          g.boss.state = 'stunned'; g.boss.stateT = 0; g.boss.stateDur = 2.2;
          for (let i = 0; i < 24; i++) g.step(1/60);
          const v6b = d.v42();
          out.stunned = { state: v6b.reaction.state, kneelK: v6b.reaction.kneelK, kneelComp: v6b.squash.boss.kneelComp, totalY: v6b.squash.boss.totalY,
            bodyZ: v6b.reaction.bodyZ, headX: v6b.reaction.headX, bodyX: v6b.reaction.bodyX, bossMinY: v6b.cloth.floorClamp.bossMinY };
          // ---- 6. riposte → buckle kneel + reel, then recovers to full height
          resetA(0, -2.0, 0, -4.2, true);
          g.boss.state = 'stagger'; g.boss.stateDur = 2.6; g.boss.stateT = 0;
          d.attackLight();
          const ripState = g.player.state; const hc0 = g.counters.hitCount;
          guard = 0; while (g.counters.hitCount === hc0 && guard++ < 90) g.step(1/60);
          guard = 0; while (g.hitstop > 0 && guard++ < 30) g.step(1/60);
          for (let i = 0; i < 6; i++) g.step(1/60);
          const v7 = d.v42(); const mb7 = d.motionBlur();
          out.riposte = { ripState, state: v7.reaction.state, stateT: v7.reaction.stateT, kneelK: v7.reaction.kneelK, kneelT: v7.reaction.kneelT, kneelDur: v7.reaction.kneelDur,
            kneelComp: v7.squash.boss.kneelComp, totalY: v7.squash.boss.totalY, reelShape: v7.reaction.reelShape, bodyZ: v7.reaction.bodyZ, bodyX: v7.reaction.bodyX,
            bossMinY: v7.cloth.floorClamp.bossMinY, blurK: v7.blur.k, mb: mb7, squashPeak: v7.squash.boss.peak, kneelCount: v7.reaction.kneelCount };
          for (let i = 0; i < 70; i++) g.step(1/60);
          const v7b = d.v42();
          out.riposteAfter = { state: v7b.reaction.state, kneelK: v7b.reaction.kneelK, totalY: v7b.squash.boss.totalY };
          // ---- 7. phase shift: kneel peak, then basin collapse closes the reflection centre (puddle ring stays)
          resetA(0, 4.0, 0, -1.0, true);
          g.boss.hp = 520; d.triggerPhaseShift();
          let kneelPeak = 0, phaseComp = 0, minY = 9, sheenPeak = 0, phaseStateSeen = '';
          for (let i = 0; i < 70; i++) { g.step(1/60); const q = d.v42();
            if (q.reaction.state === 'phase_shift') { phaseStateSeen = 'phase_shift'; kneelPeak = Math.max(kneelPeak, q.reaction.kneelK); phaseComp = Math.max(phaseComp, q.squash.boss.kneelComp); minY = Math.min(minY, q.cloth.floorClamp.bossMinY); sheenPeak = Math.max(sheenPeak, q.sheen.boss.k); } }
          out.phase = { phaseStateSeen, kneelPeak: +kneelPeak.toFixed(3), phaseComp: +phaseComp.toFixed(3), minY: +minY.toFixed(3), sheenPeak: +sheenPeak.toFixed(3) };
          for (let i = 0; i < 70; i++) g.step(1/60);
          const refl1 = d.reflection();
          out.collapse = { basin: g.getState().basinActive, centerK: refl1.centerK, uCenterK: refl1.uCenterK, meshVisible: refl1.meshVisible, enabled: refl1.enabled, strength: refl1.strength, lastError: refl1.lastError };
          g.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; for (let i = 0; i < 30; i++) g.step(1/60);
          const refl2 = d.reflection();
          out.afterReset = { centerK: refl2.centerK, uCenterK: refl2.uCenterK };
          // ---- 8. translucent chimney aura
          g.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999;
          d.triggerOathBroken(1); d.triggerOathBroken(4);
          d.triggerPhaseShift(); g.step(1/60); for (let i = 0; i < 150; i++) g.step(1/60);
          const a = g.arena; const basin2 = g.getState().basinActive;
          a.forceChimneyErupt(0); a.forceChimneyErupt(1);
          let auraPeak = 0, auraVis = 0, auraActive = 0, lastEruptK = 0;
          for (let i = 0; i < 115; i++) { g.step(1/60); const info = a.chimneyAuraInfo(); auraPeak = Math.max(auraPeak, info.maxK); auraVis = Math.max(auraVis, info.visible); if (info.visible > 0) auraActive++; if (info.lastErupt) lastEruptK = Math.max(lastEruptK, info.lastErupt.k); }
          const info1 = a.chimneyAuraInfo();
          out.aura = { basin: basin2, total: info1.total, peakK: +auraPeak.toFixed(3), vis: auraVis, activeFrames: auraActive, lastEruptK: +lastEruptK.toFixed(3), shell: info1.shell };
          g.reset(); d.pause(); g.bannerCd = 99;
          out.auraAfterReset = a.chimneyAuraInfo();
          // ---- 9. warm sheen uniforms (compiled into the GLB StandardMaterial via onBeforeCompile)
          resetA(0.5, -1.4, -0.4, -3.6, true);
          for (let i = 0; i < 20; i++) g.step(1/60);
          const v9 = d.v42();
          const su = g.bossRig.materials[0] && g.bossRig.materials[0].userData.sheenUniforms;
          const pu = g.playerRig.materials[0] && g.playerRig.materials[0].userData.sheenUniforms;
          out.sheen = { player: v9.sheen.player, boss: v9.sheen.boss,
            bossUniformK: su ? +su.uSheenK.value.toFixed(3) : null, playerUniformK: pu ? +pu.uSheenK.value.toFixed(3) : null,
            bossPowerU: su ? su.uSheenPower.value : null, playerPowerU: pu ? pu.uSheenPower.value : null,
            bossCompiled: !!(g.bossRig.materials[0].userData.sheenCompiled), playerCompiled: !!(g.playerRig.materials[0].userData.sheenCompiled),
            bossLight: su ? su.uSheenLight.value.toArray().map(x => +x.toFixed(2)) : null, playerLight: pu ? pu.uSheenLight.value.toArray().map(x => +x.toFixed(2)) : null };
          // ---- 10. cloth colliders: roll (floor + capsule + back-plane clamps fire, post-clamp audit clean)
          g.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; g.boss.pos.set(0, 0, -8); g.boss.state = 'idle';
          g.player.pos.set(0, 0, 2.0); g.player.yaw = Math.PI; g.lockOn = false; g.player.stamina = 100;
          g.input.x = 1; g.input.y = 0; d.dodge();
          let rollSeen = '', rRollRaised = 0, rRollPen = 0;
          for (let i = 0; i < 26; i++) { g.step(1/60); if (g.player.state === 'roll') rollSeen = 'roll';
            const fc = d.v42().cloth.floorClamp; rRollRaised = Math.max(rRollRaised, fc.playerRaised); rRollPen = Math.max(rRollPen, fc.playerPenRaw); }
          g.input.x = 0; g.input.y = 0;
          const v10 = d.v42();
          out.roll = { rollSeen, peakRaised: +rRollRaised.toFixed(3), peakPenRaw: +rRollPen.toFixed(3), totals: v10.cloth.cape.totals, stats: v10.cloth.cape.stats, fc: v10.cloth.floorClamp, volPlayer: v10.squash.volumeErrPlayer };
          // ---- 11. basin: cape floor + rig clamp follow the real floor (-1.2) while rolling in the pit
          g.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999;
          d.triggerOathBroken(0); d.triggerOathBroken(2); g.boss.hp = 520; d.triggerPhaseShift();
          for (let i = 0; i < 150; i++) g.step(1/60);
          const basin3 = g.getState().basinActive;
          g.boss.pos.set(-9, 0, -9); g.boss.state = 'stagger'; g.boss.stateDur = 99; g.boss.stateT = 0;
          g.player.pos.set(0.0, 0, 0.3); g.player.yaw = Math.PI; g.lockOn = false; g.player.stamina = 100; g.player.hp = g.player.maxHp; g.player.state = 'idle'; g.player.stateT = 0;
          for (let i = 0; i < 12; i++) g.step(1/60);
          g.input.x = 1; g.input.y = 0; d.dodge();
          let bMinGap = 9;
          for (let i = 0; i < 22; i++) { g.step(1/60); const q = d.v42(); bMinGap = Math.min(bMinGap, q.cloth.cape.stats.minFloorGap); }
          g.input.x = 0; g.input.y = 0;
          const v11 = d.v42(); const fy = g.getState().floorY;
          out.basin = { basin: basin3, floorY: fy, totals: v11.cloth.cape.totals, stats: v11.cloth.cape.stats, minGapOverRoll: +bMinGap.toFixed(3), fc: v11.cloth.floorClamp, capeTip: v11.cloth.cape.tip, playerPos: g.getState().playerPos, blurPeak: v11.blur.peak };
          // ---- 12. motion blur: rest off · quickstep · perfect dodge · decay
          g.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999;
          for (let i = 0; i < 40; i++) g.step(1/60);
          out.blurIdle = { k: d.v42().blur.k, mb: d.motionBlur(), post: d.post() };
          g.player.pos.set(0, 0, 2.0); g.boss.pos.set(0, 0, -1.5); g.lockOn = true; g.player.stamina = 100; g.player.hp = g.player.maxHp;
          d.quickstep(1, 0.0);
          let qPeak = 0, qStrength = 0, qEnabled = false, qTag = '';
          for (let i = 0; i < 10; i++) { g.step(1/60); const q = d.v42(); const m = d.motionBlur(); if (q.blur.k > qPeak) qPeak = q.blur.k; if (m.strength > qStrength) qStrength = m.strength; if (m.enabled) qEnabled = true; if (q.blur.tag) qTag = q.blur.tag; }
          out.blurQuick = { peak: +qPeak.toFixed(3), strength: +qStrength.toFixed(4), enabled: qEnabled, tag: qTag };
          for (let i = 0; i < 45; i++) g.step(1/60);
          out.blurAfter = { k: d.v42().blur.k, mb: d.motionBlur() };
          g.player.state = 'quickstep'; g.player.stateT = 0; g.player.dur = 0.34; g.player.iframe = true; g.player.perfectDodgeDone = false; g.player.counterWindow = 0;
          const pdRes = g.bossAttackPlayer(24, { x: -1, z: 0 }, 0.3, { parryable: true, source: 'sweep' });
          let pPeak = 0, pStrength = 0, pHold = 0;
          for (let i = 0; i < 16; i++) { g.step(1/60); const q = d.v42(); const m = d.motionBlur(); pPeak = Math.max(pPeak, q.blur.k); pStrength = Math.max(pStrength, m.strength); pHold = Math.max(pHold, q.blur.hold); }
          out.blurPerfect = { pdRes, peak: +pPeak.toFixed(3), strength: +pStrength.toFixed(4), hold: +pHold.toFixed(3) };
          for (let i = 0; i < 50; i++) g.step(1/60);
          out.blurEnd = { k: d.v42().blur.k, mb: d.motionBlur() };
          // ---- 13. sword anchor (footY fix) + WebGL error state
          g.reset(); d.pause(); g.bannerCd = 99; g.step(1/60);
          const v12 = d.v42();
          out.anchor = { player: v12.swordAnchor.player, boss: v12.swordAnchor.boss };
          out.glError = d.renderer.getContext().getError();
          return out;
        }""")
        report['v42']['tests'] = V42
        r0_ = report['v42']['reflection0']
        check('v42_planar_reflection_active',
              r0_.get('present') is True and r0_.get('enabled') is True and r0_.get('meshVisible') is True
              and 0.20 <= r0_.get('strength', 0) <= 0.45 and r0_.get('targetSize', [999, 999])[0] <= 512 and r0_.get('targetSize', [0, 0])[1] <= 288
              and r0_.get('renderCount', 0) >= 1 and r0_.get('lastError') == '' and r0_.get('frameSkip', 0) >= 2
              and 0.001 < r0_.get('meshY', 0) < 0.05 and r0_.get('radius', 0) >= 10, r0_)
        idle_, hvy, hral = V42['idle'], V42['heavy'], V42['heavyReel']
        sb_, sp_ = hvy['squashBoss'], hvy['squashPlayer']
        check('v42_squash_heavy_boss_compress_player_stretch',
              sb_['k'] >= 0.05 and sb_['y'] >= 1.04 and sb_['xz'] <= 0.99 and abs(hvy['volBoss']) <= 0.01
              and abs(sb_['scaleY'] - sb_['baseScale'] * sb_['y']) <= 0.005
              and sp_['k'] <= -0.02 and sp_['y'] <= 0.98 and sp_['xz'] >= 1.01 and abs(hvy['volPlayer']) <= 0.01
              and abs(sp_['scaleY'] - sp_['baseScale'] * sp_['y']) <= 0.005
              and sb_['peak'] <= hvy['maxAmpBoss'] + 1e-6 and sp_['peak'] <= hvy['maxAmpPlayer'] + 1e-6
              and 0.10 <= sb_['dur'] <= 0.15 and 0.10 <= sp_['dur'] <= 0.15, {'boss': sb_, 'player': sp_})
        check('v42_squash_frozen_in_hitstop_and_decays',
              hvy['hitstop'] >= 0.05 and hvy['hitstopAfter'] > 0 and abs(hvy['holdT']) < 0.001 and abs(hvy['holdY'] - sb_['y']) < 0.002
              and abs(V42['heavyAfter']['bossY'] - 1) < 0.005 and abs(V42['heavyAfter']['playerY'] - 1) < 0.005,
              {'holdT': hvy['holdT'], 'holdY': hvy['holdY'], 'after': V42['heavyAfter']['bossY']})
        check('v42_reel_heavy_back_pitch_light_smaller',
              hvy['reelCount'] >= 1 and hvy['reelShape'] >= 0.5 and hvy['bodyX'] <= idle_['bodyX'] - 0.04 and hvy['modelPivotX'] <= idle_['modelPivotX'] - 0.05
              and hral['reelShape'] >= 0.2 and hral['bodyX'] <= idle_['bodyX'] - 0.02 and hral['modelPivotX'] <= idle_['modelPivotX'] - 0.02
              and V42['light']['reel'] <= 0.4 and V42['light']['reel'] < hvy['reel'] and V42['light']['bossK'] < sb_['k'],
              {'idle': idle_, 'heavy': {'k': hvy['reel'], 's': hvy['reelShape'], 'bx': hvy['bodyX'], 'mp': hvy['modelPivotX']}, 'after': hral, 'light': V42['light']})
        par = V42['parry']; hrt = V42['hurt']
        check('v42_squash_parry_and_player_hurt',
              par['bossK'] >= 0.04 and par['bossY'] >= 1.03 and par['playerK'] <= -0.02 and par['playerY'] <= 0.985 and par['playerXZ'] >= 1.01
              and abs(par['volBoss']) <= 0.01 and abs(par['volPlayer']) <= 0.01 and par['reel'] >= 0.3
              and hrt['playerK'] >= 0.04 and hrt['playerY'] >= 1.03 and hrt['playerXZ'] <= 0.99 and hrt['bossK'] <= -0.01 and abs(hrt['volPlayer']) <= 0.01,
              {'parry': par, 'hurt': hrt})
        stg, stn, phs = V42['stagger'], V42['stunned'], V42['phase']
        check('v42_kneel_stagger_stun_low_compressed_tilted',
              stg['state'] == 'stagger' and stg['kneelK'] >= 0.95 and stg['kneelComp'] >= 0.18 and stg['totalY'] <= 0.82
              and 0.05 <= stg['bodyX'] <= 0.24 and abs(stg['bodyZ']) >= 0.025 and stg['headX'] >= 0.3 and stg['spineX'] >= 0.08
              and stg['kneelCount'] >= 1 and abs(stg['scaleY'] - stg['baseScale'] * stg['totalY']) <= 0.01
              and stn['state'] == 'stunned' and stn['kneelK'] >= 0.95 and stn['kneelComp'] >= 0.15 and stn['totalY'] <= 0.86 and abs(stn['bodyZ']) >= 0.02,
              {'stagger': stg, 'stunned': stn})
        check('v42_kneel_floor_clamped_no_penetration',
              stg['floorPenRaw'] >= 0.1 and stg['floorRaised'] >= 0.1 and 0.002 <= stg['bossMinY'] <= 0.03
              and 0.002 <= stn['bossMinY'] <= 0.03 and 0.002 <= idle_['bossMinY'] <= 0.05 and -0.002 <= idle_['playerMinY'] <= 0.05
              and phs['phaseStateSeen'] == 'phase_shift' and phs['kneelPeak'] >= 0.7 and phs['phaseComp'] >= 0.12 and 0.002 <= phs['minY'] <= 0.03,
              {'stagger': {'penRaw': stg['floorPenRaw'], 'raised': stg['floorRaised'], 'minY': stg['bossMinY']}, 'phase': phs, 'idle': idle_})
        rip, ripa = V42['riposte'], V42['riposteAfter']
        check('v42_riposte_buckle_kneel_then_rise',
              rip['ripState'] == 'riposte' and rip['state'] == 'recover' and rip['kneelK'] >= 0.2 and rip['kneelDur'] >= 0.5 and rip['kneelT'] < rip['kneelDur']
              and rip['kneelComp'] >= 0.03 and rip['totalY'] <= 0.95 and rip['reelShape'] >= 0.05 and rip['bodyZ'] >= 0.03 and 0.002 <= rip['bossMinY'] <= 0.03
              and rip['kneelCount'] >= 1 and ripa['kneelK'] <= 0.02 and abs(ripa['totalY'] - 1) <= 0.01,
              {'riposte': rip, 'after': ripa})
        col = V42['collapse']; ar = V42['afterReset']
        check('v42_reflection_centre_closes_on_collapse',
              col['basin'] is True and col['centerK'] <= 0.05 and col['uCenterK'] <= 0.05 and col['meshVisible'] is True and col['enabled'] is True and col['lastError'] == ''
              and ar['centerK'] >= 0.95 and ar['uCenterK'] >= 0.95, {'collapse': col, 'reset': ar})
        au = V42['aura']
        check('v42_chimney_translucent_aura_erupt',
              au['basin'] is True and au['total'] >= 2 and au['vis'] >= 1 and au['peakK'] >= 0.3 and au['activeFrames'] >= 5 and au['lastEruptK'] >= 0.2
              and au['shell'] == 'fresnel-additive' and V42['auraAfterReset']['visible'] == 0 and V42['auraAfterReset']['total'] == 0, {'aura': au, 'after': V42['auraAfterReset']})
        sh = V42['sheen']
        check('v42_warm_sheen_shader_compiled',
              sh['bossCompiled'] is True and sh['playerCompiled'] is True and sh['boss']['compiled'] is True and sh['player']['compiled'] is True
              and sh['boss']['shaderMats'] >= 1 and sh['player']['shaderMats'] >= 1
              and sh['bossUniformK'] is not None and sh['playerUniformK'] is not None
              and 0.08 <= sh['bossUniformK'] <= 0.42 and 0.08 <= sh['playerUniformK'] <= 0.42
              and 2.0 <= (sh['bossPowerU'] or 0) <= 3.5 and 2.0 <= (sh['playerPowerU'] or 0) <= 3.5
              and sh['bossLight'] is not None and all(abs(v) < 30 for v in sh['bossLight']), sh)
        check('v42_warm_sheen_rises_on_kneel_and_phase2',
              stg['sheenK'] >= 0.2 and stg['sheenK'] <= 0.42 and phs['sheenPeak'] >= 0.2 and phs['sheenPeak'] <= 0.42
              and stg['sheenK'] >= idle_['sheenBossK'] - 0.02, {'idle': idle_['sheenBossK'], 'stagger': stg['sheenK'], 'phase': phs['sheenPeak']})
        rl = V42['roll']
        check('v42_cape_colliders_roll_clamps_and_clean',
              rl['rollSeen'] == 'roll' and rl['totals']['floor'] >= 1 and rl['totals']['capsule'] >= 10 and rl['totals']['angle'] >= 1
              and rl['totals']['maxCapsulePenRaw'] >= 0.05 and rl['totals']['maxFloorPenRaw'] >= 0.005
              and rl['stats']['minCapsuleGap'] >= -0.01 and rl['stats']['minFloorGap'] >= 0.055 and rl['stats']['maxLocalZAfter'] <= -0.02
              and (rl['stats']['rearZMaxAfter'] >= 1 or rl['stats']['rearZMaxAfter'] <= -0.035), {'totals': rl['totals'], 'stats': rl['stats']})
        check('v42_player_roll_floor_clearance',
              rl['peakPenRaw'] >= 0.05 and rl['peakRaised'] >= 0.05 and 0.002 <= rl['fc']['playerMinY'] <= 0.03,
              {'peakPenRaw': rl['peakPenRaw'], 'peakRaised': rl['peakRaised'], 'fc': rl['fc']})
        bs = V42['basin']
        check('v42_cape_and_clamp_follow_basin_floor',
              bs['basin'] is True and bs['floorY'] <= -1.0 and bs['totals']['floor'] >= 1 and 0.055 <= bs['minGapOverRoll'] <= 0.10   # clamped at floorY + 0.06 (the pit floor), not at world 0.06
              and bs['stats']['minFloorGap'] >= 0.055 and bs['stats']['minCapsuleGap'] >= -0.01 and bs['stats']['maxLocalZAfter'] <= -0.02
              and bs['capeTip'][1] >= bs['floorY'] + 0.05 and bs['fc']['playerMinY'] >= bs['floorY'] - 0.01 and bs['fc']['playerMinY'] <= bs['floorY'] + 0.3,
              {'floorY': bs['floorY'], 'totals': bs['totals'], 'stats': bs['stats'], 'minGapOverRoll': bs['minGapOverRoll'], 'fc': bs['fc'], 'tip': bs['capeTip'], 'playerPos': bs['playerPos']})
        bi, bq, bper = V42['blurIdle'], V42['blurQuick'], V42['blurPerfect']
        check('v42_motion_blur_rest_off',
              bi['k'] <= 0.002 and bi['mb']['enabled'] is False and bi['mb']['strength'] == 0 and bi['mb']['hasPass'] is True
              and bi['post'].get('motionBlurPass') is True and bi['post'].get('motionBlurEnabled') is False, bi)
        check('v42_motion_blur_heavy_and_quickstep_on',
              hvy['blur']['k'] >= 0.35 and hvy['mb']['enabled'] is True and 0.005 < hvy['mb']['strength'] <= hvy['mb']['maxStrength'] and hvy['blur']['tag'] == 'heavy'
              and bq['peak'] >= 0.35 and bq['enabled'] is True and bq['tag'] == 'quickstep' and 0.008 < bq['strength'] <= hvy['mb']['maxStrength'],
              {'heavy': hvy['mb'], 'quick': bq})
        check('v42_motion_blur_perfect_dodge_full_hold_clamped',
              bper['pdRes'] == 'dodged' and bper['peak'] >= 0.8 and bper['peak'] <= 1.0 and bper['hold'] >= 0.05
              and 0.02 < bper['strength'] <= hvy['mb']['maxStrength'], bper)
        check('v42_motion_blur_decays_and_bypasses_at_rest',
              V42['heavyAfter']['blurK'] <= 0.02 and V42['heavyAfter']['mb']['enabled'] is False
              and V42['blurAfter']['k'] <= 0.02 and V42['blurAfter']['mb']['enabled'] is False and V42['blurAfter']['mb']['strength'] == 0
              and V42['blurEnd']['k'] <= 0.02 and V42['blurEnd']['mb']['enabled'] is False, {'heavyAfter': V42['heavyAfter']['mb'], 'quickAfter': V42['blurAfter']['mb'], 'end': V42['blurEnd']['mb']})
        an = V42['anchor']
        check('v42_sword_anchor_footy_fixed',
              an['player'] is not None and an['boss'] is not None
              and an['player']['worldErrM'] <= 0.005 and an['player']['holderLocalErrM'] <= 0.001 and 0.5 <= an['player']['anchorWorld'][1] <= 2.0
              and an['boss']['worldErrM'] <= 0.005 and an['boss']['holderLocalErrM'] <= 0.001 and an['boss']['anchorWorld'][1] >= 2.5,
              an)
        check('v42_webgl_error_zero', V42['glError'] == 0, V42['glError'])

        # ==================================================================== AUDIO — CHOIR OF ASH (offline renders incl. v4 sfx)
        # v4.2: the pre-audio sections now do more work (graphic/feel checks + a few renders) — move to a clean tab
        # before the OfflineAudioContext burst so the software-GL tab does not die from the accumulated state
        recycle_page()
        try:
            audio_ok = page.evaluate('window.__SOULS_DEBUG__.getState().audioReady')
        except Exception:
            recycle_page()
            audio_ok = page.evaluate('window.__SOULS_DEBUG__.getState().audioReady')
        check('v4_audio_ready', audio_ok is True, audio_ok)
        check('v4_audio_buses_built', page.evaluate("""() => { const a = window.__SOULS_DEBUG__.audio; const n = a.nodes; return !!(n.master && n.comp && n.shaper && n.amb && n.music && n.sfx && n.ui && n.convolver && n.musicLp && n.sfxIn); }"""))
        audio_plan = [
            ['title', 6, []], ['intro', 6, ['bell', 'drum']], ['p1', 8, []], ['p1', 8, ['armor', 'stone', 'parry']],
            ['p2', 8, []], ['p2', 8, ['armor', 'sunder', 'riposte']], ['last_stand', 6, ['roar']], ['low_hp', 6, ['hurt']],
            ['ending_a', 6, ['bell']], ['ending_b', 6, ['bell']], ['defeat', 6, ['hurt']],
            ['p1', 8, ['quickstep', 'quickstep']], ['p1', 8, ['perfectdodge']], ['p2', 8, ['perfectdodge', 'counterstep']],
            ['p2', 8, ['counterstep', 'armor']], ['p2', 8, ['slam']], ['p1', 8, ['wood', 'iron', 'parry']], ['p2', 8, ['parry', 'riposte']],
            ['p1', 8, ['drum', 'drum']], ['p2', 8, ['sunder', 'armor']],
        ]
        # batched (2 at a time) to keep the software-GL renderer's memory low while OfflineAudioContexts allocate
        audio_runs = []
        for b0 in range(0, len(audio_plan), 2):
            batch = audio_plan[b0:b0 + 2]
            try:
                runs = page.evaluate("""async (plan) => {
                    const d = window.__SOULS_DEBUG__; const out = [];
                    for (const [state, sec, sfx] of plan) out.push(await d.playAudioState(state, sec, sfx));
                    return out;
                }""", batch)
            except Exception as e:
                # v4.1: the SwiftShader tab can die mid-render under load — swap in a fresh page and retry this batch once
                print('  audio batch retry after page crash:', str(e)[:80])
                recycle_page()
                runs = page.evaluate("""async (plan) => {
                    const d = window.__SOULS_DEBUG__; const out = [];
                    for (const [state, sec, sfx] of plan) out.push(await d.playAudioState(state, sec, sfx));
                    return out;
                }""", batch)
            audio_runs.extend(runs)
            page.wait_for_timeout(160)
        report['audio']['renders'] = audio_runs
        clip_total = sum(r['clipped'] for r in audio_runs)
        worst_peak = max(r['peakDb'] for r in audio_runs)
        worst_rms = max(r['rmsDb'] for r in audio_runs)
        report['audio']['summary'] = {'renders': len(audio_runs), 'clipped_total': clip_total, 'worst_peak_dbfs': round(worst_peak, 2), 'loudest_rms_dbfs': round(worst_rms, 2)}
        check('v4_audio_offline_renders_ge_20', len(audio_runs) >= 20, len(audio_runs))
        check('v4_audio_offline_zero_clipping', clip_total == 0, clip_total)
        check('v4_audio_offline_peak_le_minus1dbfs', worst_peak <= -1.0, round(worst_peak, 2))
        check('v4_audio_offline_rms_sane', all(-40 < r['rmsDb'] < -1 for r in audio_runs), round(worst_rms, 2))
        mix_keys = page.evaluate("async () => await window.__SOULS_DEBUG__.playAudioConfig()")
        report['audio']['config'] = mix_keys
        check('v4_audio_mix_table_72_84', mix_keys['mix']['p1']['bpm'] == 72 and mix_keys['mix']['p2']['bpm'] == 84 and all(k in mix_keys['mix'] for k in ['title', 'intro', 'p1', 'p2', 'last_stand', 'low_hp', 'ending_a', 'ending_b', 'defeat']), sorted(mix_keys['mix'].keys()))
        (OUT / 'souls-arena-v42-audio.json').write_text(json.dumps({'summary': report['audio']['summary'], 'config': mix_keys, 'renders': audio_runs}, ensure_ascii=False, indent=1))

        # v4.1: the offline renders allocate many OfflineAudioContexts in the software-GL tab → recycle the page so the
        # capture pass runs on a clean renderer (prevents intermittent 'Page crashed' during the evidence shots)
        recycle_page()

        # ==================================================================== EVIDENCE SCREENSHOTS (1280x720, HIGH PBR)
        page.evaluate("() => { const d = window.__SOULS_DEBUG__; d.setQuality('high'); d.setPaused(false); d.reset(); d.pause(); d.hideBanner(); const g = d.game; g.bannerCd = 99; g.boss.cooldown = 999; }")
        page.wait_for_timeout(400)

        # 02 — faceoff (player + boss, true GLB silhouettes, bright PBR frame)
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; g.boss.state = 'idle'; g.boss.stateT = 0;
            g.player.pos.set(0.55, 0, 1.5); g.player.yaw = Math.PI; g.boss.pos.set(-0.35, 0, -3.2); g.boss.yaw = 0.06;
            g.lockOn = true; g.camPitch = 0.11; g.camYaw = 0.03; g.camDistOverride = 6.1; g._camInit = false;
            d.advanceN(70); d.hideBanner(); d.renderOnce(); }""")
        shot(page, 'souls-v40-02-faceoff.png', settle_ms=380)
        s_face = st(page)
        report['states']['faceoff'] = {k: s_face.get(k) for k in ['playerPos', 'bossPos', 'camPos', 'camFov', 'playerModelAttached', 'bossModelAttached', 'playerModelTri']}

        # 03 — combat: heavy blow landing on the Warden (side camera so the arc, sparks, flash and trail read)
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; g.boss.state = 'idle'; g.boss.hp = g.boss.maxHp; g.boss.posture = 0;
            g.player.pos.set(1.1, 0, 1.2); g.player.yaw = Math.atan2(-0.8, -3.9); g.boss.pos.set(-0.4, 0, -3.0);
            g.lockOn = false; g.camYaw = 0.92; g.camPitch = 0.13; g.camDistOverride = 6.3; g._camInit = false; g.player.stamina = 100;
            d.advanceN(50);
            d.attackHeavy();
            let guard = 0; while (g.counters.hitCount === 0 && guard++ < 50) g.step(1/60);
            let hg = 0; while (g.hitstop > 0 && hg++ < 20) g.step(1/60);     // let the freeze release so sparks + ribbon bloom
            g.step(1/60); g.step(1/60); g.step(1/60); d.renderOnce(); }""")
        shot(page, 'souls-v40-03-combat.png', settle_ms=300)
        s_combat = st(page)
        report['states']['combat'] = {k: s_combat.get(k) for k in ['playerState', 'comboLabel', 'hitstop', 'hitCount', 'bossFlashK', 'ribbonsActive', 'trailSamples', 'camPunch', 'camZoom', 'playerPos', 'bossHp']}

        # 04 — phase 2: EMBER UNBOUND (floor collapse + fire chimneys + red rim)
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999;
            d.triggerOathBroken(1); d.triggerOathBroken(4);
            g.player.pos.set(-0.6, 0, 3.6); g.player.yaw = Math.PI; g.boss.pos.set(0, 0, -3.6); g.lockOn = true; g.camPitch = 0.2; g.camYaw = -0.03; g.camDistOverride = 8.2; g._camInit = false;
            d.advanceN(30);
            d.triggerPhaseShift();
            g.step(1/60); g.step(1/60);
            for (let i = 0; i < 86; i++) g.step(1/60);       // ≈ 1.45 s → basin collapsed, chimneys erupting
            if (g.arena.forceChimneyErupt) { g.arena.forceChimneyErupt(0); g.arena.forceChimneyErupt(1); for (let i = 0; i < 12; i++) g.step(1/60); }
            d.hideBanner(); d.renderOnce(); }""")
        shot(page, 'souls-v40-04-phase2.png', settle_ms=380)
        s_p2 = st(page)
        report['states']['phase2_shot'] = {k: s_p2.get(k) for k in ['bossPhase', 'bossState', 'basinActive', 'chimneys', 'activeFires', 'bossHp', 'musicState']}

        # 05 — dodge: snap quickstep with amber afterimage ghosts + dust trail (perfect dodge flash on top)
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; g.boss.state = 'idle'; g.boss.hp = g.boss.maxHp;
            g.player.pos.set(1.3, 0, 1.4); g.player.yaw = Math.PI; g.boss.pos.set(-0.5, 0, -3.0); g.lockOn = true; g.camPitch = 0.12; g.camYaw = 0.04; g.camDistOverride = 6.4; g._camInit = false;
            g.player.stamina = 100;
            d.advanceN(50);
            d.quickstep(-1, 0.16);           // sideways-left slide across the frame
            for (let i = 0; i < 11; i++) g.step(1/60);   // 0.18 s → 3 amber echoes alive
            d.renderOnce(); }""")
        shot(page, 'souls-v40-05-dodge.png', settle_ms=300)
        s_dodge = st(page)
        report['states']['dodge_shot'] = {k: s_dodge.get(k) for k in ['playerState', 'dodgeKind', 'quickstepCount', 'afterimagesActive', 'afterimagesSpawned', 'dodgeFovKick', 'camFov', 'playerInvuln', 'playerPos']}

        # 06 — parry: blade clash — crisp cross star + gold shock ring + tight sparks, silhouette reads (v4.1 glare calm)
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; g.boss.state = 'idle'; g.boss.hp = g.boss.maxHp; g.boss.posture = 40;
            g.player.pos.set(1.2, 0, 0.6); g.boss.pos.set(-0.3, 0, -2.2);
            g.player.yaw = Math.atan2(g.boss.pos.x - g.player.pos.x, g.boss.pos.z - g.player.pos.z);
            g.lockOn = false; g.camYaw = 1.05; g.camPitch = 0.12; g.camDistOverride = 6.0; g._camInit = false;
            g.player.stamina = 100;
            d.advanceN(50);
            d.pressParry(); g.step(1/60); g.step(1/60);
            g.bossAttackPlayer(22, { x: g.boss.pos.x - g.player.pos.x, z: g.boss.pos.z - g.player.pos.z }, 0.3, { parryable: true, source: 'sweep' });
            let pg = 0; while (g.hitstop > 0 && pg++ < 20) g.step(1/60);
            g.step(1/60); g.step(1/60); d.hideBanner(); d.renderOnce(); }""")
        shot(page, 'souls-v40-06-parry.png', settle_ms=300)
        s_parry = st(page)
        report['states']['parry_shot'] = {k: s_parry.get(k) for k in ['playerState', 'parryCount', 'hitstop', 'slowmo', 'bossPosture', 'camPunch']}
        glare = page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game, e = g.effects;
            const glows = e.glowPool.filter(q => q.active && Math.hypot(q.sprite.position.x - g.player.pos.x, q.sprite.position.z - g.player.pos.z) < 1.6)
                               .map(q => ({ op: +q.sprite.material.opacity.toFixed(3), sc: +q.sprite.scale.x.toFixed(2) }));
            return { flashK: +g.playerRig.flashK.toFixed(3), glows: glows, glints: e.glintActiveCount(), perfectFlashT: +g.player.perfectFlashT.toFixed(2) }; }""")
        report['affordance']['parry_glare'] = glare
        check('v41_parry_glare_calmed', glare['flashK'] <= 0.32 and all(q['op'] <= 0.16 for q in glare['glows']) and glare['glints'] >= 1, glare)

        # v4.1 EVIDENCE ① — oath pillar affordance (gold seams + base rune ring, cracked hot, dust falling) & highlighted brazier
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game, a = g.arena;
            d.setQuality('high'); d.setPaused(false); d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999;
            g.boss.pos.set(-7.5, 0, -7.5); g.boss.state = 'recover'; g.boss.stateDur = 99; g.boss.stateT = 0;   // parked far clear of the camera
            a.damagePillar(a.pillars[0], 1, { x: -0.5, z: -0.86 });          // HOLD pillar cracks: seams flare, ring brightens, grit falls
            g.player.pos.set(3.55, 0, 5.35); g.player.yaw = Math.atan2(4.5 - 3.55, 7.79 - 5.35);
            g.lockOn = false; g.camYaw = Math.atan2(-0.72, -0.62); g.camPitch = 0.10; g.camDistOverride = 5.4; g._camInit = false;
            g.player.stamina = 100; g.player.hp = g.player.maxHp;
            d.advanceN(72);
            const pr = document.getElementById('prompt'); if (pr) pr.hidden = true;
            d.hideBanner(); d.renderOnce(); }""")
        shot(page, 'souls-v41-01-pillar-affordance.png', settle_ms=360)
        pa_st = st(page)
        pa_aff = page.evaluate('window.__SOULS_DEBUG__.affordance()')
        report['states']['v41_pillar_shot'] = {
            'pillar0': pa_aff['pillars'][0], 'brazier0': pa_aff['braziers'][0], 'brazierHighlights': [q['hl'] for q in pa_aff['braziers']],
            'camPos': pa_st.get('camPos'), 'playerPos': pa_st.get('playerPos'),
        }
        check('v41_pillar_shot_state', pa_aff['pillars'][0]['hp'] == 1 and pa_aff['pillars'][0]['seamOpacity'] > 0.3
              and pa_aff['pillars'][0]['ringOpacity'] > 0.3 and pa_aff['braziers'][0]['hl'] >= 0.4, report['states']['v41_pillar_shot'])

        # v4.1 EVIDENCE ② — parry-window cross glint on the Warden's greatsword + chest rune (clean silhouette, no blow-out)
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; g.boss.state = 'idle'; g.boss.hp = g.boss.maxHp; g.boss.posture = 40;
            g.player.pos.set(0.9, 0, -0.6); g.player.yaw = Math.PI; g.boss.pos.set(-0.25, 0, -2.9); g.boss.yaw = 0;
            g.lockOn = false; g.camYaw = 0.6; g.camPitch = 0.10; g.camDistOverride = 6.3; g._camInit = false;
            g.player.stamina = 100; g.input.x = 0; g.input.y = 0;
            d.advanceN(45);
            g.setBossState('sweep_tele', 0.72);
            let guard = 0; while (!g.parryGlint.active && guard++ < 80) g.step(1/60);
            g.step(1/60);                    // one frame into the glint — cross at full flare
            d.hideBanner(); d.renderOnce(); }""")
        shot(page, 'souls-v41-02-parry-glint.png', settle_ms=300)
        s_glint = st(page)
        gl_aff = page.evaluate('window.__SOULS_DEBUG__.affordance().glint')
        report['states']['v41_glint_shot'] = {**{k: s_glint.get(k) for k in ['bossState', 'parryGlintActive', 'parryGlintT', 'parryGlintLead', 'parryGlintCount', 'glintsActive', 'parryGlintPos']}, 'aff': gl_aff}
        check('v41_glint_shot_state', s_glint.get('parryGlintActive') is True and s_glint.get('glintsActive', 0) >= 3
              and s_glint.get('bossState') == 'sweep_tele' and gl_aff['kind'] == 'sweep_tele', report['states']['v41_glint_shot'])

        # ==================================================================== v4.2 EVIDENCE SHOTS (1280x720, HIGH)
        # ① planar reflection + warm sheen — faceoff framing, camera lowered so the polished slab / puddles mirror the hall
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            d.setQuality('high'); d.setPaused(false); d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; g.boss.state = 'idle'; g.boss.stateT = 0;
            g.player.pos.set(0.55, 0, 1.5); g.player.yaw = Math.PI; g.boss.pos.set(-0.35, 0, -3.0); g.boss.yaw = 0.06;
            g.lockOn = true; g.camPitch = 0.085; g.camYaw = 0.03; g.camDistOverride = 6.0; g._camInit = false;
            g.player.stamina = 100; d.advanceN(70); d.hideBanner(); }""")
        shot(page, 'souls-v42-01-reflection-glow.png', settle_ms=380)
        rc0 = page.evaluate('window.__SOULS_DEBUG__.reflection().renderCount')
        page.evaluate('() => window.__SOULS_DEBUG__.renderOnce()')
        rc1 = page.evaluate('window.__SOULS_DEBUG__.reflection().renderCount')
        check('v42_reflection_render_count_advances', rc1 > rc0, {'before': rc0, 'after': rc1})
        shot(page, '_v42-refl-on.png', settle_ms=240)
        page.evaluate('() => window.__SOULS_DEBUG__.reflectionSetEnabled(false)')
        page.evaluate('() => window.__SOULS_DEBUG__.renderOnce()')
        shot(page, '_v42-refl-off.png', settle_ms=240)
        page.evaluate('() => window.__SOULS_DEBUG__.reflectionSetEnabled(true)')
        page.evaluate('() => window.__SOULS_DEBUG__.renderOnce()')
        page.wait_for_timeout(150)
        try:
            from PIL import Image, ImageChops
            ia = Image.open(OUT / '_v42-refl-on.png').convert('RGB').crop((160, 470, 1120, 700))
            ib = Image.open(OUT / '_v42-refl-off.png').convert('RGB').crop((160, 470, 1120, 700))
            diff = ImageChops.difference(ia, ib)
            px = list(diff.getdata())
            n = len(px)
            mean_diff = sum(sum(p) for p in px) / (3.0 * n)
            frac = sum(1 for p in px if max(p) > 6) / float(n)
            refl_vis = {'meanDiff': round(mean_diff, 2), 'fracPxOver6': round(frac, 3), 'rc0': rc0, 'rc1': rc1}
        except Exception as e:
            refl_vis = {'error': str(e)[:140]}
        report['v42']['reflectionVisDiff'] = refl_vis
        check('v42_reflection_draws_pixels_on_floor', refl_vis.get('meanDiff', 0) >= 0.4 and refl_vis.get('fracPxOver6', 0) >= 0.02, refl_vis)
        for fn in ('_v42-refl-on.png', '_v42-refl-off.png'):
            try: (OUT / fn).unlink()
            except Exception: pass

        # ② squash & stretch + recoil — heavy blow landing on the Warden (side camera)
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; g.boss.state = 'idle'; g.boss.hp = g.boss.maxHp; g.boss.posture = 0;
            g.player.pos.set(1.1, 0, 1.2); g.player.yaw = Math.atan2(-0.8, -3.9); g.boss.pos.set(-0.4, 0, -3.0);
            g.lockOn = false; g.camYaw = 0.92; g.camPitch = 0.13; g.camDistOverride = 6.3; g._camInit = false; g.player.stamina = 100;
            d.advanceN(50);
            d.attackHeavy();
            let guard = 0; while (g.counters.hitCount === 0 && guard++ < 50) g.step(1/60);
            const pr = document.getElementById('prompt'); if (pr) pr.hidden = true;
            d.hideBanner(); d.renderOnce(); }""")
        shot(page, 'souls-v42-02-squash-reaction.png', settle_ms=300)
        s_sq = v42(page)
        report['states']['v42_squash_shot'] = {'squashBoss': s_sq['squash']['boss'], 'squashPlayer': s_sq['squash']['player'], 'reaction': s_sq['reaction'], 'blur': s_sq['blur']}
        check('v42_squash_shot_state',
              s_sq['squash']['boss']['y'] >= 1.04 and s_sq['squash']['boss']['xz'] <= 0.99 and s_sq['reaction']['reelShape'] >= 0.5
              and s_sq['reaction']['bodyX'] <= 0.0 and s_sq['reaction']['modelPivotX'] <= -0.03, report['states']['v42_squash_shot'])

        # ②b Warden knee-drop (stagger): compressed silhouette, bowed, tilted, hem planted on the flagstones
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; g.boss.state = 'idle'; g.boss.hp = g.boss.maxHp; g.boss.posture = 0;
            g.player.pos.set(0.55, 0, 1.5); g.player.yaw = Math.PI; g.boss.pos.set(-0.2, 0, -2.8); g.boss.yaw = 0.03;
            g.lockOn = true; g.camPitch = 0.11; g.camYaw = 0.03; g.camDistOverride = 6.1; g._camInit = false; g.player.stamina = 100;
            d.advanceN(50);
            g.boss.posture = 90; g.addBossPosture(20);
            for (let i = 0; i < 55; i++) g.step(1/60);
            const pr = document.getElementById('prompt'); if (pr) pr.hidden = true; d.hideBanner(); d.renderOnce(); }""")
        shot(page, 'souls-v42-02b-kneel-stagger.png', settle_ms=320)
        s_kn = v42(page)
        report['states']['v42_kneel_shot'] = {'reaction': s_kn['reaction'], 'squashBoss': s_kn['squash']['boss'], 'cloth': s_kn['cloth']['floorClamp']}
        check('v42_kneel_shot_state',
              s_kn['reaction']['state'] == 'stagger' and s_kn['reaction']['kneelK'] >= 0.95 and s_kn['squash']['boss']['kneelComp'] >= 0.18
              and s_kn['squash']['boss']['totalY'] <= 0.82 and abs(s_kn['reaction']['bodyZ']) >= 0.025 and 0.002 <= s_kn['cloth']['floorClamp']['bossMinY'] <= 0.03,
              report['states']['v42_kneel_shot'])

        # ③ motion blur — perfect dodge burst (frame captured mid blur, then the same frame with the pass bypassed for a pixel diff)
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; g.boss.state = 'idle'; g.boss.hp = g.boss.maxHp;
            g.player.pos.set(0.9, 0, 1.6); g.player.yaw = Math.PI; g.boss.pos.set(-0.4, 0, -2.8); g.lockOn = true; g.camPitch = 0.12; g.camYaw = 0.04; g.camDistOverride = 6.2; g._camInit = false;
            g.player.stamina = 100; d.advanceN(50);
            d.quickstep(1, 0.0); g.step(1/60); g.step(1/60);
            g.bossAttackPlayer(24, { x: -1, z: 0 }, 0.3, { parryable: true, source: 'sweep' });
            for (let i = 0; i < 6; i++) g.step(1/60);
            const pr = document.getElementById('prompt'); if (pr) pr.hidden = true; d.hideBanner(); d.renderOnce(); }""")
        shot(page, 'souls-v42-03-motion-blur.png', settle_ms=300)
        s_bl = v42(page); mb_sh = mb(page)
        report['states']['v42_blur_shot'] = {'blur': s_bl['blur'], 'mb': mb_sh}
        check('v42_blur_shot_state', s_bl['blur']['k'] >= 0.45 and mb_sh['passEnabled'] is True and 0.01 < mb_sh['appliedStrength'] <= mb_sh['maxStrength'] and mb_sh['enabled'] is True, report['states']['v42_blur_shot'])
        shot(page, '_v42-blur-on.png', settle_ms=200)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.motionBlur.k = 0; g.motionBlur.target = 0; g.motionBlur.hold = 0; window.__SOULS_DEBUG__.renderOnce(); }")
        shot(page, '_v42-blur-off.png', settle_ms=200)
        try:
            from PIL import Image, ImageChops
            ia = Image.open(OUT / '_v42-blur-on.png').convert('RGB')
            ib = Image.open(OUT / '_v42-blur-off.png').convert('RGB')
            diff = ImageChops.difference(ia, ib)
            px = list(diff.getdata())
            n = len(px)
            mean_diff = sum(sum(p) for p in px) / (3.0 * n)
            frac = sum(1 for p in px if max(p) > 6) / float(n)
            blur_vis = {'meanDiff': round(mean_diff, 2), 'fracPxOver6': round(frac, 3), 'strength': mb_sh['strength']}
        except Exception as e:
            blur_vis = {'error': str(e)[:140]}
        report['v42']['blurVisDiff'] = blur_vis
        check('v42_motion_blur_alters_pixels_only_when_active', blur_vis.get('meanDiff', 0) >= 0.15 and blur_vis.get('fracPxOver6', 0) >= 0.01, blur_vis)
        for fn in ('_v42-blur-on.png', '_v42-blur-off.png'):
            try: (OUT / fn).unlink()
            except Exception: pass

        # ④ cloth / floor clipping — mid-roll tumble: the knight clears the flagstones, cape nodes clamped
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999; g.boss.pos.set(0, 0, -6.5); g.boss.state = 'idle';
            g.player.pos.set(1.2, 0, 2.2); g.player.yaw = Math.PI; g.lockOn = false; g.camYaw = 1.0; g.camPitch = 0.1; g.camDistOverride = 5.2; g._camInit = false; g.player.stamina = 100;
            g.input.x = 1; g.input.y = 0; d.dodge();
            for (let i = 0; i < 13; i++) g.step(1/60);
            g.input.x = 0; g.input.y = 0;
            const pr = document.getElementById('prompt'); if (pr) pr.hidden = true; d.hideBanner(); d.renderOnce(); }""")
        shot(page, 'souls-v42-04-cloth-clipping.png', settle_ms=300)
        s_cl = v42(page)
        report['states']['v42_cloth_shot'] = {'playerState': st(page).get('playerState'), 'fc': s_cl['cloth']['floorClamp'], 'cape': s_cl['cloth']['cape']['stats'], 'totals': s_cl['cloth']['cape']['totals']}
        check('v42_cloth_shot_state',
              s_cl['cloth']['floorClamp']['playerRaised'] >= 0.08 and 0.002 <= s_cl['cloth']['floorClamp']['playerMinY'] <= 0.03
              and s_cl['cloth']['cape']['stats']['minCapsuleGap'] >= -0.01 and s_cl['cloth']['cape']['totals']['capsule'] >= 10,
              report['states']['v42_cloth_shot'])

        # ⑤ warm translucent sheen — phase-2 fire chimney eruption (fresnel heat shell) + puddle reflection with centre closed
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game, a = g.arena;
            g.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 999;
            d.triggerOathBroken(1); d.triggerOathBroken(4);
            d.triggerPhaseShift(); g.step(1/60);
            for (let i = 0; i < 150; i++) g.step(1/60);
            g.boss.pos.set(-7.5, 0, -6.0); g.boss.yaw = 0.4; g.boss.state = 'idle'; g.boss.cooldown = 999;
            g.player.pos.set(5.2, 0, 1.8); g.player.yaw = Math.atan2(9 - 5.2, 0 - 1.8); g.lockOn = false; g.camYaw = Math.atan2(-3.8, 1.8); g.camPitch = 0.14; g.camDistOverride = 5.6; g._camInit = false;
            g.player.stamina = 100; g.player.hp = g.player.maxHp;
            for (let i = 0; i < 20; i++) g.step(1/60);
            a.forceChimneyErupt(0);
            for (let i = 0; i < 100; i++) { g.step(1/60); const info = a.chimneyAuraInfo(); if (info.maxK > 0.6) break; }
            const pr = document.getElementById('prompt'); if (pr) pr.hidden = true; d.hideBanner(); d.renderOnce(); }""")
        page.wait_for_timeout(450)
        page.evaluate('() => window.__SOULS_DEBUG__.renderOnce()')
        shot(page, 'souls-v42-05-chimney-sheen.png', settle_ms=320)
        s_ch = v42(page)
        report['states']['v42_chimney_shot'] = {'aura': s_ch['chimneyAura'], 'reflection': s_ch['reflection'], 'sheen': s_ch['sheen']}
        check('v42_chimney_shot_state',
              s_ch['chimneyAura']['visible'] >= 1 and s_ch['chimneyAura']['maxK'] >= 0.3 and s_ch['reflection']['centerK'] <= 0.05 and s_ch['reflection']['meshVisible'] is True,
              report['states']['v42_chimney_shot'])

        # in-game console / requests audit
        report['console'] = {k: v[:6] for k, v in logs.items() if k != 'requests'}
        check('v4_no_console_errors', len(logs['console_error']) == 0, logs['console_error'][:4])
        check('v4_no_page_errors', len(logs['pageerror']) == 0, logs['pageerror'][:4])
        check('v4_no_failed_requests', len(logs['failed_requests']) == 0, logs['failed_requests'][:4])

        # evidence screenshots exist & are 1280x720 PNG
        try:
            from PIL import Image
            for cname, fn in [('v4_evidence_01-start', 'souls-v40-01-start.png'), ('v4_evidence_02-faceoff', 'souls-v40-02-faceoff.png'),
                              ('v4_evidence_03-combat', 'souls-v40-03-combat.png'), ('v4_evidence_04-phase2', 'souls-v40-04-phase2.png'),
                              ('v4_evidence_05-dodge', 'souls-v40-05-dodge.png'), ('v4_evidence_06-parry', 'souls-v40-06-parry.png'),
                              ('v41_evidence_01-pillar-affordance', 'souls-v41-01-pillar-affordance.png'),
                              ('v41_evidence_02-parry-glint', 'souls-v41-02-parry-glint.png'),
                              ('v42_evidence_01-reflection-glow', 'souls-v42-01-reflection-glow.png'),
                              ('v42_evidence_02-squash-reaction', 'souls-v42-02-squash-reaction.png'),
                              ('v42_evidence_02b-kneel-stagger', 'souls-v42-02b-kneel-stagger.png'),
                              ('v42_evidence_03-motion-blur', 'souls-v42-03-motion-blur.png'),
                              ('v42_evidence_04-cloth-clipping', 'souls-v42-04-cloth-clipping.png'),
                              ('v42_evidence_05-chimney-sheen', 'souls-v42-05-chimney-sheen.png')]:
                fp = OUT / fn
                ok = fp.exists() and fp.stat().st_size > 60000
                size = None
                if ok:
                    with Image.open(fp) as im: size = im.size
                check(cname, ok and size == (1280, 720), {'bytes': fp.stat().st_size if fp.exists() else 0, 'size': size})
        except Exception as e:
            check('v4_evidence_shot_files', False, str(e)[:120])

        ctx.close()
        browser.close()

    if srv is not None:
        srv.shutdown()

    total = len(report['checks'])
    passed = sum(1 for c in report['checks'].values() if c['ok'])
    report['summary'] = {'total': total, 'passed': passed, 'failed': total - passed}
    out_json = OUT / f'souls-arena-v42-verify-{MODE}.json'
    out_json.write_text(json.dumps(report, ensure_ascii=False, indent=1))
    print(f'\nSUMMARY [{MODE}] {passed}/{total} passed, {total - passed} failed -> {out_json}')
    print('FEEL', json.dumps({k: (v.get('hitstop') if isinstance(v, dict) else v) for k, v in report.get('feel', {}).items()}))
    if report['failures']:
        print('FAILURES:')
        for f in report['failures']:
            print('  -', f)
        sys.exit(1)


if __name__ == '__main__':
    main()
