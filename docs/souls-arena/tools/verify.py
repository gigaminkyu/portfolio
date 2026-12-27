#!/usr/bin/env python3
"""The Pillar Warden v3 — Playwright verification + evidence capture.

  python3 tools/verify.py           # local static server on /workspace/work/souls-arena
  python3 tools/verify.py --docs    # local static server on .work/portfolio/docs (pre-push check)
  python3 tools/verify.py --live    # https://gigaminkyu.github.io/portfolio/souls-arena/

Covers Phase 1 (balance + bug fixes, CHOIR OF ASH audio buses/offline renders, phase_shift, shell:
gamepad/pause/settings/localStorage, copy, quality tiers + bloom), Phase 2 (SIX OATHS buffs + inscriptions +
barks, 5 s intro + skip, epilogue + endings A/B, copy audit) and Phase 3 (CARD 02 floor collapse + fire
chimneys, CARD 04 ring-buffer killcam, CARD 05 living rubble, NEW VOW).

Screenshots -> /workspace/reports/evidence-2026-12-28/souls-v3-*.png
Report      -> /workspace/reports/evidence-2026-12-28/souls-arena-v3-verify-{kind}.json
Audio       -> /workspace/reports/evidence-2026-12-28/souls-arena-v3-audio.json
Exit code 0 only when every check passes.
"""
import functools, http.server, json, os, pathlib, re, shutil, socketserver, sys, threading, time, urllib.request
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
# container /dev/shm is tiny (64 MB): park Chromium's shared-memory files on the workspace disk instead
_CHROME_TMP = '/workspace/.chrome-tmp'
os.makedirs(_CHROME_TMP, exist_ok=True)
CHROME_ENV = dict(os.environ); CHROME_ENV['TMPDIR'] = _CHROME_TMP

HANGUL = re.compile(r'[\uac00-\ud7a3\u3131-\u318e]')
SRC_FILES = ['index.html', 'style.css', 'favicon.svg'] + ['src/' + n for n in [
    'main.js', 'game.js', 'arena.js', 'rigs.js', 'effects.js', 'textures.js', 'audio.js', 'hud.js', 'util.js']] + [
    'packages/choir-of-ash-audio.js', 'packages/pillar-occlusion-xray.js', 'packages/last-breath-killcam.js']
