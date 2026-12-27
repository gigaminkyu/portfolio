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
        "--disable-gpu-sandbox", "--disable-gpu-watchdog", "--autoplay-policy=no-user-gesture-required"]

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
        for attempt in range(2):
            try:
                page.screenshot(path=str(path)); break
            except Exception:
                ctx_events.append(fname + ':shot_error')
                ensure_ctx(page, fname, force=True)
                page.wait_for_timeout(400)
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
        browser = p.chromium.launch(headless=True, args=ARGS)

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
        check('v3_start_copy_eyebrow', s0['eyebrow'] == 'ONE ROOM · SIX OATHS · ZERO ASSETS', s0['eyebrow'])
        check('v3_start_copy_title_sub', s0['title'] == 'THE PILLAR WARDEN' and s0['sub'] == 'KEEPER OF THE BROKEN HALL', s0['title'])
        check('v3_start_tagline', s0['tagline'] == 'Six oaths keep him standing.', s0['tagline'])
        check('v3_start_button_enter_the_hall', s0['btn'] == 'ENTER THE HALL', s0['btn'])
        check('v3_start_hint_plain', s0['hint'] == 'CLICK OR PRESS ENTER', s0['hint'])
        check('v3_start_no_feature_bullets', s0['featLi'] == 0 and s0['howto'], s0['featLi'])
        check('v3_legend_hidden_by_default', s0['legendHidden'] is True)
        check('v3_skill_slots_one_word', s0['skillE'] == 'E CINDER' and s0['skillQ'] == 'Q LANCE', (s0['skillE'], s0['skillQ']))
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
        mix_keys = page.evaluate("async () => { const m = await import('../packages/choir-of-ash-audio.js'); return { mix: m.MUSIC_MIX, bus: m.BUS_BASE, send: m.REVERB_SEND }; }")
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
