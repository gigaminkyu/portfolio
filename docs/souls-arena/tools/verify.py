#!/usr/bin/env python3
"""The Pillar Warden v4.1 — Playwright verification + evidence capture (PC-only, CC0 GLB remake + affordance pass).

  python3 tools/verify.py           # local static server on /workspace/work/souls-arena
  python3 tools/verify.py --docs    # local static server on .work/portfolio/docs (pre-push check)
  python3 tools/verify.py --live    # https://gigaminkyu.github.io/portfolio/souls-arena/

v4.1 changes vs v4.0 (77 checks kept, +16 affordance checks):
  * OATH PILLARS: a thin gold seam shell (kintsugi seams + rune joints) and a thin oath rune ring around the plinth
    stay on every intact column (restrained amber); the seam flares hot, the ring brightens and falling dust picks up
    once the stone cracks (hp 1); the ring goes dark when the pillar shatters.
  * BRAZIERS: an amber bowl/ground highlight + faint teeter sway when the player (≤4.2 m) or the Warden (≤5.0 m)
    closes in; toppling pours embers along the fall vector toward the Warden.
  * PARRY GLINT: a sharp cross glint + cold/gold sparks on the Warden's blade and chest rune, PARRY_GLINT_LEAD (0.16 s)
    before a *parryable* strike lands only (never on charge/whirl); pressing on the glint parries the blow.
  * PARry overexposure calmed: the wide soft clash halo is replaced by a crisp cross star + tighter sparks, and the
    body flash is toned down so the knight's silhouette stays sharp in the parry frame.

Screenshots -> /workspace/reports/evidence-2026-12-28/souls-v40-0{1..6}-*.png + souls-v41-0{1..2}-*.png   (1280x720)
Report      -> /workspace/reports/evidence-2026-12-28/souls-arena-v41-verify-{kind}.json
Audio       -> /workspace/reports/evidence-2026-12-28/souls-arena-v41-audio.json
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
        'mode': MODE, 'url': URL, 'version': 'v4.1', 'started_at': time.strftime('%Y-%m-%d %H:%M:%S KST'),
        'screenshots': {}, 'checks': {}, 'failures': [], 'states': {}, 'http': None, 'hangul': {}, 'copy': {}, 'audio': {},
        'models': {}, 'feel': {}, 'affordance': {},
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
        page.wait_for_timeout(settle_ms)
        path = OUT / fname
        for attempt in range(4):
            try:
                page.screenshot(path=str(path))
            except Exception:
                ensure_ctx(page, fname)
                page.wait_for_timeout(400)
                continue
            if not path.exists() or path.stat().st_size > 40000:
                break
            page.evaluate("() => window.__SOULS_DEBUG__.renderOnce()")
            page.wait_for_timeout(max(settle_ms, 300))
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

        # ==================================================================== AUDIO — CHOIR OF ASH (offline renders incl. v4 sfx)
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
        (OUT / 'souls-arena-v41-audio.json').write_text(json.dumps({'summary': report['audio']['summary'], 'config': mix_keys, 'renders': audio_runs}, ensure_ascii=False, indent=1))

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
                              ('v41_evidence_02-parry-glint', 'souls-v41-02-parry-glint.png')]:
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
    out_json = OUT / f'souls-arena-v41-verify-{MODE}.json'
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