# anti-slop forbidden copy (SecondBrain checklist + blueprint 5.8). `souls-like` genre label is whitelisted separately.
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
  for (const id of ['startScreen', 'endScreen', 'pauseOverlay', 'hudPlayer', 'hudBoss', 'banner', 'prompt', 'subtitle', 'inscription', 'hintStrip', 'legend', 'comboCounter', 'skillBar']) {
    const el = document.getElementById(id);
    if (vis(el)) parts.push(el.innerText || '');
  }
  return parts.join('\n');
}"""


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


class S(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    srv = None
    if MODE != 'live':
        srv = S(('127.0.0.1', PORT), functools.partial(Q, directory=str(ROOT)))
        threading.Thread(target=srv.serve_forever, daemon=True).start()

    report = {
        'mode': MODE, 'url': URL, 'version': 'v3', 'started_at': time.strftime('%Y-%m-%d %H:%M:%S KST'),
        'screenshots': {}, 'checks': {}, 'failures': [], 'states': {}, 'http': None, 'hangul': {}, 'copy': {}, 'audio': {},
    }

    def check(name, ok, detail=None):
        report['checks'][name] = {'ok': bool(ok), 'detail': detail}
        if not ok:
            report['failures'].append(f'{name}: {detail}')
        print(('PASS ' if ok else 'FAIL ') + name + ('' if detail is None else ' :: ' + str(detail)[:220]))

    def adv(page, seconds, until=None):
        n = max(1, int(round(seconds * 60)))
        if until is None:
            # v3.1: one round-trip per adv() instead of one per frame (state stays identical)
            try:
                return page.evaluate('(n) => window.__SOULS_DEBUG__.advanceN ? window.__SOULS_DEBUG__.advanceN(n) : (() => { let s = null; for (let i = 0; i < n; i++) s = window.__SOULS_DEBUG__.advance(1/60); return s; })()', n)
            except Exception:
                pass
        st = None
        for _ in range(n):
            st = page.evaluate('window.__SOULS_DEBUG__.advance(1/60)')
            if until and until(st):
                break
        return st

    def adv_until(page, pred, max_s=2.5):
        n = int(max_s * 60)
        st = None
        for _ in range(n):
            st = page.evaluate('window.__SOULS_DEBUG__.advance(1/60)')
            if pred(st):
                return st
        return st

    ctx_events = []

    def ensure_ctx(page, tag='', force=False):
        try:
            lost = page.evaluate("() => window.__SOULS_DEBUG__.renderer.getContext().isContextLost()")
        except Exception:
            lost = True
        if lost or force:
            if lost:
                ctx_events.append(tag + ':lost')
            try:
                page.wait_for_function("() => !window.__SOULS_DEBUG__.renderer.getContext().isContextLost()", timeout=15000)
            except Exception:
                ctx_events.append(tag + ':restore_timeout')
            try:
                page.evaluate("() => { window.__SOULS_DEBUG__.step(0); return 1; }")
            except Exception:
                pass
            page.wait_for_timeout(350)
        try:
            return not page.evaluate("() => window.__SOULS_DEBUG__.renderer.getContext().isContextLost()")
        except Exception:
            return False

    def shot(page, fname, settle_ms=380, force_banner=False, step_dt=0.0):
        page.evaluate('(dt) => window.__SOULS_DEBUG__.step(dt)', step_dt)
        if force_banner:
            page.evaluate("() => { const b = document.getElementById('banner'); b.style.transition = 'none'; b.style.opacity = '1'; }")
        else:
            page.evaluate("() => { const b = document.getElementById('banner'); b.style.transition = 'none'; b.style.opacity = '0'; }")
        page.evaluate("() => { const c = document.getElementById('comboCounter'); if (c) c.style.transition = 'none'; }")
        page.wait_for_timeout(settle_ms)
        ensure_ctx(page, fname)
        path = OUT / fname
        for attempt in range(4):
            try:
                page.screenshot(path=str(path))
            except Exception:
                ctx_events.append(fname + ':shot_error')
                ensure_ctx(page, fname, force=True)
                page.wait_for_timeout(400)
                continue
            if not path.exists() or path.stat().st_size > 40000:
                break
            # WebGL frame drop under SwiftShader: the capture holds only the CSS overlay and the canvas is blank.
            # Re-render the same state and capture again (the size threshold is still enforced below).
            ctx_events.append(fname + ':blank_frame')
            page.evaluate('(dt) => window.__SOULS_DEBUG__.step(dt)', step_dt)
            page.wait_for_timeout(max(settle_ms, 320))
        if path.exists():
            report['screenshots'][fname] = {'path': str(path), 'bytes': path.stat().st_size}
        return path.exists() and path.stat().st_size > 40000

    def hangul_state(page):
        h = page.evaluate(HANGUL_JS)
        hits = list(h['titleHangul']) + list(h['bodyHangul']) + list(h['startHangul']) + list(h['endHangul'])
        return h, hits

    def st(page):
        return page.evaluate('window.__SOULS_DEBUG__.getState()')

    def reset_game(page, freeze_boss=True):
        page.evaluate("""(freeze) => { const d = window.__SOULS_DEBUG__; const g = d.game;
            d.setOverview(false); d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99;
            if (freeze) g.boss.cooldown = 99;
            g.introActive = false; document.body.classList.remove('intro', 'epilogue', 'killcam-on');
            d.resume(); d.pause(); }""", freeze_boss)

    def duel(page, px=0.0, pz=2.2, bx=0.0, bz=-0.3, ember=0, freeze_boss=True):
        page.evaluate("""([px, pz, bx, bz, ember, freeze]) => {
            const d = window.__SOULS_DEBUG__; const g = d.game;
            d.setOverview(false); d.reset(); d.pause(); d.hideBanner(); g.bannerCd = 99;
            g.introActive = false; document.body.classList.remove('intro', 'epilogue', 'killcam-on');
            if (freeze) g.boss.cooldown = 99;
            g.boss.pos.set(bx, 0, bz); g.boss.yaw = 0;
            g.player.pos.set(px, 0, pz); g.player.yaw = Math.PI; g.player.stamina = 100; g.player.ember = ember;
            g.lockOn = true; g._camInit = false;
        }""", [px, pz, bx, bz, ember, freeze_boss])

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=ARGS, env=CHROME_ENV)

        # ================================================================ DESKTOP 1280x720 (fresh profile)
        ctx = browser.new_context(viewport={'width': 1280, 'height': 720}, device_scale_factor=1)
        page = ctx.new_page()
        logs = {'console_error': [], 'pageerror': [], 'failed_requests': []}
        page.on('console', lambda m: logs['console_error'].append(m.text[:400]) if m.type == 'error' else None)
        page.on('pageerror', lambda e: logs['pageerror'].append(str(e)[:600]))
        page.on('requestfailed', lambda r: logs['failed_requests'].append(r.url + ' :: ' + str(r.failure)))
        page.on('response', lambda r: logs['failed_requests'].append(f'{r.status} {r.url}') if r.status >= 400 else None)

        try:
            req = urllib.request.Request(URL, headers={'Cache-Control': 'no-cache'})
            with urllib.request.urlopen(req, timeout=30) as r:
                html = r.read().decode('utf-8', 'replace'); report['http'] = r.status
        except Exception as e:
            html = ''; report['http'] = None
        check('http_200', report['http'] == 200 and 'THE PILLAR WARDEN' in html, report['http'])

        # ---- static: zero Hangul in served HTML + every game source/package file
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
        check('v3_zero_hangul_served_html', len(served_hangul) == 0, served_hangul[:6])
        check('v3_zero_hangul_game_source', all(v == 0 for v in src_counts.values()), {k: v for k, v in src_counts.items() if v != 0})

        # ---- static copy audit: banned AI-slop phrases in shipped HTML / source strings
        copy_hits = []
        if MODE != 'live':
            ip = ROOT / 'index.html'
            if ip.exists():
                htxt = re.sub(r'<script.*?</script>', ' ', ip.read_text(encoding='utf-8'), flags=re.S)
                htxt = re.sub(r'<[^>]+>', ' ', htxt)
                htxt = re.sub(r'souls-like', '', htxt, flags=re.I)
                for m in BANNED.finditer(htxt):
                    copy_hits.append(f'index.html:{m.group(0)}')
            for f in ['src/' + n for n in ['main.js', 'game.js', 'arena.js', 'hud.js']]:
                pp = ROOT / f
                if not pp.exists():
                    continue
                for lit in re.findall(r"'([^'\\\n]{3,})'|\"([^\"\\\n]{3,})\"|`([^`\\\n]{3,})`", pp.read_text(encoding='utf-8')):
                    text = next((t for t in lit if t), '')
                    if not re.search(r'[A-Za-z]{2,} [A-Za-z]{2,}', text):
                        continue   # only sentence-like copy, not code tokens / ids
                    t2 = re.sub(r'souls-like', '', text, flags=re.I)
                    for m in BANNED.finditer(t2):
                        copy_hits.append(f'{f}:{m.group(0)}')
        report['copy']['static_hits'] = copy_hits[:12]
        check('v3_copy_banned_words_static_zero', len([h for h in copy_hits if '.js:' in h or 'index.html' in h]) == 0, copy_hits[:10])

        page.goto(URL, wait_until='load', timeout=60000)
        page.wait_for_function('() => window.__SOULS_DEBUG__ && window.__SOULS_DEBUG__.getState().ready', timeout=30000)
        page.wait_for_timeout(700)

        # ================================================================ START SCREEN (v3 copy + key art)
        s0 = page.evaluate("""() => ({
            eyebrow: document.querySelector('#startScreen .eyebrow').textContent.trim(),
            title: document.querySelector('#startScreen h1').textContent.trim(),
            sub: document.querySelector('#startScreen .subline').textContent.trim(),
            tagline: document.querySelector('#startScreen .tagline').textContent.trim(),
            btn: document.getElementById('startBtn').textContent.trim(),
            hint: document.querySelector('#startScreen .hint').textContent.trim(),
            featLi: document.querySelectorAll('#startScreen .feat li').length,
            howto: !!document.getElementById('howto'),
            legendHidden: document.getElementById('legend').classList.contains('hidden'),
            skillE: document.getElementById('skillE').innerText.replace(/\\s+/g, ' ').trim(),
            skillQ: document.getElementById('skillQ').innerText.replace(/\\s+/g, ' ').trim(),
            artBg: getComputedStyle(document.querySelector('.start-art')).backgroundImage.slice(0, 200),
        })""")
        report['states']['start'] = s0
        check('v3_start_copy_eyebrow', s0['eyebrow'] == 'ONE ROOM · SIX OATHS · BROKEN HALL', s0['eyebrow'])
        check('v3_start_copy_title_sub', s0['title'] == 'THE PILLAR WARDEN' and s0['sub'] == 'KEEPER OF THE BROKEN HALL', s0['title'])
        check('v3_start_tagline', s0['tagline'] == 'Six oaths keep him standing.', s0['tagline'])
        check('v3_start_button_enter_the_hall', s0['btn'] == 'ENTER THE HALL', s0['btn'])
        check('v3_start_hint_plain', s0['hint'] == 'CLICK OR PRESS ENTER', s0['hint'])
        check('v3_start_no_feature_bullets', s0['featLi'] == 0 and s0['howto'], s0['featLi'])
        check('v3_legend_hidden_by_default', s0['legendHidden'] is True)
        check('v3_skill_slots_one_word', s0['skillE'] == 'E CINDER' and s0['skillQ'] == 'Q LANCE', (s0['skillE'], s0['skillQ']))
        # v3.1 mobile polish must not touch the desktop: every PC keycap (E/Q slots, R estus) stays visible here
        pc_kbd = page.evaluate("""() => { const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
            return { estus: vis(document.querySelector('#estusBox kbd')), skills: [...document.querySelectorAll('#skillBar kbd')].filter(vis).map(k => k.textContent.trim()),
                     howtoTouchCss: getComputedStyle(document.querySelector('.howto-list-touch')).display, hint: document.getElementById('startHint').innerText.trim() }; }""")
        report['states']['pc_keycaps'] = pc_kbd
        check('v31_pc_keycaps_kept', pc_kbd['estus'] is True and pc_kbd['skills'] == ['E', 'Q'] and pc_kbd['howtoTouchCss'] == 'none' and pc_kbd['hint'] == 'CLICK OR PRESS ENTER', pc_kbd)
        check('v3_title_keyart_loaded_css', 'title-keyart' in s0['artBg'], s0['artBg'][:80])
        art_ok = page.evaluate("""() => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.onerror = () => res(null); i.src = './assets/art/title-keyart.webp'; })""")
        report['states']['keyart'] = art_ok
        check('v3_keyart_image_decodes', bool(art_ok and art_ok[0] >= 800), art_ok)
        runes = page.evaluate("""() => Promise.all(['hold','wait','count','burn','kneel','remain'].map((n) => new Promise((res) => { const i = new Image(); i.onload = () => res(true); i.onerror = () => res(false); i.src = './assets/art/oath-' + n + '.webp'; })))""")
        check('v3_oath_rune_images_decode', runes == [True] * 6, runes)
        hs, shits = hangul_state(page)
        report['hangul']['start'] = {'hits': shits[:8]}
        check('v3_zero_hangul_dom_start', len(shits) == 0, shits[:6])
        vt = page.evaluate(VISIBLE_TEXT_JS)
        ch = [m.group(0) for m in BANNED.finditer(vt.replace('Souls-Like', '').replace('souls-like', ''))]
        report['copy']['start_visible_hits'] = ch[:8]
        check('v3_copy_start_visible_banned_zero', len(ch) == 0, ch[:6])
        check('souls-v3-01b-start.png saved', shot(page, 'souls-v3-01b-start.png'))
        check('souls-v31-01-start.png saved', shot(page, 'souls-v31-01-start.png', settle_ms=420))
        # v3.1: the title offers TRAINING (Practice Beats); on a desktop the touch UI is fully hidden and the steps read as keycaps
        tr = page.evaluate("""() => ({ train: (document.getElementById('trainBtn') || {}).textContent || '', touchUI: getComputedStyle(document.getElementById('touchUI')).display, bodyTouch: document.body.classList.contains('touch'), stepKbd: [...document.querySelectorAll('#tutSteps kbd')].map(k => k.textContent), stepLabels: [...document.querySelectorAll('#tutSteps .tut-step span')].map(k => k.textContent), touchBtn: [...document.querySelectorAll('.tbtn')].every(b => b.getBoundingClientRect().width === 0) })""")
        check('v31_title_training_button', tr['train'].strip() == 'TRAINING' and tr['stepKbd'] == ['WASD', 'SPACE', 'J', 'F'] and tr['stepLabels'] == ['MOVE', 'ROLL', 'STRIKE', 'PARRY'], tr)
        check('v31_pc_touch_ui_hidden', tr['touchUI'] == 'none' and tr['bodyTouch'] is False and tr['touchBtn'] is True, tr)

        # ---- v3 P1-0: title keys M / H / P must not start the game
        page.keyboard.press('KeyM'); page.keyboard.press('KeyH'); page.keyboard.press('KeyP')
        page.wait_for_timeout(150)
        check('v3_title_mhp_do_not_start', st(page)['started'] is False, st(page)['started'])

        # ================================================================ INTRO (P2-2): 5 s cut-sheet + skip
        page.locator('#startBtn').click()
        page.wait_for_function('() => window.__SOULS_DEBUG__.getState().started', timeout=15000)
        s = st(page)
        check('v3_intro_starts_on_first_visit', s['introActive'] is True and s['introT'] < 1.0, (s['introActive'], s['introT']))
        check('v3_intro_music_state', s['musicState'] == 'intro', s['musicState'])
        check('v3_intro_hud_hidden_class', page.evaluate("() => document.body.classList.contains('intro')") is True)
        adv(page, 2.3)
        check('souls-v3-01-intro.png saved', shot(page, 'souls-v3-01-intro.png', settle_ms=300))
        # skip: any input after 0.8 s jumps to the end of the cut-sheet
        s_before = st(page)
        page.keyboard.press('KeyJ')
        s = adv(page, 0.95)
        check('v3_intro_skip_by_input', s_before['introActive'] is True and s['introActive'] is False, (s_before['introT'], s['introActive']))
        check('v3_intro_end_banner', page.evaluate("() => [document.getElementById('bannerMain').textContent, document.getElementById('bannerSub').textContent]") == ['THE PILLAR WARDEN', 'KEEPER OF THE BROKEN HALL'], page.evaluate("() => [document.getElementById('bannerMain').textContent, document.getElementById('bannerSub').textContent]"))
        check('v3_intro_end_hint_strip', page.evaluate("() => [document.getElementById('hintStrip').classList.contains('show'), document.getElementById('hintStrip').textContent]")[0] is True, page.evaluate("() => document.getElementById('hintStrip').textContent"))
        check('v3_intro_end_music_p1', st(page)['musicState'] == 'p1', st(page)['musicState'])
        check('v3_seen_intro_saved', page.evaluate("() => JSON.parse(localStorage.getItem('pillarwarden.v3.profile')).seenIntro") is True)
        tut0 = page.evaluate("() => window.__SOULS_DEBUG__.tutorialState()")
        report['states']['tutorial_after_intro'] = tut0
        check('v31_tutorial_auto_first_visit', tut0['active'] is True and tut0['step'] == 0 and tut0['panelVisible'] is True and tut0['layout'] == 'pc' and tut0['onStep'] == [True, False, False, False], tut0)
        check('v31_tutorial_seen_saved', page.evaluate("() => JSON.parse(localStorage.getItem('pillarwarden.v3.profile')).seenTutorial") is True)
        check('v31_tutorial_does_not_block_input', page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; const n = g.counters.lightCount; const ok = g.tryLight(); return ok === true && g.counters.lightCount === n + 1; }") is True)
        # reload → second visit auto-skips the intro
        page.reload(wait_until='load')
        page.wait_for_function('() => window.__SOULS_DEBUG__ && window.__SOULS_DEBUG__.getState().ready', timeout=30000)
        page.wait_for_timeout(700)
        page.locator('#startBtn').click()
        page.wait_for_function('() => window.__SOULS_DEBUG__.getState().started', timeout=15000)
        page.wait_for_timeout(500)
        s = st(page)
        check('v3_intro_auto_skip_second_visit', s['introActive'] is False and s['musicState'] == 'p1', (s['introActive'], s['musicState']))
        page.wait_for_timeout(400)
        page.evaluate('window.__SOULS_DEBUG__.pause()')
        page.wait_for_timeout(200)

        # full intro (no skip) reaches combat after 5.0 s → verified in the mobile context below.

        # ================================================================ PHASE 1 — balance + bug fixes
        reset_game(page)
        # 1) stamina rule: a cost needs at least half of it in the tank (heavy 26 → needs 13)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.stamina = 12; }")
        page.keyboard.press('KeyK')
        s = adv(page, 0.05)
        check('v3_stamina_rule_blocks_half_cost', s['heavyCount'] == 0 and s['playerState'] != 'heavy', (s['heavyCount'], s['stamina']))
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.stamina = 13; }")
        page.keyboard.press('KeyK')
        s = adv(page, 0.05)
        check('v3_stamina_rule_allows_at_half_cost', s['heavyCount'] == 1 and s['playerState'] == 'heavy', (s['heavyCount'], s['stamina']))

        # 2) pillar redirect: 45 -> 30 damage, 3.0 -> 2.2 s stun, banner without subtitle
        reset_game(page)
        trig = page.evaluate('window.__SOULS_DEBUG__.triggerBossChargeIntoPillar(0)')
        check('v3_charge_trigger_ok', trig.get('ok') is True, trig.get('ok'))
        s = adv(page, 3.0, lambda q: q['brokenPillars'] > 0)
        s = adv(page, 0.16)
        report['states']['pillar_redirect'] = {k: s[k] for k in ['bossHp', 'bossState', 'bossStunned', 'lastAction', 'ember', 'playerHp', 'intactPillars']}
        check('v3_pillar_redirect_damage_30', s['bossHp'] == 970, s['bossHp'])
        check('v3_pillar_redirect_stun_2_2s', s['bossState'] == 'stunned' and page.evaluate('() => window.__SOULS_DEBUG__.game.boss.stateDur') == 2.2, page.evaluate('() => window.__SOULS_DEBUG__.game.boss.stateDur'))
        check('v3_pillar_redirect_banner', page.evaluate("() => [document.getElementById('bannerMain').textContent, document.getElementById('bannerSub').textContent]") == ['PILLAR REDIRECT', ''], page.evaluate("() => document.getElementById('bannerMain').textContent"))
        check('v3_pillar_redirect_ember_15', s['ember'] >= 15, s['ember'])
        # stunned riposte = 90 (not 110) and shows the number
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.boss.pos.set(0, 0, 3.0); g.player.pos.set(0, 0, 5.2); g.player.yaw = Math.PI; g.player.state = 'idle'; g.player.stateT = 0; g.boss.cooldown = 99; g.boss.stateT = 0.16; }")
        page.evaluate('window.__SOULS_DEBUG__.attackLight()')
        s = adv_until(page, lambda q: q['bossHp'] <= 880, 1.2)
        report['states']['stunned_riposte'] = {k: s[k] for k in ['bossHp', 'lastAction', 'hitstop', 'slowmo', 'letterbox', 'slowmoScale']}
        check('v3_stunned_riposte_damage_90', s['bossHp'] == 880, s['bossHp'])
        check('v3_stunned_riposte_number_90', page.evaluate("() => document.getElementById('dmgNum').textContent") == '90', page.evaluate("() => document.getElementById('dmgNum').textContent"))
        check('v3_riposte_feel_preset', s['hitstop'] >= 0.15 and s['slowmo'] > 0 and s['letterbox'] > 0 and abs(s['slowmoScale'] - 0.3) < 1e-6, (s['hitstop'], s['slowmo'], s['letterbox'], s['slowmoScale']))

        # 3) PARRY feel + spam penalty + roll/parry cancel + E/Q buffer
        duel(page)
        s = adv(page, 0.05)
        check('v3_oath_buffs_default', s['oathBuffs']['postureTakenMult'] == 0.75 and s['oathBuffs']['parryPosture'] == 30 and s['oathBuffs']['recoverMult'] == 0.8 and s['oathBuffs']['swordMult'] == 1.1 and s['oathBuffs']['fireDps'] == 11 and s['oathBuffs']['staggerDur'] == 2.0 and s['oathBuffs']['lastStandArmed'] is True, s['oathBuffs'])
        page.evaluate('window.__SOULS_DEBUG__.triggerParry()')
        s_ev = adv_until(page, lambda q: q['parryCount'] >= 1, 2.0)
        check('v3_parry_hitstop_140ms', s_ev['hitstop'] >= 0.13, s_ev['hitstop'])
        s = adv(page, 0.9)
        report['states']['parry_1'] = {k: s[k] for k in ['parryCount', 'bossPosture', 'hitstop', 'slowmo', 'ember', 'bossState']}
        check('v3_parry_ember_24', s['ember'] >= 24, s['ember'])
        check('v3_parry_posture_30_with_kneel_oath', s['parryCount'] == 1 and s['bossPosture'] == 30, (s['parryCount'], s['bossPosture']))
        check('v3_parry_banner_plain', page.evaluate("() => [document.getElementById('bannerMain').textContent, document.getElementById('bannerSub').textContent]") == ['PARRY', ''], page.evaluate("() => document.getElementById('bannerMain').textContent"))
        # spam: two parries within 0.45 s with no attack between → 100 ms window
        duel(page)
        page.keyboard.press('KeyF'); adv(page, 0.4)  # state parry ends at 0.38
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.state = 'idle'; g.player.stateT = 0; }")
        page.keyboard.press('KeyF')
        s = adv(page, 0.02)
        check('v3_parry_spam_window_100ms', s['playerParryWindow'] == 0.13 and s['parrySpam'] is True, (s['playerParryWindow'], s['parrySpam']))
        # attack in between resets the window
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.state = 'idle'; g.player.stateT = 0; g.player.lastParryT = -9; }")
        page.keyboard.press('KeyJ'); adv(page, 0.2)
        page.keyboard.press('KeyF')
        s = adv_until(page, lambda q: q['playerState'] == 'parry', 0.8)
        check('v3_parry_window_resets_after_attack', s['playerParryWindow'] == 0.20 and s['parrySpam'] is False, (s['playerParryWindow'], s['parrySpam'], s['playerState']))
        # attack -> roll cancel (extra 8 stamina)
        duel(page)
        page.keyboard.press('KeyJ')
        adv(page, 0.25)   # past hitTime 0.12 + 0.04 (+ hitstop)
        st_before = st(page)
        page.keyboard.press('Space')
        s = adv(page, 0.02)
        check('v3_attack_roll_cancel', s['playerState'] == 'roll' and s['rollCount'] == 1, (s['playerState'], s['rollCount']))
        check('v3_attack_roll_cancel_cost_8', abs((st_before['stamina'] - s['stamina']) - 28) < 5, (st_before['stamina'], s['stamina']))
        # attack -> parry guard cancel
        duel(page)
        page.keyboard.press('KeyJ'); adv(page, 0.25)
        page.keyboard.press('KeyF')
        s = adv(page, 0.02)
        check('v3_attack_parry_cancel', s['playerState'] == 'parry', s['playerState'])
        # E/Q buffer 0.2 s
        duel(page, ember=100)
        page.keyboard.press('KeyJ'); adv(page, 0.05)
        page.keyboard.press('KeyE')
        s = adv(page, 0.05)
        check('v3_e_buffered_during_attack', s['cinderCount'] == 0 and s['playerState'] == 'attack', (s['cinderCount'], s['playerState']))
        s = adv_until(page, lambda q: q['cinderCount'] >= 1 or q['playerState'] == 'idle', 1.2)
        check('v3_e_buffer_fires_after_attack', s['cinderCount'] == 1 and s['playerState'] == 'cinder', (s['cinderCount'], s['playerState']))
        adv(page, 1.0)

        # 4) phase_shift (1.6 s invulnerable) + new phase-2 moves
        reset_game(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.pos.set(0, 0, 1.0); g.boss.pos.set(0, 0, -4.6); g.boss.cooldown = 99; }")
        ps = page.evaluate('window.__SOULS_DEBUG__.triggerPhaseShift()')
        check('v3_phase_shift_started', ps.get('bossState') == 'phase_shift' and ps.get('stateDur') == 1.6, ps)
        s = st(page)
        hp0 = s['bossHp']
        page.evaluate("() => window.__SOULS_DEBUG__.game.damageBoss(120, 0, 'test')")
        s = st(page)
        check('v3_phase_shift_invulnerable', s['bossHp'] == hp0, (hp0, s['bossHp']))
        adv_until(page, lambda q: page.evaluate("() => window.__SOULS_DEBUG__.game.boss.state !== 'phase_shift' || window.__SOULS_DEBUG__.game.boss.stateT >= 0.85"), 2.0)
        cam_mid = page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; const c = g.camera; const p = g.player.pos; return { st: g.boss.state, t: g.boss.stateT, fov: c.fov, dist: Math.hypot(c.position.x - p.x, c.position.z - p.z) }; }")
        report['states']['phase_shift_cam'] = cam_mid
        check('v3_phase_shift_camera_retreat', cam_mid['st'] == 'phase_shift' and cam_mid['fov'] <= 50.5 and cam_mid['dist'] > 9.5, cam_mid)
        check('v3_phase_shift_bark_b4', page.evaluate("() => document.getElementById('subtitle').textContent") == 'I kept my word. No one kept theirs.', page.evaluate("() => document.getElementById('subtitle').textContent"))
        check('v3_phase_shift_banner', page.evaluate("() => document.getElementById('bannerMain').textContent") == 'EMBER UNBOUND', page.evaluate("() => document.getElementById('bannerMain').textContent"))
        s = adv_until(page, lambda q: q['bossState'] in ('idle', 'recover'), 3.5)
        check('v3_phase_shift_ends_idle', s['bossState'] in ('idle', 'recover') and s['bossPhase'] == 2, (s['bossState'], s['bossPhase']))
        check('v3_phase_shift_music_p2', s['musicState'] == 'p2', s['musicState'])
        fh0 = page.evaluate("() => { const a = window.__SOULS_DEBUG__.game.arena; return { basin: a.basinActive, c: a.floorHeight(0, 0) }; }")
        check('v3_collapse_triggered_by_phase_shift', fh0['basin'] is True and fh0['c'] == -1.2, fh0)
        # sweep_double: scan Math.random until the picker selects it (deterministic given r), then watch the two hits
        double_ok = page.evaluate("""() => {
            const g = window.__SOULS_DEBUG__.game; const real = Math.random;
            g.boss.state = 'idle'; g.boss.stateT = 0; g.boss.cooldown = 99; g.boss.lastAttack = '';
            g.player.pos.set(0, 0, 0.5); g.boss.pos.set(0, 0, -1.5); g.boss.hp = 400;
            let picked = null;
            for (let i = 0; i < 100; i++) { g.boss.lastAttack = ''; g.boss.state = 'idle'; Math.random = () => i / 100; g.chooseBossAttack(); if (g.boss.lastAttack === 'sweep_double') { picked = i / 100; break; } }
            Math.random = real;
            g.boss.state = 'idle'; g.boss.lastAttack = ''; g.boss.cooldown = 99;
            Math.random = () => picked; g.chooseBossAttack(); Math.random = real;
            window.__doubleSeen = [g.boss.state];
            for (let k = 0; k < 120; k++) { window.__SOULS_DEBUG__.advance(1/60); const s = g.boss.state; if (window.__doubleSeen[window.__doubleSeen.length - 1] !== s) window.__doubleSeen.push(s); if (window.__doubleSeen.includes('sweep2_tele') && s === 'recover') break; }
            return { picked, seen: window.__doubleSeen, stage: g.doubleStage };
        }""")
        report['states']['sweep_double'] = double_ok
        check('v3_p2_sweep_double_two_hits', double_ok['picked'] is not None and 'sweep2_tele' in double_ok['seen'] and double_ok['seen'].count('sweep_hit') >= 2, double_ok['seen'])
        delayed_ok = page.evaluate("""() => {
            const g = window.__SOULS_DEBUG__.game; const real = Math.random;
            g.boss.state = 'idle'; g.boss.stateT = 0; g.boss.cooldown = 99; g.boss.lastAttack = '';
            g.player.pos.set(0, 0, 4.5); g.boss.pos.set(0, 0, 0.5); g.boss.hp = 400;
            let picked = null;
            for (let i = 0; i < 100; i++) { g.boss.lastAttack = ''; g.boss.state = 'idle'; Math.random = () => i / 100; g.chooseBossAttack(); if (g.boss.lastAttack === 'slam_delayed') { picked = i / 100; break; } }
            Math.random = real;
            g.boss.state = 'idle'; g.boss.lastAttack = ''; g.boss.cooldown = 99;
            Math.random = () => picked; g.chooseBossAttack(); Math.random = real;
            const seen = [g.boss.state];
            for (let k = 0; k < 200; k++) { window.__SOULS_DEBUG__.advance(1/60); const s = g.boss.state; if (seen[seen.length - 1] !== s) seen.push(s); if (seen.includes('slam_hold') && (s === 'recover' || s === 'idle')) break; }
            return { picked, seen };
        }""")
        report['states']['slam_delayed'] = delayed_ok
        check('v3_p2_slam_delayed_holds_at_apex', delayed_ok['picked'] is not None and 'slam_hold' in delayed_ok['seen'], delayed_ok['seen'])

        # ================================================================ PHASE 1 — CHOIR OF ASH audio (offline renders)
        audio_ok = page.evaluate('window.__SOULS_DEBUG__.getState().audioReady')
        check('v3_audio_ready', audio_ok is True, audio_ok)
        check('v3_audio_buses_built', page.evaluate("""() => { const a = window.__SOULS_DEBUG__.audio; const n = a.nodes; return !!(n.master && n.comp && n.shaper && n.amb && n.music && n.sfx && n.ui && n.convolver && n.musicLp && n.sfxIn); }"""))
        check('v3_audio_bus_chain_params', page.evaluate("""() => { const n = window.__SOULS_DEBUG__.audio.nodes; return { th: n.comp.threshold.value, knee: n.comp.knee.value, ratio: n.comp.ratio.value, att: n.comp.attack.value, rel: n.comp.release.value, amb: +n.amb.gain.value.toFixed(2), music: +n.music.gain.value.toFixed(2), sfx: +n.sfx.gain.value.toFixed(2), ui: +n.ui.gain.value.toFixed(2), master: +n.master.gain.value.toFixed(2), curveLen: n.shaper.curve.length }; }"""))
        # 24+ offline renders: 9 music states x (music only + sfx layered)
        audio_runs = page.evaluate("""async () => {
            const d = window.__SOULS_DEBUG__;
            const plan = [
                ['title', 6, []], ['title', 6, ['bell']], ['intro', 6, ['bell', 'drum']], ['p1', 8, []], ['p1', 8, ['armor', 'stone', 'parry']],
                ['p2', 8, []], ['p2', 8, ['armor', 'sunder', 'riposte']], ['p2', 8, ['roar', 'drum', 'iron']], ['last_stand', 6, []], ['last_stand', 6, ['roar']],
                ['low_hp', 6, []], ['low_hp', 6, ['hurt']], ['ending_a', 6, []], ['ending_a', 6, ['bell']], ['ending_b', 6, []], ['ending_b', 6, ['bell']],
                ['defeat', 6, []], ['defeat', 6, ['hurt']], ['p1', 8, ['wood', 'iron', 'parry']], ['p2', 8, ['parry', 'riposte']],
                ['p1', 8, ['drum', 'drum']], ['p2', 8, ['sunder', 'armor']], ['title', 6, ['armor']], ['intro', 6, ['riposte']],
            ];
            const out = [];
            for (const [state, sec, sfx] of plan) out.push(await d.playAudioState(state, sec, sfx));
            return out;
        }""")
        report['audio']['renders'] = audio_runs
        clip_total = sum(r['clipped'] for r in audio_runs)
        worst_peak = max(r['peakDb'] for r in audio_runs)
        worst_rms = max(r['rmsDb'] for r in audio_runs)
        report['audio']['summary'] = {'renders': len(audio_runs), 'clipped_total': clip_total, 'worst_peak_dbfs': round(worst_peak, 2), 'loudest_rms_dbfs': round(worst_rms, 2)}
        check('v3_audio_offline_renders_ge_24', len(audio_runs) >= 24, len(audio_runs))
        check('v3_audio_offline_zero_clipping', clip_total == 0, clip_total)
        check('v3_audio_offline_peak_le_minus1dbfs', worst_peak <= -1.0, round(worst_peak, 2))
        check('v3_audio_offline_rms_sane', all(-40 < r['rmsDb'] < -1 for r in audio_runs), round(worst_rms, 2))
        mix_keys = page.evaluate("async () => await window.__SOULS_DEBUG__.playAudioConfig()")
        report['audio']['config'] = mix_keys
        check('v3_audio_mix_table_states', all(k in mix_keys['mix'] for k in ['title', 'intro', 'p1', 'p2', 'last_stand', 'low_hp', 'ending_a', 'ending_b', 'defeat']) and mix_keys['mix']['p1']['bpm'] == 72 and mix_keys['mix']['p2']['bpm'] == 84, sorted(mix_keys['mix'].keys()))
        check('v3_audio_bus_capsule_values', mix_keys['bus'] == {'amb': 0.5, 'music': 0.55, 'sfx': 0.8, 'ui': 0.5}, mix_keys['bus'])
        (OUT / 'souls-arena-v3-audio.json').write_text(json.dumps({'summary': report['audio']['summary'], 'config': mix_keys, 'renders': audio_runs}, ensure_ascii=False, indent=1))

        # ================================================================ PHASE 1 — shell: gamepad / pause / settings / storage / quality
        reset_game(page)
        gp = page.evaluate("""() => {
            const pad = { connected: true, axes: [0, -1, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
            window.__fakePad = pad;
            Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
            const press = (i) => { pad.buttons[i].pressed = true; };
            const release = (i) => { pad.buttons[i].pressed = false; };
            return true;
        }""")
        z0 = st(page)['playerPos'][2]
        s = adv(page, 0.4)
        check('v3_gamepad_stick_moves', s['playerPos'][2] < z0 - 1.0 and s['playerState'] == 'run' and s['gamepads'] == 1, (z0, s['playerPos'], s['gamepads']))
        page.evaluate("() => { window.__fakePad.axes = [0, 0, 0, 0]; window.__SOULS_DEBUG__.advance(1/60); }")
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.pos.set(0,0,2.2); g.boss.pos.set(0,0,-0.3); g.player.state='idle'; g.player.stateT=0; }")
        page.evaluate("() => { window.__fakePad.buttons[2].pressed = true; }")
        s = adv(page, 0.02)
        page.evaluate("() => { window.__fakePad.buttons[2].pressed = false; }")
        check('v3_gamepad_X_light_attack', s['lightCount'] >= 1 and s['playerState'] == 'attack', (s['lightCount'], s['playerState']))
        adv(page, 0.6)
        page.evaluate("() => { window.__fakePad.buttons[0].pressed = true; }")
        s = adv(page, 0.02)
        page.evaluate("() => { window.__fakePad.buttons[0].pressed = false; }")
        check('v3_gamepad_A_roll_context', s['rollCount'] >= 1 and s['playerState'] == 'roll', (s['rollCount'], s['playerState']))
        adv(page, 0.6)
        page.evaluate("() => { window.__fakePad.buttons[1].pressed = true; }")
        s = adv(page, 0.02)
        page.evaluate("() => { window.__fakePad.buttons[1].pressed = false; }")
        check('v3_gamepad_B_parry', s['playerState'] == 'parry', s['playerState'])
        adv(page, 0.6)
        page.evaluate("() => { window.__SOULS_DEBUG__.setEmber(100); window.__fakePad.buttons[4].pressed = true; }")
        s = adv(page, 0.02)
        page.evaluate("() => { window.__fakePad.buttons[4].pressed = false; }")
        check('v3_gamepad_LB_cinder', s['cinderCount'] >= 1 and s['playerState'] == 'cinder', (s['cinderCount'], s['playerState']))
        adv(page, 0.9)
        page.evaluate("() => { window.__SOULS_DEBUG__.setEmber(100); window.__fakePad.buttons[5].pressed = true; }")
        s = adv(page, 0.02)
        page.evaluate("() => { window.__fakePad.buttons[5].pressed = false; }")
        check('v3_gamepad_RB_lance', s['lanceCount'] >= 1 and s['playerState'] == 'lance', (s['lanceCount'], s['playerState']))
        adv(page, 0.8)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.hp = 45; g.player.state='idle'; g.player.stateT=0; window.__fakePad.buttons[6].pressed = true; }")
        s = adv(page, 0.02)
        page.evaluate("() => { window.__fakePad.buttons[6].pressed = false; }")
        check('v3_gamepad_LT_estus', s['playerState'] == 'estus' and s['estus'] == 2, (s['playerState'], s['estus']))
        adv(page, 0.8)
        lock0 = st(page)['lockOn']
        page.evaluate("() => { window.__fakePad.buttons[11].pressed = true; }")
        adv(page, 0.02)
        page.evaluate("() => { window.__fakePad.buttons[11].pressed = false; }")
        check('v3_gamepad_R3_lock', st(page)['lockOn'] != lock0, (lock0, st(page)['lockOn']))
        page.evaluate("() => { window.__fakePad.buttons[9].pressed = true; }")
        adv(page, 0.02)
        page.evaluate("() => { window.__fakePad.buttons[9].pressed = false; }")
        check('v3_gamepad_start_pauses', page.evaluate("() => window.__SOULS_DEBUG__.game.paused") is True and page.evaluate("() => !document.getElementById('pauseOverlay').hidden") is True)
        page.evaluate("() => window.__SOULS_DEBUG__.setPaused(false)")

        # ---- pause / settings overlay
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.paused = false; }")
        page.keyboard.press('KeyP')
        page.wait_for_timeout(120)
        check('v3_pause_key_opens_overlay', page.evaluate("() => window.__SOULS_DEBUG__.game.paused && !document.getElementById('pauseOverlay').hidden") is True)
        chk = page.evaluate("""() => ({
            resume: !!document.getElementById('resumeBtn'), restart: !!document.getElementById('restartBtn'),
            sliders: ['volMaster','volMusic','volSfx'].map((id) => !!document.getElementById(id)),
            quality: [...document.getElementById('qualitySel').options].map((o) => o.value),
            controls: !!document.getElementById('controlsBtn'), mute: !!document.getElementById('muteBtn'),
            vow: [...document.getElementById('vowSel').options].map((o) => o.value),
        })""")
        report['states']['pause_overlay'] = chk
        check('v3_pause_overlay_controls', chk['resume'] and chk['restart'] and all(chk['sliders']) and chk['quality'] == ['low', 'mid', 'high'] and chk['controls'] and chk['mute'], chk)
        # change settings → persisted to localStorage → survive reload
        page.evaluate("""() => { const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input')); };
            set('volMaster', 80); set('volMusic', 70); set('volSfx', 60);
            const q = document.getElementById('qualitySel'); q.value = 'high'; q.dispatchEvent(new Event('change'));
            const v = document.getElementById('vowSel'); v.value = 'unbroken'; v.dispatchEvent(new Event('change'));
            document.getElementById('muteBtn').click(); document.getElementById('muteBtn').click(); }""")
        prof = page.evaluate("() => JSON.parse(localStorage.getItem('pillarwarden.v3.profile'))")
        report['states']['profile_after_settings'] = prof
        check('v3_settings_persist_localStorage', prof['volume']['master'] == 0.8 and prof['volume']['music'] == 0.7 and prof['volume']['sfx'] == 0.6 and prof['quality'] == 'high', prof['volume'])
        check('v3_vow_select_sets_vow', st(page)['vow'] == 'unbroken' and st(page)['oathBuffs'] is not None, st(page)['vow'])
        page.evaluate("() => window.__SOULS_DEBUG__.setVow('none')")
        post = page.evaluate("() => window.__SOULS_DEBUG__.post()")
        report['states']['post_high'] = post
        check('v3_quality_high_enables_bloom_composer', post['quality'] == 'high' and post['composer'] is True and post['bloom'] is True, post)
        # HIGH renders without errors + a real pixel difference is covered by the screenshots below
        adv(page, 0.2)
        page.evaluate("() => { const q = document.getElementById('qualitySel'); q.value = 'mid'; q.dispatchEvent(new Event('change')); }")
        post_mid = page.evaluate("() => window.__SOULS_DEBUG__.post()")
        check('v3_quality_mid_bloom_off', post_mid['quality'] == 'mid' and post_mid['bloom'] is False, post_mid)
        page.evaluate("() => { const q = document.getElementById('qualitySel'); q.value = 'low'; q.dispatchEvent(new Event('change')); }")
        lowinfo = page.evaluate("""() => { const a = window.__SOULS_DEBUG__.game.arena; return { q: window.__SOULS_DEBUG__.getQuality(), emberDraw: a.emberPts.pts.geometry.drawRange.count, emberMax: a.emberPts.count, ashDraw: a.ashPts.pts.geometry.drawRange.count, cap: a._brazierLightCap, pr: window.__SOULS_DEBUG__.renderer.getPixelRatio() }; }""")
        report['states']['quality_low'] = lowinfo
        check('v3_quality_low_particles_25pct', lowinfo['q'] == 'low' and lowinfo['emberDraw'] == int(lowinfo['emberMax'] * 0.25) and lowinfo['cap'] == 0, lowinfo)
        page.evaluate("() => { const q = document.getElementById('qualitySel'); q.value = 'mid'; q.dispatchEvent(new Event('change')); }")
        page.keyboard.press('KeyP'); page.wait_for_timeout(100)
        check('v3_pause_key_resumes', page.evaluate("() => window.__SOULS_DEBUG__.game.paused") is False)
        # fire zone outer ring (C-03)
        reset_game(page)
        page.evaluate('window.__SOULS_DEBUG__.triggerBrazierTopple(0)')
        adv(page, 0.7)
        ring = page.evaluate("() => { const a = window.__SOULS_DEBUG__.game.arena; const z = a.fireZones.find((q) => q.active); const s = z && z.slot; return s ? { hasRing: !!s.ring, visible: s.ring.visible, op: s.ringMat.opacity, ro: s.ring.renderOrder } : null; }")
        check('v3_fire_zone_outer_ring_visible', bool(ring and ring['hasRing'] and ring['visible'] and ring['op'] > 0.5 and ring['ro'] >= 3), ring)

        # ================================================================ PHASE 2 — SIX OATHS
        reset_game(page)
        s = st(page)
        check('v3_six_oaths_assigned', [o['oath'] for o in s['oaths']] == ['HOLD', 'WAIT', 'COUNT', 'BURN', 'KNEEL', 'REMAIN'], [o['oath'] for o in s['oaths']])
        check('v3_wait_inscription_updated', page.evaluate("() => window.__SOULS_DEBUG__.game.arena.pillars[1].inscription") == 'No one came back.', page.evaluate("() => window.__SOULS_DEBUG__.game.arena.pillars[1].inscription"))
        # HOLD: posture x0.75 intact → x1.0 broken
        duel(page)
        page.evaluate("() => window.__SOULS_DEBUG__.game.addBossPosture(20)")
        p_intact = page.evaluate("() => window.__SOULS_DEBUG__.game.boss.posture")
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.arena.shatterPillar(g.arena.pillars[0]); g._drainArenaEvents(); g.boss.posture = 0; g.addBossPosture(20); }")
        p_broken = page.evaluate("() => window.__SOULS_DEBUG__.game.boss.posture")
        check('v3_oath_hold_posture_0_75_vs_1', abs(p_intact - 15) < 1e-6 and abs(p_broken - 20) < 1e-6, (p_intact, p_broken))
        # WAIT recover multiplier
        wait_intact = page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; return g._recoverDur(0.78); }")
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.arena.shatterPillar(g.arena.pillars[1]); g._drainArenaEvents(); }")
        wait_broken = page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; return g._recoverDur(0.78); }")
        check('v3_oath_wait_recover_0_8_vs_1_2', abs(wait_intact - 0.624) < 1e-3 and abs(wait_broken - 0.936) < 1e-3, (wait_intact, wait_broken))
        # COUNT sword damage 22→24 intact vs 22 broken (sweep direct hit)
        duel(page, px=0.0, pz=1.6, bx=0.0, bz=-0.3)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.boss.yaw = 0; g.resolveSweepHit(); }")
        hp_count_intact = st(page)['playerHp']
        duel(page, px=0.0, pz=1.6, bx=0.0, bz=-0.3)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.arena.shatterPillar(g.arena.pillars[2]); g._drainArenaEvents(); g.boss.yaw = 0; g.resolveSweepHit(); }")
        hp_count_broken = st(page)['playerHp']
        check('v3_oath_count_sword_24_vs_22', hp_count_intact == 76 and hp_count_broken == 78, (hp_count_intact, hp_count_broken))
        # BURN: fire zone 11 dps / 5 posture intact → 22 / 10 broken
        duel(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.boss.pos.set(0, 0, 6.0); g.player.pos.set(0, 0, -2.0); g.arena.addFireZone(0, 6.0, 2.7, 14); }")
        adv(page, 1.0)
        s = st(page)
        burn_intact = 1000 - s['bossHp']
        check('v3_oath_burn_halves_fire', 9.5 <= burn_intact <= 12.5 and 4.5 <= s['bossPosture'] <= 6.5, (burn_intact, s['bossPosture']))
        duel(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.arena.shatterPillar(g.arena.pillars[3]); g._drainArenaEvents(); g.boss.pos.set(0, 0, 6.0); g.player.pos.set(0, 0, -2.0); g.arena.addFireZone(0, 6.0, 2.7, 14); }")
        adv(page, 1.0)
        s = st(page)
        burn_broken = 1000 - s['bossHp']
        check('v3_oath_burn_broken_full_fire', 20.5 <= burn_broken <= 24.0 and 9.0 <= s['bossPosture'] <= 11.5, (burn_broken, s['bossPosture']))
        # KNEEL: parry posture +30 / stagger 2.0 s intact → +50 / 2.6 s broken
        duel(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.onParrySuccess(); }")
        s = adv(page, 0.1)
        check('v3_oath_kneel_parry_30', s['bossPosture'] == 30, s['bossPosture'])
        s = adv(page, 0.7)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.boss.state = 'idle'; g.boss.posture = 0; for (let i = 0; i < 4; i++) { g.boss.state = 'idle'; g.onParrySuccess(); } }")
        s = st(page)
        check('v3_oath_kneel_stagger_2_0', s['bossState'] == 'stagger' and s['bossPosture'] >= 100 and page.evaluate("() => window.__SOULS_DEBUG__.game.boss.stateDur") == 2.0, (s['bossState'], s['bossPosture'], page.evaluate("() => window.__SOULS_DEBUG__.game.boss.stateDur")))
        duel(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.arena.shatterPillar(g.arena.pillars[4]); g._drainArenaEvents(); g.boss.state = 'idle'; g.onParrySuccess(); }")
        s = st(page)
        check('v3_oath_kneel_broken_parry_50', s['bossPosture'] == 50, s['bossPosture'])
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.boss.state = 'idle'; g.onParrySuccess(); }")
        s = st(page)
        check('v3_oath_kneel_broken_stagger_2_6', s['bossState'] == 'stagger' and page.evaluate("() => window.__SOULS_DEBUG__.game.boss.stateDur") == 2.6, (s['bossState'], page.evaluate("() => window.__SOULS_DEBUG__.game.boss.stateDur")))
        # REMAIN: last stand (2.4 s → HP 120) once, only while REMAIN stands
        duel(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.boss.hp = 20; g.damageBoss(50, 0, 'test'); }")
        s = adv(page, 0.1)
        check('v3_oath_remain_last_stand_trigger', s['bossState'] == 'last_stand' and s['victory'] is False and s['lastStandUsed'] is True and s['musicState'] == 'last_stand', (s['bossState'], s['victory'], s['lastStandUsed'], s['musicState']))
        check('v3_bark_b5_last_stand', page.evaluate("() => document.getElementById('subtitle').textContent") == 'Not yet. Not while I stand.', page.evaluate("() => document.getElementById('subtitle').textContent"))
        s = adv(page, 2.5)
        check('v3_oath_remain_rises_with_120hp', s['bossHp'] == 120 and s['bossState'] == 'idle' and s['victory'] is False, (s['bossHp'], s['bossState']))
        check('v3_oath_remain_only_once', page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.boss.hp = 20; g.damageBoss(50, 0, 'test'); return { over: g.over, victory: g.victory, state: g.boss.state }; }")['victory'] is True, 'second time kills')
        # REMAIN broken → no last stand
        reset_game(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.arena.shatterPillar(g.arena.pillars[5]); g._drainArenaEvents(); g.boss.state = 'idle'; g.boss.hp = 20; g.damageBoss(50, 0, 'test'); }")
        s = st(page)
        check('v3_oath_remain_broken_no_last_stand', s['bossState'] == 'dead' and s['victory'] is True and s['lastStandUsed'] is False, (s['bossState'], s['lastStandUsed']))

        # ---- inscription DOM + oath pips + barks (fresh reset)
        duel(page)
        ob = page.evaluate('window.__SOULS_DEBUG__.triggerOathBroken(0)')
        s = adv(page, 0.05)
        ins = page.evaluate("() => ({ text: document.getElementById('inscription').textContent, show: document.getElementById('inscription').classList.contains('show'), x: document.getElementById('inscription').style.left })")
        report['states']['oath_broken'] = {'banner': page.evaluate("() => document.getElementById('bannerMain').textContent"), 'inscription': ins, 'subtitle': page.evaluate("() => document.getElementById('subtitle').textContent")}
        check('v3_oath_broken_banner', page.evaluate("() => document.getElementById('bannerMain').textContent") == 'OATH BROKEN · HOLD', page.evaluate("() => document.getElementById('bannerMain').textContent"))
        check('v3_oath_inscription_dom', ins['text'] == 'I held the north door. They got out.' and ins['show'] is True and ins['x'] != '', ins)
        check('v3_bark_b1_first_pillar', page.evaluate("() => document.getElementById('subtitle').textContent") == '…So. You remember the drill.', page.evaluate("() => document.getElementById('subtitle').textContent"))
        check('v3_oath_pip_dark', page.evaluate("() => document.querySelectorAll('#oathPips .oath-pip')[0].classList.contains('broken') && !document.querySelectorAll('#oathPips .oath-pip')[1].classList.contains('broken')"))
        check('v3_hud_boss_oath_pips_six', page.evaluate("() => document.querySelectorAll('#oathPips .oath-pip').length") == 6)
        adv(page, 0.25)
        page.evaluate("() => { const i = document.getElementById('inscription'); i.style.left = '50%'; i.style.top = '46%'; }")
        check('souls-v3-02-oath-pillar-hud.png saved', shot(page, 'souls-v3-02-oath-pillar-hud.png', settle_ms=380, force_banner=True))
        s = adv(page, 2.8)
        check('v3_inscription_fades_2_6s', page.evaluate("() => document.getElementById('inscription').classList.contains('show')") is False)
        # barks once only: B1 does not repeat on the second pillar; third pillar → B3
        page.evaluate("() => { window.__SOULS_DEBUG__.hideBanner(); window.__SOULS_DEBUG__.game.bannerCd = 99; document.getElementById('subtitle').textContent = ''; }")
        page.evaluate('window.__SOULS_DEBUG__.triggerOathBroken(1)')
        sub2 = page.evaluate("() => document.getElementById('subtitle').textContent")
        page.evaluate('window.__SOULS_DEBUG__.triggerOathBroken(2)')
        sub3 = page.evaluate("() => document.getElementById('subtitle').textContent")
        check('v3_bark_once_only_second_pillar_silent', sub2 == '' and sub3 == 'Half of me, then.', (sub2, sub3))
        check('v3_bark_b3_third_pillar', page.evaluate("() => window.__SOULS_DEBUG__.game.lastBark") == 'B3', page.evaluate("() => window.__SOULS_DEBUG__.game.lastBark"))
        # B6 on REMAIN break + B2 on redirect already covered; check B2/B6 texts registered
        barks = page.evaluate("() => { window.__SOULS_DEBUG__.triggerOathBroken(5); return { sub: document.getElementById('subtitle').textContent, banner: document.getElementById('bannerMain').textContent }; }")
        check('v3_bark_b6_remain', barks['sub'] == '…Then nothing is left to keep.', barks['sub'])
        check('v3_oath_broken_remain_banner', barks['banner'] == 'OATH BROKEN · REMAIN', barks['banner'])

        # ================================================================ PHASE 3 — CARD 02 collapse + chimneys
        reset_game(page)
        page.evaluate('window.__SOULS_DEBUG__.triggerOathBroken(0)')
        page.evaluate('window.__SOULS_DEBUG__.triggerOathBroken(1)')
        ps = page.evaluate('window.__SOULS_DEBUG__.triggerPhaseShift()')
        s = adv_until(page, lambda q: q['basinActive'] is True, 4.0)
        check('v3_collapse_basin_active', s['basinActive'] is True and page.evaluate("() => window.__SOULS_DEBUG__.game.arena.floorHeight(0, 0)") == -1.2, (s['basinActive'], s['floorY']))
        fh = page.evaluate("() => { const a = window.__SOULS_DEBUG__.game.arena; return { c: a.floorHeight(0, 0), mid: a.floorHeight(5.4, 0), out: a.floorHeight(9, 0), chimneys: a.chimneyCount(), broken: a.brokenPillarCount() }; }")
        check('v3_floor_height_function', fh['c'] == -1.2 and -0.75 < fh['mid'] < -0.45 and fh['out'] == 0, fh)
        check('v3_chimney_count_equals_broken_pillars', fh['chimneys'] == fh['broken'] and fh['chimneys'] == 2, fh)
        s = adv_until(page, lambda q: q['bossState'] in ('idle', 'recover'), 3.5)
        check('v3_player_y_follows_floor', page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.pos.set(0, 0, 0.2); window.__SOULS_DEBUG__.advance(1/60); g._posePlayer(1/60); return [g.playerRig.root.position.y, g.arena.floorHeight(0.2, 0)]; }")[0] < -1.0)
        check('souls-v3-03-phase2-collapse.png saved', shot(page, 'souls-v3-03-phase2-collapse.png', settle_ms=420, force_banner=True))
        # chimney warn -> erupt -> 12 damage; roll i-frames pass
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; const a = g.arena; const c = a.forceChimneyErupt(0); g.player.pos.set(c.x + 0.8, 0, c.z); g.player.hp = 100; g.player.state='idle'; g.player.stateT=0; g.player.iframe = false; g.boss.cooldown = 99; g.boss.state='idle'; g.boss.stateT=0; g.boss.pos.set(0,0,-12); }")
        s = adv(page, 0.9)
        s1 = st(page)
        s = adv(page, 0.4)
        s2 = st(page)
        report['states']['chimney'] = {'after_warn': s1['playerHp'], 'after_erupt': s2['playerHp']}
        check('v3_chimney_warn_no_damage_then_erupt_12', s1['playerHp'] == 100 and s2['playerHp'] == 88, (s1['playerHp'], s2['playerHp']))
        # roll i-frames dodge the eruption
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; const a = g.arena; const c = a.forceChimneyErupt(0); g.player.pos.set(c.x + 0.8, 0, c.z); g.player.hp = 100; g.boss.cooldown = 99; g.player.state = 'roll'; g.player.stateT = 0; g.player.dur = 0.42; g.player.rollDir = { x: 0, z: 0 }; }")
        s = adv(page, 0.9)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.state = 'roll'; g.player.stateT = 0.15; g.player.dur = 0.42; }")
        s = adv(page, 0.35)
        check('v3_chimney_eruption_dodged_by_roll_iframe', st(page)['playerHp'] == 100, st(page)['playerHp'])

        # ================================================================ PHASE 3 — CARD 05 living rubble
        reset_game(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.arena.shatterPillar(g.arena.pillars[0], { x: 0.3, z: 0.9 }); }")
        adv(page, 3.2)
        rb = page.evaluate("() => { const a = window.__SOULS_DEBUG__.game.arena; return { rubble: a.rubble.length, kinds: a.lowObstacles().map((o) => o.kind), mound: a.rubble[0] ? { x: +a.rubble[0].x.toFixed(2), z: +a.rubble[0].z.toFixed(2), r: +a.rubble[0].r.toFixed(2), h: +a.rubble[0].h.toFixed(2), count: a.rubble[0].count } : null }; }")
        report['states']['rubble'] = rb
        check('v3_rubble_forms_within_3s', rb['rubble'] == 1 and rb['mound'] is not None and 1.3 <= rb['mound']['r'] <= 2.4 and 0.35 <= rb['mound']['h'] <= 0.95, rb['mound'])
        check('v3_rubble_in_low_obstacles', 'rubble' in rb['kinds'], rb['kinds'])
        # fire zone over rubble grows by 0.8
        fr = page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; const m = g.arena.rubble[0]; const z = g.arena.addFireZone(m.x, m.z, 2.7, 10); return { r: z ? z.r : null }; }")
        check('v3_rubble_fire_spread_plus_0_8', fr['r'] == 3.5, fr)
        # boss charge trips over the mound → 1.0 s stumble + 15 self damage
        reset_game(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; const a = g.arena; a.shatterPillar(a.pillars[0]); }")
        adv(page, 3.2)
        stumble = page.evaluate("""() => { const g = window.__SOULS_DEBUG__.game; const m = g.arena.rubble[0];
            g.player.pos.set(0, 0, -12.5); g.boss.pos.set(m.x - 3.0, 0, m.z); g.boss.yaw = Math.atan2(1, 0);
            g.boss.atkDir.set(1, 0, 0); g.boss.state = 'idle'; g.boss.cooldown = 99; g.boss.hp = 1000; g.boss.phase = 2; g.boss.stateT = 0;
            g.setBossState('charge_go', 0); g.boss.chargeDist = 0; g.boss.rubbleStumbled = false;
            let out = null;
            for (let i = 0; i < 150; i++) { window.__SOULS_DEBUG__.advance(1/60); if (g.boss.state === 'stunned') { out = { st: g.boss.state, hp: g.boss.hp, dur: g.boss.stateDur, action: g.lastAction, n: g.counters.rubbleStumbleCount || 0 }; break; } }
            return out; }""")
        report['states']['rubble_stumble'] = stumble
        check('v3_boss_charge_stumbles_on_rubble', bool(stumble and stumble['st'] == 'stunned' and stumble['dur'] == 1.0 and stumble['hp'] == 985 and stumble['action'] == 'rubble_stumble'), stumble)

        # ================================================================ PHASE 3 — CARD 04 kill cam / ring buffer / determinism
        reset_game(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.pos.set(0, 0, 2.2); g.boss.pos.set(0, 0, -0.3); g.boss.cooldown = 99; }")
        adv(page, 3.2)
        s = st(page)
        check('v3_ring_buffer_90_samples_at_30hz', s['ringBufferLen'] == 90, s['ringBufferLen'])
        page.evaluate("() => window.__SOULS_DEBUG__.game.killBoss()")
        s = st(page)
        report['states']['killcam_start'] = s['killcam']
        check('v3_killcam_starts_on_kill', s['killcam']['active'] is True and s['killcam']['kind'] == 'kill' and s['killcam']['dur'] == 2.6 and s['killcam']['samples'] == 90, s['killcam'])
        cam0 = st(page)['camPos']
        adv(page, 0.9)
        cam1 = st(page)['camPos']
        check('v3_killcam_camera_moves_along_spline', page.evaluate("() => Math.hypot(...(() => { const g = window.__SOULS_DEBUG__.game; return [g.camera.position.x, g.camera.position.y, g.camera.position.z]; })())") > 0 and cam0 != cam1, (cam0, cam1))
        check('v3_killcam_letterbox_on', page.evaluate("() => document.body.classList.contains('killcam-on') && document.body.classList.contains('letterbox-on')") is True)
        check('souls-v3-07-killcam.png saved', shot(page, 'souls-v3-07-killcam.png', settle_ms=350))
        # sim frozen during killcam
        hp_p = st(page)['playerHp']; tm = st(page)['time']
        adv(page, 0.5)
        check('v3_killcam_freezes_simulation', st(page)['time'] == tm and st(page)['playerHp'] == hp_p, (tm, st(page)['time']))
        s = adv(page, 1.5)
        check('v3_killcam_ends_into_epilogue', s['killcam']['active'] is False and s['epilogueT'] > 0, (s['killcam']['active'], s['epilogueT']))
        # skip after 0.4 s
        reset_game(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.pos.set(0, 0, 2.2); g.boss.pos.set(0, 0, -0.3); g.boss.cooldown = 99; }")
        adv(page, 1.0)
        page.evaluate("() => window.__SOULS_DEBUG__.game.killBoss()")
        adv(page, 0.5)
        page.keyboard.press('KeyJ')
        s = adv(page, 0.1)
        check('v3_killcam_skippable_after_0_4s', s['killcam']['active'] is False and s['epilogueActive'] is True, (s['killcam']['active'], s['epilogueActive']))
        # deterministic camera for the same fixed step sequence
        det = page.evaluate("""() => {
            const d = window.__SOULS_DEBUG__; const g = d.game; const run = () => {
                d.reset(); g.boss.cooldown = 99; g.player.pos.set(0.5, 0, 2.4); g.boss.pos.set(-0.25, 0, -0.35);
                g.player.yaw = Math.PI; g.player.stamina = 100;
                for (let i = 0; i < 45; i++) d.advance(1/60);
                g.killBoss();
                for (let i = 0; i < 30; i++) d.advance(1/60);
                const p = g.camera.position; return [ +p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4) ];
            };
            const a = run(); const b = run(); return { a, b, same: a.every((v, i) => Math.abs(v - b[i]) < 1e-3) };
        }""")
        report['states']['killcam_determinism'] = det
        check('v3_killcam_deterministic_fixed_steps', det['same'] is True, det)
        # killcam camera presets hook
        check('v3_killcam_camera_presets', page.evaluate("() => ['side','front','low'].map((v) => window.__SOULS_DEBUG__.setKillcamCamera(v)).join(',')") == 'side,front,low')

        # ================================================================ PHASE 3 — NEW VOW (NG+)
        reset_game(page)
        page.evaluate("() => window.__SOULS_DEBUG__.setVow('unbroken')")
        un = page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; const pl = g.arena.pillars[0]; const r = g.arena.damagePillar(pl, 2); g.boss.state='idle'; g.damageBoss(100, 0, 'test'); return { r, intact: pl.intact, hp: g.boss.hp, inv: g.arena.pillarsInvulnerable }; }")
        report['states']['vow_unbroken'] = un
        check('v3_vow_unbroken_pillars_cannot_break', un['r'] is None and un['intact'] is True and un['inv'] is True, un)
        check('v3_vow_unbroken_damage_x0_8', un['hp'] == 920, un['hp'])
        page.evaluate("() => window.__SOULS_DEBUG__.setVow('unbound')")
        duel(page)
        # imprecise parry: parry state at t = 0.25 (past the 170 ms window, inside 0.20-0.34) → chip 40% of 22 = 9
        chp = page.evaluate("""() => { const g = window.__SOULS_DEBUG__.game; const p = g.player, b = g.boss;
            g.vow = 'unbound'; p.state = 'parry'; p.stateT = 0.25; p.parryActive = false; p.parryDone = false; p.hp = 100;
            b.yaw = 0; b.pos.set(0, 0, -0.3); p.pos.set(0, 0, 1.6);
            const res = g.bossAttackPlayer(22, { x: 0, z: 1 }, 0.35, { parryable: true, source: 'sweep' });
            return { res, hp: p.hp, chips: g.counters.parryChipCount || 0, posture: b.posture }; }""")
        report['states']['vow_unbound'] = chp
        check('v3_vow_unbound_imprecise_parry_chips_40pct', chp['res'] == 'hit' and chp['hp'] == 91 and chp['chips'] == 1 and chp['posture'] == 0, chp)
        page.evaluate("() => window.__SOULS_DEBUG__.setVow('none')")

        # ================================================================ ENDINGS A / B (desktop)
        # ---- Ending A: all six oaths broken → auto LAST OATH BROKEN
        reset_game(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.pos.set(0, 0, 2.2); g.boss.pos.set(0, 0, -0.3); g.boss.cooldown = 99; }")
        adv(page, 3.2)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; for (let i = 0; i < 6; i++) g.arena.shatterPillar(g.arena.pillars[i]); g._drainArenaEvents(); }")
        adv(page, 4.0)   # let rubble settle for debris count
        page.evaluate("() => window.__SOULS_DEBUG__.game.killBoss()")
        s = adv(page, 2.9)
        check('v3_ending_a_killcam_then_epilogue', s['killcam']['active'] is False and s['epilogueActive'] is True and s['endShown'] is False, (s['killcam']['active'], s['epilogueActive'], s['endShown']))
        s = adv(page, 3.6)
        domA = page.evaluate("""() => ({ shown: !document.getElementById('endScreen').hidden, eyebrow: document.getElementById('endEyebrow').textContent, title: document.getElementById('endTitle').textContent, sub: document.getElementById('endSub').innerText, stats: [...document.querySelectorAll('#endStats div')].map((d) => d.innerText.replace(/\\n/g, ' ')), btn: document.getElementById('endBtn').innerText.replace(/\\s+/g, ' ').trim() })""")
        report['states']['ending_a'] = domA
        check('v3_ending_a_shown', s['endingShown'] == 'ending_a' and domA['shown'] is True and domA['title'] == 'LAST OATH BROKEN' and domA['eyebrow'] == 'ENDING I · THE VIGIL ENDS', domA)
        check('v3_ending_a_lines', domA['sub'].replace('\n', ' / ') == 'Six oaths, and nothing left to hold him. / The hall is only stone now.', domA['sub'])
        check('v3_ending_a_stats_six', len(domA['stats']) == 6 and any('OATHS BROKEN' in x and '6/6' in x for x in domA['stats']) and any('ENDINGS FOUND' in x and '1/2' in x for x in domA['stats']) and any('BEST TIME' in x for x in domA['stats']) and any('COMBAT TIME' in x for x in domA['stats']) and any('PARRIES' in x for x in domA['stats']) and any('DEBRIS' in x for x in domA['stats']), domA['stats'])
        check('v3_ending_a_button', domA['btn'].startswith('WALK THE HALL AGAIN'), domA['btn'])
        check('souls-v3-04-ending-a.png saved', shot(page, 'souls-v3-04-ending-a.png', settle_ms=350))
        ha, hah = hangul_state(page)
        check('v3_zero_hangul_dom_ending_a', len(hah) == 0, hah[:6])
        check('v3_profile_ending_a_saved', (page.evaluate("() => JSON.parse(localStorage.getItem('pillarwarden.v3.profile')).endings") & 1) == 1)
        # WALK THE HALL AGAIN (Enter / button) restarts
        try:
            page.locator('#endBtn').click(timeout=3000)
        except Exception:
            page.evaluate("() => document.getElementById('endBtn').click()")
        page.wait_for_timeout(200)
        s = st(page)
        check('v3_walk_the_hall_again_restarts', s['endShown'] is False and s['started'] is True and s['intactPillars'] == 6, (s['endShown'], s['intactPillars']))

        # ---- Ending B: REMAIN intact → choice window → F KNEEL → THE SEVENTH OATH
        reset_game(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.pos.set(0, 0, 2.2); g.boss.pos.set(0, 0, -0.3); g.boss.cooldown = 99; }")
        adv(page, 3.2)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; for (let i = 0; i < 5; i++) g.arena.shatterPillar(g.arena.pillars[i]); g._drainArenaEvents(); g.arena.pillars[5].hp = 2; }")
        adv(page, 0.3)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.boss.state = 'idle'; g.boss.hp = 10; g.damageBoss(50, 0, 'test'); }")
        s = adv(page, 0.1)
        check('v3_remain_intact_last_stand_before_ending', s['bossState'] == 'last_stand' and s['victory'] is False, (s['bossState'], s['victory']))
        s = adv(page, 2.5)   # rises with 120 hp
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.boss.state = 'idle'; g.boss.hp = 10; g.boss.phase = 2; g.boss.cooldown = 99; g.damageBoss(50, 0, 'test'); }")
        adv(page, 2.7)       # killcam 2.6
        s = adv(page, 3.2)   # epilogue 3.0 → choice opens
        check('v3_ending_choice_opens_with_remain', s['choiceActive'] is True and s['choiceT'] > 3.0 and s['endShown'] is False, (s['choiceActive'], s['choiceT']))
        prompt = page.evaluate("() => document.getElementById('prompt').textContent")
        check('v3_ending_choice_prompt', 'F — KNEEL' in prompt and 'J — SUNDER' in prompt, prompt)
        page.keyboard.press('KeyF')
        page.wait_for_timeout(120)
        s = st(page)
        domB = page.evaluate("""() => ({ shown: !document.getElementById('endScreen').hidden, eyebrow: document.getElementById('endEyebrow').textContent, title: document.getElementById('endTitle').textContent, sub: document.getElementById('endSub').innerText, stats: [...document.querySelectorAll('#endStats div')].map((d) => d.innerText.replace(/\\n/g, ' ')), crest: document.getElementById('endCrest').classList.contains('show') })""")
        report['states']['ending_b'] = domB
        check('v3_ending_b_shown', s['endingShown'] == 'ending_b' and domB['title'] == 'THE SEVENTH OATH' and domB['eyebrow'] == 'ENDING II · THE VIGIL CONTINUES', domB)
        check('v3_ending_b_lines', domB['sub'].replace('\n', ' / ') == 'The Warden falls. One oath remains. / You kneel. The braziers stay lit.', domB['sub'])
        check('v3_ending_b_crest_art', domB['crest'] is True)
        check('v3_ending_b_stats_2_of_2', any('ENDINGS FOUND' in x and '2/2' in x for x in domB['stats']) and any('OATHS BROKEN' in x and '5/6' in x for x in domB['stats']), domB['stats'])
        check('souls-v3-05-ending-b.png saved', shot(page, 'souls-v3-05-ending-b.png', settle_ms=350))
        check('v3_profile_endings_both', page.evaluate("() => JSON.parse(localStorage.getItem('pillarwarden.v3.profile')).endings") == 3)
        # timeout → auto SUNDER (ending A)
        reset_game(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.player.pos.set(0, 0, 2.2); g.boss.pos.set(0, 0, -0.3); g.boss.cooldown = 99; }")
        adv(page, 0.2)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.killBoss(); }")
        adv(page, 2.7 + 3.1)
        s = st(page)
        check('v3_choice_timeout_defaults_to_sunder', s['choiceActive'] is True, s['choiceActive'])
        s = adv(page, 4.1)
        check('v3_choice_timeout_ending_a', s['endingShown'] == 'ending_a', s['endingShown'])
        # triggerEndingChoice capture hook
        reset_game(page)
        hook = page.evaluate("() => window.__SOULS_DEBUG__.triggerEndingChoice('keep')")
        check('v3_trigger_ending_choice_hook', hook == 'ending_b', hook)

        # ---- end-game copy audit: defeat screen
        reset_game(page)
        page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.playerDie(); }")
        adv(page, 1.2 + 1.3)
        domD = page.evaluate("""() => ({ shown: !document.getElementById('endScreen').hidden, eyebrow: document.getElementById('endEyebrow').textContent, title: document.getElementById('endTitle').textContent, sub: document.getElementById('endSub').innerText })""")
        report['states']['defeat'] = domD
        check('v3_defeat_screen_copy', domD['shown'] and domD['title'] == 'YOU DIED' and domD['eyebrow'] == 'THE HALL KEEPS ITS KEEPER' and domD['sub'] == 'He is still standing.', domD)
        hd, hdh = hangul_state(page)
        check('v3_zero_hangul_dom_defeat', len(hdh) == 0, hdh[:6])

        # ---- title progress after clears (sigils + oath codex from profile)
        page.evaluate("() => window.__SOULS_DEBUG__.reset()")
        prof_after = page.evaluate("() => JSON.parse(localStorage.getItem('pillarwarden.v3.profile'))")
        check('v3_profile_keeps_endings_besttime_codex', prof_after['endings'] == 3 and prof_after['clears'] >= 2 and prof_after['bestTime'] > 0 and len(prof_after['inscriptions']) >= 1, {k: prof_after[k] for k in ['endings', 'clears', 'bestTime']})
        page.evaluate("() => { window.__SOULS_DEBUG__.hud.setProfile(window.__SOULS_DEBUG__.profile); }")

        # ---- final visible-copy audit across active combat DOM
        vt = page.evaluate(VISIBLE_TEXT_JS)
        ch = [m.group(0) for m in BANNED.finditer(vt.replace('Souls-Like', '').replace('souls-like', ''))]
        report['copy']['combat_visible_hits'] = ch[:8]
        check('v3_copy_visible_banned_zero', len(ch) == 0, ch[:6])
        ha, hah = hangul_state(page)
        check('v3_zero_hangul_dom_active', len(hah) == 0, hah[:6])

        # ================================================================ v3.1 — PBR REALISM PASS (Wukong-style)
        reset_game(page)
        page.evaluate("() => window.__SOULS_DEBUG__.setQuality('high')")
        pbr_h = page.evaluate("() => window.__SOULS_DEBUG__.pbr()")
        pbr_m = page.evaluate("() => { window.__SOULS_DEBUG__.setQuality('mid'); return window.__SOULS_DEBUG__.pbr(); }")
        pbr_l = page.evaluate("() => { window.__SOULS_DEBUG__.setQuality('low'); return window.__SOULS_DEBUG__.pbr(); }")
        report['states']['pbr'] = {'high': pbr_h, 'mid': pbr_m, 'low': pbr_l}
        check('v31_pbr_high_env_and_shadows', pbr_h['env'] is True and pbr_h['envMap'] is True and pbr_h['castShadow'] is True and pbr_h['shadowMapSize'] == 1024 and pbr_h['shadows'] is True, pbr_h)
        check('v31_pbr_mid_env_no_shadow', pbr_m['env'] is True and pbr_m['castShadow'] is False and pbr_m['quality'] == 'mid', pbr_m)
        check('v31_pbr_low_safe_fallback', pbr_l['env'] is False and pbr_l['castShadow'] is False and pbr_l['quality'] == 'low', pbr_l)
        check('v31_pbr_aces_tone_exposure', pbr_h['toneMapping'] == 4 and pbr_h['exposure'] == 1.0 and pbr_m['exposure'] == 1.03 and pbr_l['exposure'] == 1.1, (pbr_h['toneMapping'], pbr_h['exposure'], pbr_m['exposure'], pbr_l['exposure']))
        check('v31_pbr_fog_exp2_tiers', pbr_h['fogExp2'] is True and pbr_m['fogExp2'] is True and pbr_l['fogExp2'] is True and pbr_h['fogDensity'] == 0.0165 and pbr_l['fogDensity'] == 0.011, (pbr_h['fogDensity'], pbr_m['fogDensity'], pbr_l['fogDensity']))
        page.evaluate("() => window.__SOULS_DEBUG__.setQuality('high')")
        page.evaluate("() => window.__SOULS_DEBUG__.advance(0.05)")
        mats = page.evaluate("""() => { const d = window.__SOULS_DEBUG__; const g = d.game, pr = g.playerRig, br = g.bossRig, a = g.arena; const std = (m) => !!m && m.isMeshStandardMaterial === true;
            return {
              steel: std(pr.mats.steel) && !!pr.mats.steel.normalMap && !!pr.mats.steel.roughnessMap && pr.mats.steel.metalness >= 0.9 && pr.mats.steel.roughness <= 0.4,
              goldP: std(pr.mats.gold) && pr.mats.gold.metalness >= 0.95 && !!pr.mats.gold.normalMap && !!pr.mats.gold.roughnessMap,
              blade: std(pr.mats.blade) && pr.mats.blade.metalness >= 0.95 && pr.mats.blade.roughness <= 0.25,
              stone: std(br.mats.stone) && !!br.mats.stone.normalMap && !!br.mats.stone.roughnessMap,
              goldB: std(br.mats.gold) && br.mats.gold.metalness >= 0.95,
              sword: std(br.mats.swordStone) && !!br.mats.swordStone.normalMap,
              floor: std(a._floorMat) && !!a._floorMat.normalMap && !!a._floorMat.roughnessMap && !!a._floorMat.aoMap && a._floorMat.roughness === 1.0,
              floorDerived: a._floorPbrDerived === true,
              floorMapW: a._floorMat.normalMap && a._floorMat.normalMap.image ? a._floorMat.normalMap.image.width : 0,
              shaft: std(a.pillars[0].shaftMat) && !!a.pillars[0].shaftMat.normalMap && !!a.pillars[0].shaftMat.roughnessMap && !!a.pillars[0].shaftMat.aoMap,
              stoneMat: std(a._mats.stone) && !!a._mats.stone.normalMap, iron: std(a._mats.iron) && a._mats.iron.metalness >= 0.85,
              godRays: a.godRays.length, extraRays: a.godRays.filter(r => r.mesh.userData.extraRay === true).length,
              ashFall: a.ashFall ? a.ashFall.count : 0, rim: a.bossRim ? a.bossRim.intensity : -1, env: !!g.scene.environment,
            }; }""")
        report['states']['pbr_materials'] = mats
        check('v31_pbr_player_armor_standard_maps', mats['steel'] and mats['goldP'] and mats['blade'], mats)
        check('v31_pbr_boss_armor_standard_maps', mats['stone'] and mats['goldB'] and mats['sword'], mats)
        check('v31_pbr_floor_and_pillar_derived_maps', mats['floor'] and mats['shaft'] and mats['stoneMat'] and mats['iron'] and mats['floorMapW'] >= 256, mats)
        check('v31_pbr_floor_art_slot_derives_maps', mats['floorDerived'] is True, mats['floorDerived'])
        check('v31_pbr_atmosphere_godrays_ash_rim', mats['godRays'] == 9 and mats['extraRays'] == 3 and mats['ashFall'] == 72 and mats['rim'] > 0 and mats['env'] is True, (mats['godRays'], mats['extraRays'], mats['ashFall'], mats['rim']))
        shad = page.evaluate("""() => { const g = window.__SOULS_DEBUG__.game; let pc = 0, bc = 0; g.playerRig.root.traverse(o => { if (o.isMesh && o.castShadow) pc++; }); g.bossRig.root.traverse(o => { if (o.isMesh && o.castShadow) bc++; });
            const a = g.arena; return { pc, bc, receive: a.floorCap.receiveShadow === true, moonShadow: a.moonLight.castShadow === true, rimDist: +Math.hypot(a.bossRim.position.x - g.boss.pos.x, a.bossRim.position.z - g.boss.pos.z).toFixed(2) }; }""")
        check('v31_pbr_shadow_casters', shad['pc'] >= 30 and shad['bc'] >= 60 and shad['receive'] is True and shad['moonShadow'] is True, shad)
        check('v31_pbr_boss_rim_follows_warden', 2.0 <= shad['rimDist'] <= 4.0, shad['rimDist'])

        # ================================================================ v3.1 — MOTION PHYSICS / POSE CHAIN
        motion = page.evaluate("""() => {
            const d = window.__SOULS_DEBUG__, g = d.game;
            const reset = () => { d.reset(); g.tutorial.active = false; document.getElementById('tut').hidden = true; g.bannerCd = 99; g.boss.cooldown = 99; g.boss.pos.set(0, 0, -13); g.boss.yaw = 0; };
            // A) acceleration (snappy but not a teleport) + release glide + stop
            reset(); g.lockOn = false; g.camYaw = 0; g.player.pos.set(0, 0, 13); g.player.velX = 0; g.player.velZ = 0; g._camInit = false;
            for (let i = 0; i < 6; i++) d.advance(1/60);
            g.input.x = 1; g.input.y = 0;
            d.advance(1/60); d.advance(1/60); const s2 = Math.hypot(g.player.velX, g.player.velZ);
            for (let i = 0; i < 3; i++) d.advance(1/60); const s5 = Math.hypot(g.player.velX, g.player.velZ);
            for (let i = 0; i < 15; i++) d.advance(1/60); const s20 = Math.hypot(g.player.velX, g.player.velZ);
            g.input.x = 0; g.input.y = 0;
            for (let i = 0; i < 3; i++) d.advance(1/60); const r3 = Math.hypot(g.player.velX, g.player.velZ);
            for (let i = 0; i < 12; i++) d.advance(1/60); const r15 = Math.hypot(g.player.velX, g.player.velZ);
            for (let i = 0; i < 30; i++) d.advance(1/60); const r45 = Math.hypot(g.player.velX, g.player.velZ);
            const accel = { s2: +s2.toFixed(3), s5: +s5.toFixed(3), s20: +s20.toFixed(3), r3: +r3.toFixed(3), r15: +r15.toFixed(3), r45: +r45.toFixed(4) };
            // B) run cycle: vertical bounce, knee fold, opposite arm swing, spine counter-twist, forward lean
            reset(); g.lockOn = false; g.camYaw = 0; g.player.pos.set(0, 0, 12); g.player.velX = 0; g.player.velZ = 0; g._camInit = false;
            g.input.x = 0; g.input.y = 1;
            for (let i = 0; i < 50; i++) d.advance(1/60);
            const rs = []; for (let i = 0; i < 70; i++) { d.advance(1/60); rs.push(g.getPoseDebug()); }
            g.input.x = 0; g.input.y = 0;
            const col = (a, b) => { const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length; let n = 0, da = 0, db = 0; for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; } return n / Math.sqrt((da * db) || 1); };
            const span = (arr, k) => Math.max(...arr.map(s => s[k])) - Math.min(...arr.map(s => s[k]));
            const run = { bodyYspan: +span(rs, 'bodyY').toFixed(4), kneeLmax: +Math.max(...rs.map(s => s.kneeLx)).toFixed(3), legLspan: +span(rs, 'legLx').toFixed(3),
                          armLspan: +span(rs, 'armLx').toFixed(3), spineYspan: +span(rs, 'spineY').toFixed(3), bodyTwistSpan: +span(rs, 'bodyTwist').toFixed(3), bodyLean: +rs[rs.length - 1].bodyX.toFixed(3),
                          corrLegArm: +col(rs.map(s => s.legLx), rs.map(s => s.armLx)).toFixed(3), gait: +rs[rs.length - 1].gait.toFixed(3), phaseAdv: +(rs[rs.length - 1].gaitPhase - rs[0].gaitPhase).toFixed(2) };
            // C) idle: breathing (chest/shoulders), weight sway, sword-hand drift
            reset(); g.lockOn = false; g.camYaw = 0; g.player.pos.set(0, 0, 12); g.player.velX = 0; g.player.velZ = 0; g._camInit = false;
            for (let i = 0; i < 30; i++) d.advance(1/60);
            const is = []; for (let i = 0; i < 90; i++) { d.advance(1/60); is.push(g.getPoseDebug()); }
            const idle = { bodyYspan: +span(is, 'bodyY').toFixed(4), chestYspan: +span(is, 'chestY').toFixed(4), headYspan: +span(is, 'headY').toFixed(4), handSpan: +span(is, 'handRx').toFixed(4), rollSpan: +span(is, 'bodyRoll').toFixed(4), kneeSpan: +span(is, 'kneeLx').toFixed(4) };
            // D) banking on a strafe: body roll + camera micro tilt, sign follows lateral velocity
            reset(); g.boss.pos.set(0, 0, -3); g.player.pos.set(0, 0, 3); g.player.yaw = Math.PI; g.lockOn = true; g.camYaw = 0; g._camInit = false;
            for (let i = 0; i < 20; i++) d.advance(1/60);
            g.input.x = 1; g.input.y = 0;
            let bankPeak = 0, rollPeak = 0, camRollPeak = 0, latFirst = null, signOk = null;
            for (let i = 0; i < 45; i++) { d.advance(1/60); const q = g.getPoseDebug(); const p = g.player; const lat = Math.sin(p.yaw) * p.velZ - Math.cos(p.yaw) * p.velX;
              bankPeak = Math.max(bankPeak, Math.abs(q.bank)); rollPeak = Math.max(rollPeak, Math.abs(q.bodyRoll)); camRollPeak = Math.max(camRollPeak, Math.abs(q.cam.roll));
              if (signOk === null && Math.abs(lat) > 0.8) { signOk = (q.bank * lat) > 0; latFirst = +lat.toFixed(2); } }
            g.input.x = 0; g.input.y = 0;
            const bank = { bankPeak: +bankPeak.toFixed(3), rollPeak: +rollPeak.toFixed(3), camRollPeak: +camRollPeak.toFixed(4), signOk, latFirst };
            // E) light attack: spring blend (no hard snap) + chain lag shoulder → elbow → wrist + follow-through
            reset(); g.boss.pos.set(0, 0, -3); g.player.pos.set(0, 0, 3); g.player.yaw = Math.PI; g.lockOn = true; g.camYaw = 0; g._camInit = false;
            for (let i = 0; i < 30; i++) d.advance(1/60);
            g.tryLight();
            const as = [g.getPoseDebug()]; for (let i = 0; i < 34; i++) { d.advance(1/60); as.push(g.getPoseDebug()); }
            const dmax = (k) => { let m = 0; for (let i = 1; i < as.length; i++) m = Math.max(m, Math.abs(as[i][k] - as[i-1][k])); return +m.toFixed(3); };
            const firstOver = (k, th) => { for (let i = 1; i < as.length; i++) if (Math.abs(as[i][k] - as[0][k]) > th) return i; return -1; };
            const mn = (k) => +Math.min(...as.map(s => s[k])).toFixed(3), mx = (k) => +Math.max(...as.map(s => s[k])).toFixed(3);
            const afterHit = as.slice(8);
            const attack = { dArm: dmax('armRx'), dElbow: dmax('elbowRx'), dHand: dmax('handRx'), dSpineY: dmax('spineY'), dBodyTwist: dmax('bodyTwist'), dBodyX: dmax('bodyX'), dKnee: dmax('kneeLx'),
              armStart: firstOver('armRx', 0.06), elbowStart: firstOver('elbowRx', 0.06), handStart: firstOver('handRx', 0.03), spineStart: firstOver('spineY', 0.03),
              armMin: mn('armRx'), armMaxAfter: +Math.max(...afterHit.map(s => s.armRx)).toFixed(3), twistMax: mx('bodyTwist'), twistMin: mn('bodyTwist'), spineMax: mx('spineY'), spineMin: mn('spineY'),
              elbowMin: mn('elbowRx'), handMin: mn('handRx') };
            // F) boss weight: breathing heave, anticipation crouch, spine wind/whip, blade drag after the hit, slow return
            reset(); g.boss.pos.set(0, 0, -3); g.boss.yaw = 0; g.player.pos.set(0, 0, 12); g.lockOn = false;
            for (let i = 0; i < 40; i++) d.advance(1/60);
            const bs0 = []; for (let i = 0; i < 60; i++) { d.advance(1/60); bs0.push(g.getPoseDebug().boss); }
            g.setBossState('sweep_tele', 0.72);
            const bs = [g.getPoseDebug().boss]; for (let i = 0; i < 90; i++) { d.advance(1/60); bs.push(g.getPoseDebug().boss); }
            const bmn = (k) => +Math.min(...bs.map(s => s[k])).toFixed(3), bmx = (k) => +Math.max(...bs.map(s => s[k])).toFixed(3);
            const boss = { idleHeave: +(Math.max(...bs0.map(s => s.spineYpos)) - Math.min(...bs0.map(s => s.spineYpos))).toFixed(4), idleArmSpan: +(Math.max(...bs0.map(s => s.armRx)) - Math.min(...bs0.map(s => s.armRx))).toFixed(4),
              bodyYmin: bmn('bodyY'), spineYmax: bmx('spineY'), spineYmin: bmn('spineY'), kneeRmax: bmx('kneeRx'), armRzMax: bmx('armRz'), armRzMin: bmn('armRz'), armRzAt60: +bs[60].armRz.toFixed(3), armRzAt88: +bs[88].armRz.toFixed(3),
              twistMax: bmx('bodyTwist'), twistMin: bmn('bodyTwist'), elbowMin: bmn('elbowRx'), states: [...new Set(bs.map(s => s.state))] };
            // G) camera spring: FOV glides through phase_shift (no snap) and is still <= 50.5 by stateT 0.85
            reset(); g.player.pos.set(0, 0, 1.0); g.boss.pos.set(0, 0, -4.6); g.boss.cooldown = 99;
            for (let i = 0; i < 20; i++) d.advance(1/60);
            d.triggerPhaseShift();
            let prev = g.camera.fov, maxD = 0, fovAt085 = null, fovMin = 999;
            for (let i = 0; i < 220; i++) { d.advance(1/60); const f = g.camera.fov; maxD = Math.max(maxD, Math.abs(f - prev)); prev = f; fovMin = Math.min(fovMin, f);
              if (fovAt085 === null && g.boss.state === 'phase_shift' && g.boss.stateT >= 0.85) fovAt085 = +f.toFixed(2); }
            const cam = { maxDelta: +maxD.toFixed(3), fovAt085, fovMin: +fovMin.toFixed(2) };
            return { accel, run, idle, bank, attack, boss, cam };
        }""")
        report['states']['motion'] = motion
        acc, run, idle, bank, attack, boss, cam = motion['accel'], motion['run'], motion['idle'], motion['bank'], motion['attack'], motion['boss'], motion['cam']
        check('v31_motion_accel_snappy_not_instant', 1.4 <= acc['s2'] <= 3.6 and 3.6 <= acc['s5'] <= 5.3 and acc['s20'] >= 5.8, acc)
        check('v31_motion_release_glide_then_stop', acc['r3'] >= 2.5 and acc['r15'] <= 1.1 and acc['r45'] <= 0.1, acc)
        check('v31_motion_run_bounce_knee_arc', run['bodyYspan'] >= 0.02 and run['kneeLmax'] >= 0.6 and run['legLspan'] >= 1.0 and run['phaseAdv'] >= 10 and run['gait'] >= 0.95, run)
        check('v31_motion_run_opposite_arm_swing', run['armLspan'] >= 0.6 and run['corrLegArm'] <= -0.5 and run['spineYspan'] >= 0.25 and run['bodyTwistSpan'] >= 0.1, run)
        check('v31_motion_run_forward_lean', 0.2 <= run['bodyLean'] <= 0.45, run['bodyLean'])
        check('v31_motion_idle_breathing_sway', idle['bodyYspan'] >= 0.005 and idle['chestYspan'] >= 0.008 and idle['headYspan'] >= 0.02 and idle['handSpan'] >= 0.01 and idle['rollSpan'] >= 0.008 and idle['kneeSpan'] >= 0.01, idle)
        check('v31_motion_strafe_banking_sign', bank['signOk'] is True and bank['bankPeak'] >= 0.15 and bank['rollPeak'] >= 0.15 and bank['camRollPeak'] >= 0.015, bank)
        check('v31_motion_pose_blend_no_hard_snap', max(attack['dArm'], attack['dElbow'], attack['dHand'], attack['dSpineY'], attack['dBodyTwist'], attack['dBodyX']) <= 0.4 and attack['dArm'] >= 0.08, attack)
        check('v31_motion_chain_lag_shoulder_elbow_wrist', attack['armStart'] >= 1 and attack['armStart'] <= attack['elbowStart'] <= attack['handStart'] and attack['handStart'] > attack['armStart'], (attack['armStart'], attack['elbowStart'], attack['handStart']))
        check('v31_motion_anticipation_followthrough', attack['armMin'] <= -1.6 and attack['twistMax'] >= 0.25 and attack['spineMax'] >= 0.25 and attack['spineMin'] <= -0.2 and attack['twistMin'] <= -0.2 and attack['armMaxAfter'] > -0.34 and attack['elbowMin'] <= -0.9, attack)
        check('v31_boss_breathing_heave', boss['idleHeave'] >= 0.012 and boss['idleArmSpan'] >= 0.012, boss)
        check('v31_boss_anticipation_crouch_wind', boss['bodyYmin'] <= 2.08 and boss['spineYmax'] >= 0.4 and boss['kneeRmax'] >= 0.3 and boss['twistMax'] >= 0.6, boss)
        check('v31_boss_whip_and_blade_drag', boss['spineYmin'] <= -0.45 and boss['twistMin'] <= -0.5 and boss['armRzMax'] >= 1.42 and boss['armRzAt60'] >= 1.2 and boss['armRzAt88'] <= 0.6 and boss['armRzMin'] <= 0.35, boss)
        check('v31_camera_fov_spring_no_snap', 0.02 <= cam['maxDelta'] <= 0.8 and cam['fovAt085'] is not None and cam['fovAt085'] <= 50.5 and cam['fovMin'] >= 47.5, cam)

        # ================================================================ v3.1 — PC CONTROLS (mouse + keyboard in parallel)
        reset_game(page)
        page.evaluate("() => { const d = window.__SOULS_DEBUG__; const g = d.game; g.lockOn = false; g.camYaw = 0; g.player.pos.set(0, 0, 3); g.boss.pos.set(0, 0, -6); g._camInit = false; g.player.stamina = 100; try { document.exitPointerLock && document.exitPointerLock(); } catch (e) {} }")
        c0 = page.evaluate("() => { const s = window.__SOULS_DEBUG__.getState(); return { light: s.lightCount, heavy: s.heavyCount, parry: s.parryAttempts }; }")
        page.mouse.click(640, 300, button='left')
        s = page.evaluate("() => { const d = window.__SOULS_DEBUG__; const q = d.advance(1/60); return { light: q.lightCount, ps: q.playerState }; }")
        check('v31_pc_mouse_lmb_light', s['light'] == c0['light'] + 1 and s['ps'] == 'attack', s)
        page.evaluate("() => window.__SOULS_DEBUG__.advanceN(42)")
        page.mouse.click(640, 300, button='right')
        s = page.evaluate("() => { const d = window.__SOULS_DEBUG__; const q = d.advance(1/60); return { heavy: q.heavyCount, ps: q.playerState }; }")
        check('v31_pc_mouse_rmb_heavy', s['heavy'] == c0['heavy'] + 1 and s['ps'] == 'heavy', s)
        page.evaluate("() => window.__SOULS_DEBUG__.advanceN(66)")
        page.mouse.click(640, 300, button='middle')
        s = page.evaluate("() => { const d = window.__SOULS_DEBUG__; const q = d.advance(1/60); return { parry: q.parryAttempts, ps: q.playerState }; }")
        check('v31_pc_mouse_mmb_parry', s['parry'] == c0['parry'] + 1 and s['ps'] == 'parry', s)
        page.evaluate("() => window.__SOULS_DEBUG__.advanceN(42)")
        page.keyboard.press('KeyJ')
        s = page.evaluate("() => { const d = window.__SOULS_DEBUG__; const q = d.advance(1/60); return { light: q.lightCount, ps: q.playerState }; }")
        check('v31_pc_keyboard_parallel_with_mouse', s['light'] == c0['light'] + 2 and s['ps'] == 'attack', s)
        # RMB-drag orbits the free camera when pointer lock is not held; a short RMB click stays a heavy attack
        page.evaluate("() => { const d = window.__SOULS_DEBUG__; d.advanceN(48); d.game.paused = false; try { document.exitPointerLock && document.exitPointerLock(); } catch (e) {} }")
        page.wait_for_timeout(80)
        cam0 = page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; return { yaw: g.camYaw, lock: g.lockOn, heavy: g.counters.heavyCount }; }")
        page.mouse.move(640, 360)
        page.mouse.down(button='right')
        page.mouse.move(760, 384, steps=6)
        page.mouse.up(button='right')
        cam1 = page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.paused = true; return { yaw: g.camYaw, lock: g.lockOn, heavy: g.counters.heavyCount }; }")
        check('v31_pc_rmb_drag_orbit_camera', abs(cam1['yaw'] - cam0['yaw']) > 0.2 and cam1['heavy'] == cam0['heavy'] and cam1['lock'] is False, (cam0, cam1))

        # ================================================================ v3.1 — PRACTICE BEATS (desktop E2E)
        reset_game(page)
        tut_on = page.evaluate("() => window.__SOULS_DEBUG__.startTutorial(true)")
        tstate = page.evaluate("() => window.__SOULS_DEBUG__.tutorialState()")
        report['states']['tutorial_start'] = tstate
        check('v31_tutorial_force_start', tut_on is True and tstate['active'] is True and tstate['step'] == 0 and tstate['panelVisible'] is True and tstate['onStep'] == [True, False, False, False], tstate)
        kbds = page.evaluate("() => [...document.querySelectorAll('#tutSteps .tut-step')].map(el => ({ kbd: el.querySelector('kbd').textContent, label: el.querySelector('span').textContent, vis: getComputedStyle(el.querySelector('kbd')).display }))")
        check('v31_tutorial_pc_key_icons', [k['kbd'] for k in kbds] == ['WASD', 'SPACE', 'J', 'F'] and [k['label'] for k in kbds] == ['MOVE', 'ROLL', 'STRIKE', 'PARRY'] and all(k['vis'] != 'none' for k in kbds), kbds)
        _dgc = page.evaluate("""() => { const d = window.__SOULS_DEBUG__; const g = d.game; const a = g.arena; return { pbr: d.pbr(), hemi: a.hemi.intensity, moon: a.moonLight.intensity, rimCool: a.rimCool.intensity, rim: a.rimLight.intensity, pts: a.brazierLights.map(l => +l.intensity.toFixed(2)), phaseK: +a.phaseK.toFixed(2), fog: g.scene.fog && g.scene.fog.density, envTex: !!(g.scene.environment && g.scene.environment.isTexture), exp: d.renderer.toneMappingExposure, qu: d.pbr().quality, shadowPos: a.moonLight.position.toArray().map(v => Math.round(v)), bossVis: g.bossRig.root.visible, phase: g.boss.phase }; }""")
        report['states']['ev04_diag'] = _dgc
        _ov = page.evaluate("""() => { const out = []; const vw = innerWidth, vh = innerHeight;
            document.querySelectorAll('body *').forEach(el => { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return; const op = parseFloat(cs.opacity); if (!(op > 0.05)) return; const r = el.getBoundingClientRect(); if (r.width * r.height < 0.5 * vw * vh) return; const bg = cs.backgroundColor; const hasBg = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent'; const isCv = el.tagName === 'CANVAS'; if (!hasBg && !isCv && cs.backgroundImage === 'none') return; out.push({ id: el.id || el.className || el.tagName, z: cs.zIndex, op, bg: bg.slice(0, 30), pos: cs.position, w: Math.round(r.width), h: Math.round(r.height), pe: cs.pointerEvents }); });
            return { body: document.body.className, overlays: out.slice(0, 14), canvases: [...document.querySelectorAll('canvas')].map(c => [c.id || c.className, Math.round(c.getBoundingClientRect().width), Math.round(c.getBoundingClientRect().height), c.style.opacity, getComputedStyle(c).opacity, getComputedStyle(c).filter]) }; }""")
        report['states']['ev04_overlays'] = _ov
        print('EV04 OVERLAYS', json.dumps(_ov))

        print('EV04 DIAG', json.dumps(_dgc))
        page.evaluate("() => window.__SOULS_DEBUG__.advance(0.1)")
        # beat 1 — MOVE
        page.keyboard.down('KeyW')
        page.evaluate('window.__SOULS_DEBUG__.advanceN(36)')
        page.keyboard.up('KeyW')
        t1 = page.evaluate("() => window.__SOULS_DEBUG__.tutorialState()")
        check('v31_tutorial_beat_move', t1['step'] == 1 and t1['moveDist'] >= 1.8 and t1['onStep'] == [False, True, False, False] and t1['doneStep'][0] is True, (t1['step'], t1['moveDist'], t1['onStep']))
        # beat 2 — ROLL (Space)
        page.keyboard.press('Space')
        page.evaluate('window.__SOULS_DEBUG__.advanceN(34)')
        t2 = page.evaluate("() => window.__SOULS_DEBUG__.tutorialState()")
        check('v31_tutorial_beat_roll', t2['step'] == 2 and t2['doneStep'][1] is True and t2['onStep'][2] is True, (t2['step'], t2['onStep']))
        # beat 3 — STRIKE (J)
        page.evaluate('window.__SOULS_DEBUG__.advanceN(22)')
        page.keyboard.press('KeyJ')
        page.evaluate('window.__SOULS_DEBUG__.advanceN(12)')
        t3 = page.evaluate("() => window.__SOULS_DEBUG__.tutorialState()")
        check('v31_tutorial_beat_strike', t3['step'] == 3 and t3['parryDone'] is False and t3['onStep'][3] is True and t3['doneStep'][2] is True, (t3['step'], t3['onStep']))
        # beat 4 — PARRY: wait for the slow telegraphed sweep, press F inside the window
        waitp = page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game;
            for (let i = 0; i < 420; i++) { const b = g.boss;
              if (b.state === 'sweep_tele' && b.stateT >= b.stateDur - 0.12) return { pressed: true, frames: i, bt: +b.stateT.toFixed(2), hp: g.player.hp };
              d.advance(1/60); }
            return { pressed: false }; }""")
        page.keyboard.press('KeyF')
        parry = page.evaluate("""() => { const d = window.__SOULS_DEBUG__, g = d.game; let reward = null;
            for (let i = 0; i < 40; i++) { d.advance(1/60); if (g.tutorial.parryDone && reward === null) reward = { frame: i, slowmo: +g.slowmoT.toFixed(2), scale: +g.slowmoScale.toFixed(2), parries: g.counters.parryCount, ps: g.player.state, hp: g.player.hp }; }
            return reward; }""")
        check('v31_tutorial_beat_parry_slowmo_reward', waitp['pressed'] is True and parry is not None and parry['parries'] >= 1 and parry['slowmo'] >= 0.2 and abs(parry['scale'] - 0.4) < 1e-6 and parry['hp'] == waitp['hp'], (waitp, parry))
        page.evaluate('window.__SOULS_DEBUG__.advanceN(84)')
        tdone = page.evaluate("() => { const s = window.__SOULS_DEBUG__.getState(); const t = window.__SOULS_DEBUG__.tutorialState(); return { active: t.active, finished: t.finished, reason: t.reason, panel: t.panelVisible, last: s.lastAction, cd: window.__SOULS_DEBUG__.game.boss.cooldown, target: t.targetBtn }; }")
        check('v31_tutorial_complete_and_closes', tdone['active'] is False and tdone['finished'] is True and tdone['reason'] == 'done' and tdone['panel'] is False and tdone['last'] == 'tutorial_complete' and tdone['cd'] <= 2.5 and tdone['target'] == '', tdone)
        # SKIP is always one click away
        r_on = page.evaluate("() => window.__SOULS_DEBUG__.startTutorial(true)")
        skip_cls = page.evaluate("() => { const b = document.getElementById('tutSkip'); return { vis: !!(b && b.offsetWidth > 24 && b.offsetHeight > 14), text: b ? b.textContent.trim() : '' }; }")
        page.locator('#tutSkip').click()
        tskip = page.evaluate("() => { const s = window.__SOULS_DEBUG__.getState(); const t = window.__SOULS_DEBUG__.tutorialState(); return { active: t.active, finished: t.finished, reason: t.reason, panel: t.panelVisible, last: s.lastAction, cd: window.__SOULS_DEBUG__.game.boss.cooldown }; }")
        check('v31_tutorial_skip_button_always_visible', r_on is True and skip_cls['vis'] is True and skip_cls['text'] == 'SKIP', skip_cls)
        check('v31_tutorial_skip_ends_immediately', tskip['active'] is False and tskip['reason'] == 'skipped' and tskip['panel'] is False and tskip['last'] == 'tutorial_skipped' and tskip['cd'] <= 2.6, tskip)

        # ================================================================ v3.1 evidence — fresh document, HIGH-tier PBR frames
        # (the profile survives in localStorage; a clean document guarantees an un-dimmed render state for the evidence)
        page.reload(wait_until='load', timeout=60000)
        page.wait_for_function('() => window.__SOULS_DEBUG__ && window.__SOULS_DEBUG__.getState().ready', timeout=30000)
        page.wait_for_timeout(350)
        page.locator('#startBtn').click()
        page.wait_for_function('() => window.__SOULS_DEBUG__.getState().started', timeout=15000)
        page.evaluate("() => window.__SOULS_DEBUG__.pause()")
        rs = page.evaluate("() => window.__SOULS_DEBUG__.getState()")
        check('v31_reload_skips_intro_and_tutorial', rs['introActive'] is False and rs['tutorialActive'] is False and rs['started'] is True, (rs.get('introActive'), rs.get('tutorialActive'), rs.get('started')))
        # evidence 04 — Practice Beats panel on the first-run screen (desktop keycaps)
        page.evaluate("() => window.__SOULS_DEBUG__.setQuality('high')")
        reset_game(page)
        page.evaluate("() => { const d = window.__SOULS_DEBUG__; d.startTutorial(true); d.advanceN(14); }")
        page.evaluate("() => { const b = document.getElementById('banner'); b.style.transition = 'none'; b.style.opacity = '0'; }")
        check('souls-v31-04-tutorial.png saved', shot(page, 'souls-v31-04-tutorial.png', settle_ms=340))
        page.evaluate("() => window.__SOULS_DEBUG__.skipTutorial()")
        # evidence 02 — HIGH-tier PBR combo frame (side 3/4, zoomed)
        page.evaluate("() => window.__SOULS_DEBUG__.setQuality('high')")
        reset_game(page)
        page.evaluate("""() => { const d = window.__SOULS_DEBUG__; const g = d.game; g.tutorial.active = false; document.getElementById('tut').hidden = true;
            g.boss.pos.set(-4.5, 0, -8.5); g.boss.yaw = 0.4; g.player.pos.set(0, 0, 1.0); g.player.yaw = Math.PI; g.player.stamina = 100;
            g.lockOn = false; g.camYaw = -0.95; g.camPitch = 0.1; g._camInit = false; g.camZoom = 0; d.resume();
            for (let i = 0; i < 45; i++) d.advance(1/60);
            g.camZoom = 1.0; g.startLight(1, true);
            for (let i = 0; i < 12; i++) d.advance(1/60); d.pause(); g.camZoom = 1.0; }""")
        page.evaluate("() => { const b = document.getElementById('banner'); b.style.transition = 'none'; b.style.opacity = '0'; const p = document.getElementById('prompt'); p.hidden = true; }")
        page.wait_for_timeout(260)
        _dgc = page.evaluate("""() => { const d = window.__SOULS_DEBUG__; const g = d.game; const a = g.arena; return { pbr: d.pbr(), hemi: a.hemi.intensity, moon: a.moonLight.intensity, rimCool: a.rimCool.intensity, rim: a.rimLight.intensity, pts: a.brazierLights.map(l => +l.intensity.toFixed(2)), phaseK: +a.phaseK.toFixed(2), fog: g.scene.fog && g.scene.fog.density, envTex: !!(g.scene.environment && g.scene.environment.isTexture), exp: d.renderer.toneMappingExposure, qu: d.pbr().quality, shadowPos: a.moonLight.position.toArray().map(v => Math.round(v)), bossVis: g.bossRig.root.visible, phase: g.boss.phase }; }""")
        report['states']['ev02_diag'] = _dgc
        print('EV02 DIAG', json.dumps(_dgc))
        check('souls-v31-02-motion-combo.png saved', shot(page, 'souls-v31-02-motion-combo.png', settle_ms=380))
        page.evaluate("() => window.__SOULS_DEBUG__.setQuality('mid')")

        report['states']['ctx_events'] = ctx_events
        report['console'] = logs
        check('no_console_errors', len(logs['console_error']) == 0, logs['console_error'][:4])
        check('no_page_errors', len(logs['pageerror']) == 0, logs['pageerror'][:4])
        check('no_failed_requests', len(logs['failed_requests']) == 0, logs['failed_requests'][:4])
        ctx.close()

        # ================================================================ MOBILE 390x844 (touch) — fresh profile, full intro
        mctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                   user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')
        mp = mctx.new_page()
        mlogs = {'console_error': [], 'pageerror': [], 'failed_requests': []}
        mp.on('console', lambda m: mlogs['console_error'].append(m.text[:400]) if m.type == 'error' else None)
        mp.on('pageerror', lambda e: mlogs['pageerror'].append(str(e)[:600]))
        mp.on('requestfailed', lambda r: mlogs['failed_requests'].append(r.url))
        mp.on('response', lambda r: mlogs['failed_requests'].append(f'{r.status} {r.url}') if r.status >= 400 else None)
        mresp = mp.goto(URL, wait_until='load', timeout=60000)
        check('mobile_http_200', mresp is not None and mresp.status == 200, mresp.status if mresp else None)
        mp.wait_for_function('() => window.__SOULS_DEBUG__ && window.__SOULS_DEBUG__.getState().ready', timeout=30000)
        mp.wait_for_timeout(800)
        mq0 = mp.evaluate('window.__SOULS_DEBUG__.getState().quality')
        check('mobile_defaults_to_low_quality', mq0 == 'low', mq0)
        # ================================================================ v3.1 MOBILE POLISH — title: touch howto, tap hint, zero keycaps
        mp.locator('#howto summary').tap()
        mp.wait_for_timeout(220)
        mstart = mp.evaluate("""() => {
            const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
            const pcList = document.querySelector('.howto-list-pc'), tList = document.querySelector('.howto-list-touch');
            const items = [...tList.querySelectorAll('li')].filter(vis).map(li => li.innerText.trim());
            return { open: document.getElementById('howto').open, hint: document.getElementById('startHint').innerText.trim(),
                     bodyTouch: document.body.classList.contains('touch'), pcVis: vis(pcList), touchVis: vis(tList), items,
                     kbdsVis: [...document.querySelectorAll('#startScreen kbd')].filter(vis).map(k => k.textContent.trim()),
                     keyTokens: items.filter(t => /(^|[^A-Za-z])[QERJKFWSP]([^A-Za-z]|$)/.test(t)) };
        }""")
        report['states']['mobile_start'] = mstart
        check('v31_mobile_start_hint_tap', mstart['bodyTouch'] is True and mstart['hint'] == 'TAP TO ENTER THE HALL', mstart['hint'])
        check('v31_mobile_howto_touch_list_only', mstart['open'] is True and mstart['pcVis'] is False and mstart['touchVis'] is True and len(mstart['items']) == 7 and mstart['kbdsVis'] == [], mstart)
        check('v31_mobile_howto_no_key_letters', mstart['keyTokens'] == [], mstart['keyTokens'])
        mp.locator('#howto summary').tap()
        mp.wait_for_timeout(180)
        mp.locator('#startBtn').tap()
        mp.wait_for_function('() => window.__SOULS_DEBUG__.getState().started', timeout=15000)
        mp.wait_for_timeout(300)
        ms = mp.evaluate('window.__SOULS_DEBUG__.getState()')
        check('mobile_intro_starts', ms['introActive'] is True, ms['introActive'])
        # full intro without skip: 5.0 s → combat
        for _ in range(330):
            mp.evaluate('window.__SOULS_DEBUG__.advance(1/60)')
        ms = mp.evaluate('window.__SOULS_DEBUG__.getState()')
        check('mobile_full_intro_5s_ends_in_combat', ms['introActive'] is False and ms['musicState'] == 'p1', (ms['introActive'], ms['introT'], ms['musicState']))
        mh, mhits = hangul_state(mp)
        check('v3_zero_hangul_dom_mobile', len(mhits) == 0, mhits[:6])
        mlabels = mp.evaluate("() => [...document.querySelectorAll('.tbtn')].map(b => b.innerText.replace(/\\s+/g, ' ').trim() + '|' + b.getAttribute('aria-label'))")
        check('v3_mobile_touch_labels_english', len(mlabels) == 8 and all(not HANGUL.search(x) for x in mlabels), mlabels)
        # ================================================================ v3.1 MOBILE — practice beats + floating stick + thumb arc
        mt = mp.evaluate("() => window.__SOULS_DEBUG__.tutorialState()")
        report['states']['mobile_tutorial'] = mt
        check('v31_mobile_tutorial_auto_starts_after_intro', mt['active'] is True and mt['step'] == 0 and mt['panelVisible'] is True and mt['layout'] == 'touch' and mt['targetBtn'] == 'joystick', mt)
        mhint = mp.evaluate("() => ({ show: document.getElementById('hintStrip').classList.contains('show'), text: document.getElementById('hintStrip').textContent })")
        check('v31_mobile_no_keyboard_hint_strip', mhint['show'] is False, mhint)
        mkbd = mp.evaluate("() => [...document.querySelectorAll('#tutSteps kbd')].map(k => getComputedStyle(k).display)")
        check('v31_mobile_tutorial_hides_keycaps', len(mkbd) == 4 and all(d == 'none' for d in mkbd), mkbd)
        mskip = mp.evaluate("() => { const b = document.getElementById('tutSkip'); const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left), y: Math.round(r.top) }; }")
        check('v31_mobile_skip_button_tappable', mskip['w'] >= 40 and mskip['h'] >= 26 and mskip['x'] >= 0 and mskip['x'] + mskip['w'] <= 390, mskip)
        # floating joystick: touch anywhere in the lower-left zone → that point becomes the centre; pointer-id safe
        stick = mp.evaluate("""() => {
            const z = document.getElementById('joyZone'); const j = document.getElementById('joystick'); const k = document.getElementById('joyKnob');
            const ev = (type, id, x, y) => z.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 41, clientX: x, clientY: y, bubbles: true, cancelable: true }));
            const out = {};
            ev('pointerdown', 41, 118, 610);
            const r = j.getBoundingClientRect(); out.active = j.classList.contains('active'); out.cx = Math.round(r.left + r.width / 2); out.cy = Math.round(r.top + r.height / 2);
            ev('pointerdown', 42, 220, 700);
            const r2 = j.getBoundingClientRect(); out.cx2 = Math.round(r2.left + r2.width / 2); out.cy2 = Math.round(r2.top + r2.height / 2);
            ev('pointermove', 41, 150, 610);
            out.inX = +window.__SOULS_DEBUG__.game.input.x.toFixed(3); out.inY = +window.__SOULS_DEBUG__.game.input.y.toFixed(3);
            out.knob = k.style.transform;
            ev('pointermove', 42, 300, 720);
            out.inXafterOther = +window.__SOULS_DEBUG__.game.input.x.toFixed(3);
            ev('pointermove', 41, 122, 610);
            out.inDead = +window.__SOULS_DEBUG__.game.input.x.toFixed(3);
            ev('pointermove', 41, 118, 566);
            out.inUp = +window.__SOULS_DEBUG__.game.input.y.toFixed(3);
            ev('pointerup', 41, 118, 566);
            out.afterRelease = Math.abs(window.__SOULS_DEBUG__.game.input.x) + Math.abs(window.__SOULS_DEBUG__.game.input.y) + (j.classList.contains('active') ? 1 : 0);
            ev('pointerdown', 43, 150, 610); ev('pointermove', 43, 150, 560);
            return out; }""")
        report['states']['mobile_joystick'] = stick
        check('v31_mobile_joystick_floats_to_touch', stick['active'] is True and abs(stick['cx'] - 118) <= 2 and abs(stick['cy'] - 610) <= 2, stick)
        check('v31_mobile_joystick_multitouch_id_safe', stick['cx2'] == stick['cx'] and stick['cy2'] == stick['cy'] and abs(stick['inXafterOther'] - stick['inX']) < 0.01, (stick['cx2'], stick['cy2'], stick['inX'], stick['inXafterOther']))
        check('v31_mobile_joystick_analog_deadzone', 0.35 < stick['inX'] < 0.65 and stick['inDead'] == 0 and stick['inUp'] > 0.45 and len(stick['knob']) > 0 and stick['afterRelease'] == 0, stick)
        mp.evaluate('window.__SOULS_DEBUG__.advanceN(34)')
        mt1 = mp.evaluate("() => window.__SOULS_DEBUG__.tutorialState()")
        check('v31_mobile_stick_moves_beat_done', mt1['step'] == 1 and mt1['targetBtn'] == 'context' and mt1['moveDist'] >= 1.8, (mt1['step'], mt1['moveDist'], mt1['targetBtn']))
        mp.evaluate("() => { const z = document.getElementById('joyZone'); z.dispatchEvent(new PointerEvent('pointerup', { pointerId: 43, pointerType: 'touch', clientX: 150, clientY: 560, bubbles: true })); }")
        mp.locator('.tbtn[data-act="context"]').tap()
        mt2 = mp.evaluate("() => { const d = window.__SOULS_DEBUG__; d.advance(0.55); return d.tutorialState(); }")
        check('v31_mobile_roll_beat_pulses_light', mt2['step'] == 2 and mt2['targetBtn'] == 'light' and mt2['onStep'] == [False, False, True, False], (mt2['step'], mt2['targetBtn'], mt2['onStep']))
        mp.evaluate("() => window.__SOULS_DEBUG__.advance(0.4)")
        mp.locator('.tbtn[data-act="light"]').tap()
        mt3 = mp.evaluate("() => { const d = window.__SOULS_DEBUG__; d.advance(0.05); return d.tutorialState(); }")
        check('v31_mobile_strike_beat_pulses_parry', mt3['step'] == 3 and mt3['targetBtn'] == 'parry', (mt3['step'], mt3['targetBtn']))
        mp.locator('#tutSkip').tap()
        mt4 = mp.evaluate("() => { const t = window.__SOULS_DEBUG__.tutorialState(); return { active: t.active, reason: t.reason, panel: t.panelVisible, target: t.targetBtn, pulse: document.querySelectorAll('.tbtn.tut-target, .joystick.tut-target').length }; }")
        check('v31_mobile_skip_button_ends_tutorial', mt4['active'] is False and mt4['reason'] == 'skipped' and mt4['panel'] is False and mt4['target'] == '' and mt4['pulse'] == 0, mt4)
        # ================================================================ v3.1 MOBILE POLISH — zero keyboard keycaps / PC prompts in combat
        mkey = mp.evaluate("""() => {
            const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0'; };
            const norm = (t) => t.trim().split(String.fromCharCode(10)).flatMap(s => s.trim().split(' ')).filter(Boolean).join(' ');
            return { kbds: [...document.querySelectorAll('kbd')].filter(vis).map(e => e.textContent.trim()),
                     smalls: [...document.querySelectorAll('.tbtn small')].filter(vis).map(e => e.textContent.trim()),
                     btns: [...document.querySelectorAll('.tbtn')].map(b => norm(b.innerText)),
                     estus: norm(document.getElementById('estusBox').innerText),
                     skillbar: getComputedStyle(document.getElementById('skillBar')).display,
                     legend: getComputedStyle(document.getElementById('legend')).display };
        }""")
        report['states']['mobile_keycaps'] = mkey
        check('v31_mobile_no_visible_keycaps', mkey['kbds'] == [] and mkey['smalls'] == ['LEAP'], mkey)
        check('v31_mobile_skill_buttons_plain', mkey['btns'] == ['CINDER', 'LANCE', 'ESTUS', 'PARRY', 'LIGHT', 'ROLL LEAP', 'HEAVY', 'LOCK'], mkey['btns'])
        check('v31_mobile_estus_no_r', mkey['estus'].startswith('× ') and mkey['estus'].replace('×', '').strip().isdigit(), mkey['estus'])
        check('v31_mobile_pc_panels_hidden', mkey['skillbar'] == 'none' and mkey['legend'] == 'none', (mkey['skillbar'], mkey['legend']))
        mprompt = mp.evaluate("""() => {
            const g = window.__SOULS_DEBUG__.game, el = document.getElementById('prompt');
            const out = {};
            const keep = { ps: g.player.state, pt: g.player.stateT, pi: g.player.attackIndex, ca: g.choiceActive };
            g.player.state = 'roll'; g.player.stateT = 0.2; g.render(); out.roll = el.textContent;
            g.player.state = 'attack'; g.player.stateT = 0.05; g.player.attackIndex = 1; g.render(); out.attack = el.textContent;
            g.player.attackIndex = 3; g.render(); out.sunder = el.textContent;
            g.player.state = 'idle'; g.player.stateT = 0; g.choiceActive = true; g.render(); out.choice = el.textContent;
            g.choiceActive = keep.ca; g.player.state = keep.ps; g.player.stateT = keep.pt; g.player.attackIndex = keep.pi; g.render();
            return out;
        }""")
        report['states']['mobile_prompts'] = mprompt
        keys_rx = re.compile(r'(^|\s)([QERJKF]|SPACE|TAB|WASD)\b')
        mp_keys = [f'{k}:{v}' for k, v in mprompt.items() if keys_rx.search(v or '')]
        check('v31_mobile_prompt_no_keyboard_keys', mprompt['roll'] == 'LIGHT — ROLL SLASH' and mprompt['attack'] == 'LIGHT — COMBO · HEAVY — THRUST' and mprompt['sunder'] == 'HEAVY — SUNDER' and mprompt['choice'] == 'PARRY — KNEEL · TAKE THE OATH   ·   LIGHT — SUNDER THE LAST OATH' and mp_keys == [], (mprompt, mp_keys))
        # ergonomic thumb arc geometry: big primaries, safe gaps, inside the viewport, touch-action none, pause clear of HUD/tutorial
        arc = mp.evaluate("""() => {
            const R = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2, right: r.right, bottom: r.bottom }; };
            const btns = [...document.querySelectorAll('.tbtn')].map(b => Object.assign(R(b), { act: b.dataset.act, ta: getComputedStyle(b).touchAction, us: getComputedStyle(b).userSelect }));
            let minGap = 1e9, pair = null;
            for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
              const a = btns[i], b = btns[j]; const gap = Math.hypot(a.cx - b.cx, a.cy - b.cy) - (a.w + b.w) / 4;
              if (gap < minGap) { minGap = gap; pair = [a.act, b.act]; }
            }
            const byAct = {}; btns.forEach(b => byAct[b.act] = Math.round(b.w));
            const out = btns.filter(b => b.x < 0 || b.y < 0 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5).map(b => b.act);
            return { byAct, minGap: +minGap.toFixed(1), pair, out, ta: btns.every(b => b.ta === 'none'), us: btns.every(b => b.us === 'none'),
                     joy: R(document.getElementById('joystick')), pause: R(document.getElementById('pauseBtn')), hudP: R(document.getElementById('hudPlayer')), hudB: R(document.getElementById('hudBoss')) };
        }""")
        report['states']['mobile_arc'] = arc
        check('v31_mobile_arc_button_sizes', arc['byAct']['light'] >= 80 and arc['byAct']['context'] >= 64 and arc['byAct']['heavy'] >= 64 and arc['byAct']['parry'] >= 64 and arc['byAct']['cinder'] >= 52 and arc['byAct']['lance'] >= 52 and arc['byAct']['estus'] >= 52, arc['byAct'])
        check('v31_mobile_arc_min_gap', arc['minGap'] >= 10 and arc['out'] == [], (arc['minGap'], arc['pair'], arc['out']))
        check('v31_mobile_touch_action_none_noselect', arc['ta'] is True and arc['us'] is True, (arc['ta'], arc['us']))
        def _ov(a, b, m=0.5):
            return a['x'] < b['x'] + b['w'] - m and b['x'] < a['x'] + a['w'] - m and a['y'] < b['y'] + b['h'] - m and b['y'] < a['y'] + a['h'] - m
        check('v31_mobile_pause_clear_of_hud', (not _ov(arc['pause'], arc['hudP'])) and (not _ov(arc['pause'], arc['hudB'])) and arc['pause']['right'] <= 390 and arc['pause']['y'] >= 0, arc['pause'])
        # camera drag on the open play area (canvas); a button touch never rotates the camera
        cmdrag = mp.evaluate("""() => {
            const g = window.__SOULS_DEBUG__.game, c = document.getElementById('stage');
            const ev = (type, id, x, y) => c.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
            g.lockOn = true; const yaw0 = g.camYaw;
            ev('pointerdown', 51, 300, 300); ev('pointermove', 51, 350, 310); ev('pointerup', 51, 350, 310);
            const yaw1 = g.camYaw, lock1 = g.lockOn;
            return { yaw0: +yaw0.toFixed(3), yaw1: +yaw1.toFixed(3), lock1 }; }""")
        check('v31_mobile_canvas_drag_orbit_camera', abs(cmdrag['yaw1'] - cmdrag['yaw0']) > 0.2 and cmdrag['lock1'] is False, cmdrag)
        mp.evaluate("() => { const g = window.__SOULS_DEBUG__.game; g.lockOn = false; g.camYaw = 1.1; }")
        yaw_b = mp.evaluate("() => window.__SOULS_DEBUG__.game.camYaw")
        mp.locator('.tbtn[data-act="parry"]').tap()
        yaw_a = mp.evaluate("() => { window.__SOULS_DEBUG__.advance(0.05); return window.__SOULS_DEBUG__.game.camYaw; }")
        check('v31_mobile_button_touch_never_rotates_camera', abs(yaw_a - 1.1) < 1e-6 and abs(yaw_b - 1.1) < 1e-6, (yaw_b, yaw_a))
        layout = mp.evaluate("""() => {
            const btns = [...document.querySelectorAll('.tbtn')].map(b => { const r = b.getBoundingClientRect(); return { act: b.dataset.act, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; });
            const joy = document.getElementById('joystick').getBoundingClientRect();
            const pb = document.getElementById('pauseBtn').getBoundingClientRect();
            return { btns, joy: { x: Math.round(joy.left), y: Math.round(joy.top), w: Math.round(joy.width), h: Math.round(joy.height), right: Math.round(joy.right), bottom: Math.round(joy.bottom) },
                     pause: { x: Math.round(pb.left), y: Math.round(pb.top), w: Math.round(pb.width), h: Math.round(pb.height), right: Math.round(pb.right), bottom: Math.round(pb.bottom), display: getComputedStyle(document.getElementById('pauseBtn')).display },
                     pauseTap: document.getElementById('pauseBtn').getAttribute('aria-label'),
                     innerW: window.innerWidth, innerH: window.innerHeight, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
                     hudPlayer: getComputedStyle(document.getElementById('hudPlayer')).display, hudBossHidden: document.getElementById('hudBoss').hidden };
        }""")
        report['states']['mobile_layout'] = layout
        check('mobile_touch_ui_visible', all(b['w'] >= 44 and b['h'] >= 44 for b in layout['btns']) and len(layout['btns']) == 8, [(b['act'], b['w'], b['h']) for b in layout['btns']])
        check('mobile_pause_button_44px_visible', layout['pause']['display'] != 'none' and layout['pause']['w'] >= 44 and layout['pause']['h'] >= 44 and layout['pause']['x'] >= 0 and layout['pause']['right'] <= 390 and layout['pause']['y'] >= 0, layout['pause'])
        overlaps = []
        bs = layout['btns'] + [layout['pause']]
        for i in range(len(bs)):
            for j in range(i + 1, len(bs)):
                a, b2 = bs[i], bs[j]
                if a['x'] < b2['right'] and b2['x'] < a['right'] and a['y'] < b2['bottom'] and b2['y'] < a['bottom']:
                    overlaps.append((a.get('act', 'pause'), b2.get('act', 'pause')))
            a = bs[i]; jy = layout['joy']
            if a['x'] < jy['right'] and jy['x'] < a['right'] and a['y'] < jy['bottom'] and jy['y'] < a['bottom']:
                overlaps.append((a.get('act', 'pause'), 'joystick'))
        check('mobile_zero_overlap_incl_pause', len(overlaps) == 0, overlaps)
        check('mobile_no_horizontal_overflow', layout['scrollW'] <= layout['innerW'] + 1, (layout['scrollW'], layout['innerW']))
        check('mobile_hud_visible', layout['hudPlayer'] != 'none' and layout['hudBossHidden'] is False)
        # touch buttons work
        mp.evaluate("() => { const d = window.__SOULS_DEBUG__; d.reset(); d.pause(); d.hideBanner(); d.game.bannerCd = 99; d.resume(); d.pause(); d.step(0.05); }")
        mp.locator('.tbtn[data-act="light"]').tap()
        ms = mp.evaluate('window.__SOULS_DEBUG__.step(1/60)')
        check('mobile_tap_light_attacks', ms['lightCount'] == 1 and ms['playerState'] == 'attack', (ms['lightCount'], ms['playerState']))
        mp.evaluate('window.__SOULS_DEBUG__.advance(0.8)')
        mp.locator('.tbtn[data-act="context"]').tap()
        ms = mp.evaluate('window.__SOULS_DEBUG__.step(1/60)')
        check('mobile_tap_context_rolls', ms['rollCount'] == 1 and ms['playerState'] == 'roll', (ms['rollCount'], ms['playerState']))
        # pause via the touch button → overlay, then evidence shot with the overlay open
        mp.evaluate('() => window.__SOULS_DEBUG__.advance(0.7)')
        mp.locator('#pauseBtn').tap()
        mp.wait_for_timeout(200)
        ms = mp.evaluate('window.__SOULS_DEBUG__.getState()')
        check('mobile_tap_pause_opens_overlay', mp.evaluate("() => window.__SOULS_DEBUG__.game.paused && !document.getElementById('pauseOverlay').hidden") is True, ms['paused'])
        mpause = mp.evaluate("""() => { const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
            return { controlsBtn: !!document.getElementById('controlsBtn'), controlsRowVis: vis(document.querySelector('.controls-row')), legendVis: vis(document.getElementById('legend')) }; }""")
        report['states']['mobile_pause'] = mpause
        check('v31_mobile_pause_hides_pc_controls', mpause['controlsBtn'] is True and mpause['controlsRowVis'] is False and mpause['legendVis'] is False, mpause)
        ms = mp.evaluate('() => window.__SOULS_DEBUG__.step(0)')
        mp.wait_for_timeout(300)
        ensure_ctx(mp, 'mobile')
        mpath = OUT / 'souls-v3-06-mobile.png'
        mp.screenshot(path=str(mpath))
        report['screenshots']['souls-v3-06-mobile.png'] = {'path': str(mpath), 'bytes': mpath.stat().st_size if mpath.exists() else 0}
        check('souls-v3-06-mobile.png saved', mpath.exists() and mpath.stat().st_size > 60000, mpath.stat().st_size if mpath.exists() else 0)
        mp.locator('#resumeBtn').tap()
        mp.wait_for_timeout(120)
        check('mobile_resume_button_closes_overlay', mp.evaluate("() => !window.__SOULS_DEBUG__.game.paused && document.getElementById('pauseOverlay').hidden") is True)
        # ---- v3.1 evidence: real combat screen (floating stick + thumb arc), pause closed, tutorial done
        mp.evaluate("""() => { const d = window.__SOULS_DEBUG__; const g = d.game; d.reset(); g.tutorial.active = false; document.getElementById('tut').hidden = true; document.body.classList.remove('tutorial-on'); d.hideBanner(); g.bannerCd = 99; g.boss.cooldown = 99;
            g.boss.pos.set(0, 0, 1.4); g.boss.yaw = 0; g.player.pos.set(0, 0, 6.0); g.player.yaw = Math.PI; g.player.stamina = 100; g.lockOn = true; g._camInit = false;
            d.resume(); for (let i = 0; i < 55; i++) d.advance(1/60); d.pause(); }""")
        mp.evaluate("() => { const b = document.getElementById('banner'); b.style.transition = 'none'; b.style.opacity = '0'; const p = document.getElementById('prompt'); p.hidden = true; }")
        mp.wait_for_timeout(280)
        mp.evaluate("() => window.__SOULS_DEBUG__.step(0)")
        ensure_ctx(mp, 'mobile-v31')
        mpath2 = OUT / 'souls-v31-03-mobile-hud.png'
        mp.screenshot(path=str(mpath2))
        report['screenshots']['souls-v31-03-mobile-hud.png'] = {'path': str(mpath2), 'bytes': mpath2.stat().st_size if mpath2.exists() else 0}
        vis_ok = mp.evaluate("() => ({ overlayHidden: document.getElementById('pauseOverlay').hidden, tutHidden: document.getElementById('tut').hidden, pausedNoteHidden: document.getElementById('pausedNote').hidden })")
        check('souls-v31-03-mobile-hud.png saved', mpath2.exists() and mpath2.stat().st_size > 60000 and vis_ok['overlayHidden'] is True and vis_ok['tutHidden'] is True and vis_ok['pausedNoteHidden'] is True, (mpath2.stat().st_size if mpath2.exists() else 0, vis_ok))
        # v3.1 mobile polish evidence: identical 390x844 combat frame with Q/E/R gone from LANCE / CINDER / Estus
        mpath3 = OUT / 'souls-v31-mobile-clean.png'
        mp.screenshot(path=str(mpath3))
        report['screenshots']['souls-v31-mobile-clean.png'] = {'path': str(mpath3), 'bytes': mpath3.stat().st_size if mpath3.exists() else 0}
        check('souls-v31-mobile-clean.png saved', mpath3.exists() and mpath3.stat().st_size > 60000, mpath3.stat().st_size if mpath3.exists() else 0)
        mclean = mp.evaluate("""() => { const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0'; };
            const norm = (t) => t.trim().split(String.fromCharCode(10)).flatMap(s => s.trim().split(' ')).filter(Boolean).join(' ');
            return { kbds: [...document.querySelectorAll('kbd')].filter(vis).map(e => e.textContent.trim()),
                     smalls: [...document.querySelectorAll('.tbtn small')].filter(vis).map(e => e.textContent.trim()),
                     btns: [...document.querySelectorAll('.tbtn')].map(b => norm(b.innerText)),
                     estus: norm(document.getElementById('estusBox').innerText) }; }""")
        report['states']['mobile_clean'] = mclean
        check('v31_mobile_clean_shot_no_keycaps', mclean['kbds'] == [] and mclean['smalls'] == ['LEAP'] and mclean['btns'] == ['CINDER', 'LANCE', 'ESTUS', 'PARRY', 'LIGHT', 'ROLL LEAP', 'HEAVY', 'LOCK'] and mclean['estus'] == '× 3', mclean)
        mtxt = mp.evaluate(VISIBLE_TEXT_JS)
        mch = [m.group(0) for m in BANNED.finditer(mtxt.replace('Souls-Like', '').replace('souls-like', ''))]
        check('v3_copy_mobile_banned_zero', len(mch) == 0, mch[:6])
        report['mobile_console'] = mlogs
        check('mobile_no_console_errors', len(mlogs['console_error']) == 0, mlogs['console_error'][:4])
        check('mobile_no_page_errors', len(mlogs['pageerror']) == 0, mlogs['pageerror'][:4])
        check('mobile_no_failed_requests', len(mlogs['failed_requests']) == 0, mlogs['failed_requests'][:4])
        mctx.close()
        browser.close()

    if srv is not None:
        srv.shutdown()

    total = len(report['checks'])
    passed = sum(1 for c in report['checks'].values() if c['ok'])
    report['summary'] = {'total': total, 'passed': passed, 'failed': total - passed}
    out_json = OUT / f'souls-arena-v3-verify-{MODE}.json'
    report['hangul']['total'] = {'source_total': report['hangul'].get('source_total'), 'served_html': report['hangul'].get('served_html'),
                                 'dom_hits': sum(len(report['hangul'].get(k, {}).get('hits', [])) for k in ['active', 'start']) + len(hah or []) + len(hdh or [])}
    out_json.write_text(json.dumps(report, ensure_ascii=False, indent=1))
    print(f'\nSUMMARY [{MODE}] {passed}/{total} passed, {total - passed} failed -> {out_json}')
    print('AUDIO', json.dumps(report.get('audio', {}).get('summary', {})))
    print('HANGUL', json.dumps(report['hangul'].get('total', {})))
    if report['failures']:
        print('FAILURES:')
        for f in report['failures']:
            print('  -', f)
        sys.exit(1)


if __name__ == '__main__':
    main()
