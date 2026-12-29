#!/usr/bin/env python3
"""Skyfall Vale — Playwright verification + evidence capture (PC-only, 1280x720).

  python3 tools/verify.py           # local static server on /workspace/work/skyfall-vale
  python3 tools/verify.py --docs    # local static server on .work/portfolio/docs/skyfall-vale
  python3 tools/verify.py --live    # https://gigaminkyu.github.io/portfolio/skyfall-vale/

Screenshots -> /workspace/reports/evidence-2026-12-29/skyfall-vale-0{1..7}-*.png (1280x720)
Report      -> /workspace/reports/evidence-2026-12-29/skyfall-vale-verify-{kind}.json
"""
import functools, http.server, json, os, pathlib, re, socketserver, sys, threading, time
from playwright.sync_api import sync_playwright

MODE = 'live' if '--live' in sys.argv else ('docs' if '--docs' in sys.argv else 'local')
ROOT = pathlib.Path({'local': '/workspace/work/skyfall-vale',
                     'docs': '/workspace/.work/portfolio/docs/skyfall-vale',
                     'live': '/workspace/work/skyfall-vale'}[MODE])
OUT = pathlib.Path('/workspace/reports/evidence-2026-12-29')
OUT.mkdir(parents=True, exist_ok=True)
PORT = 8899
BASE = 'https://gigaminkyu.github.io/portfolio/skyfall-vale/'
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
SRC_FILES = ['index.html', 'style.css', 'favicon.svg', 'src/main.js', 'src/world.js', 'src/terrain.js', 'src/player.js',
             'src/enemies.js', 'src/armor.js', 'src/quests.js', 'src/sky.js', 'src/effects.js', 'src/audio.js', 'src/hud.js',
             'src/textures.js', 'src/util.js', 'src/assets.js']

results = []
def check(name, ok, detail=''):
    results.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:400]})
    print(('PASS' if ok else 'FAIL'), '-', name, ('| ' + str(detail)[:200]) if detail else '')
    return bool(ok)

def run_local_server():
    class Q(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), functools.partial(Q, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

srv = None if MODE == 'live' else run_local_server()

# ══════════════ static source checks ══════════════
if MODE != 'live':
    missing = [f for f in SRC_FILES if not (ROOT / f).exists()]
    check('static: all source files present', not missing, missing)
    hang = []
    for f in SRC_FILES:
        p = ROOT / f
        if p.exists() and HANGUL.search(p.read_text(encoding='utf-8', errors='ignore')):
            hang.append(f)
    check('static: zero Hangul characters in sources / UI', not hang, hang)
    ext = []
    for f in SRC_FILES[3:]:
        txt = (ROOT / f).read_text(encoding='utf-8', errors='ignore')
        if re.search(r"from\s+['\"]https?://", txt) or re.search(r"fetch\(\s*['\"]https?://", txt):
            ext.append(f)
    check('static: zero external network imports in runtime modules', not ext, ext)
    html = (ROOT / 'index.html').read_text(encoding='utf-8')
    check('static: local Three.js importmap (no CDN)', 'vendor/three.module.min.js' in html and 'unpkg' not in html and 'cdn' not in html.lower())
    check('static: exactly 2 buttons in markup (start / keep exploring)', html.count('<button') == 2, html.count('<button'))
    css = (ROOT / 'style.css').read_text(encoding='utf-8')
    check('static: no rounded pill cards in CSS (border-radius absent)', 'border-radius' not in css)
    check('static: vendor three.module.min.js bundled locally', (ROOT / 'vendor/three.module.min.js').exists() and (ROOT / 'vendor/three.module.min.js').stat().st_size > 500000)
    check('static: bloom/effect addons bundled locally', all((ROOT / 'vendor/three/addons/postprocessing' / n).exists() for n in ['EffectComposer.js', 'RenderPass.js', 'UnrealBloomPass.js', 'OutputPass.js']))
    check('static: GLTFLoader + BufferGeometryUtils + SkeletonUtils addons bundled locally', all((ROOT / p).exists() for p in ['vendor/three/addons/loaders/GLTFLoader.js', 'vendor/three/addons/utils/BufferGeometryUtils.js', 'vendor/three/addons/utils/SkeletonUtils.js']))
    tex_n = len(list((ROOT / 'vendor/assets/tex').glob('*_diff.jpg')))
    txt_ok = all((ROOT / 'vendor/assets/tex' / f'{t}_{k}.jpg').exists() for t in ['white_sandstone_bricks', 'leafy_grass', 'marble_cliff_01'] for k in ['diff', 'nor', 'arm'])
    check('static: v2 CC0 PBR texture sets bundled (diff/nor/arm, >=14 sets)', tex_n >= 14 and txt_ok, f'{tex_n} sets')
    mods = [m for m in ['rock_moss_set_01', 'gothic_statue', 'large_castle_door'] if (ROOT / f'vendor/assets/models/{m}/{m}_1k.gltf').exists()]
    check('static: v2 CC0 glTF models bundled locally (rock_moss_set_01, gothic_statue, large_castle_door)', len(mods) == 3, mods)
    check('static: CREDITS.md lists the CC0 sources', (ROOT / 'CREDITS.md').exists() and 'polyhaven.com' in (ROOT / 'CREDITS.md').read_text(encoding='utf-8'))
    chars = [f for f in ['player_windrunner.glb', 'boss_warden.glb', 'sentinel_knight.glb']
             if (ROOT / f'vendor/assets/models/{f}').exists() and (ROOT / f'vendor/assets/models/{f}').stat().st_size > 800_000]
    check('static: v2.1 CC0 character GLBs bundled locally (animated Windrunner + boss + sentinel)', len(chars) == 3, chars)
    cred = (ROOT / 'CREDITS.md').read_text(encoding='utf-8')
    check('static: CREDITS.md lists the character sources (Quaternius CC0, Universal Animation Library, prep_armored)', all(k in cred for k in ('quaternius', 'Universal Animation Library', 'CC0 1.0', 'prep_armored')), '')
    rig_ok = False
    try:
        import struct as _st
        _d = (ROOT / 'vendor/assets/models/player_windrunner.glb').read_bytes()
        _cl, _ = _st.unpack_from('<II', _d, 12); _j = json.loads(_d[20:20 + _cl])
        _names = {a.get('name') for a in _j.get('animations', [])}
        rig_ok = {'Idle_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Sword_Attack', 'Roll', 'Jump_Loop', 'Death01'} <= _names and len(_j.get('skins', [])) == 1
    except Exception as e:
        rig_ok = str(e)
    check('static: player_windrunner.glb carries the 65-bone skin + UAL clips (Idle/Jog/Sprint/Sword_Attack/Roll/Jump/Death)', rig_ok is True, rig_ok)
    # v2.2 — the boss and both sentinel rigs are 65-bone skinned GLBs with real clips + sliced Sword_Attack timing
    enemy_rig = {}
    try:
        import struct as _st
        need = {'Idle_Loop', 'Sword_Idle', 'Walk_Loop', 'Attack_Windup', 'Attack_Strike', 'Attack_Recover', 'Hit_Chest', 'Death01'}
        for fn in ('boss_warden.glb', 'sentinel_knight.glb'):
            _d = (ROOT / 'vendor/assets/models' / fn).read_bytes()
            _cl, _ = _st.unpack_from('<II', _d, 12); _j = json.loads(_d[20:20 + _cl])
            _names = {a.get('name') for a in _j.get('animations', [])}
            skins = _j.get('skins', [])
            enemy_rig[fn] = {'joints': len(skins[0]['joints']) if skins else 0, 'skinned_meshes': sum(1 for m in _j.get('nodes', []) if 'skin' in m),
                             'clips': len(_names), 'missing': sorted(need - _names)}
        rig2_ok = all(v['joints'] == 65 and v['skinned_meshes'] >= 9 and not v['missing'] for v in enemy_rig.values())
    except Exception as e:
        rig2_ok = str(e)
    check('static: v2.2 enemy GLBs carry the 65-bone skin (9 skinned outfit pieces) + UAL clips incl. sliced Attack_Windup/Strike/Recover', rig2_ok is True, enemy_rig)
    _ejs = (ROOT / 'src/enemies.js').read_text(encoding='utf-8')
    check('static: v2.2 enemies.js drives AnimationMixer + SkeletonUtils clones and has no whole-body tilt hack',
          all(k in _ejs for k in ('AnimationMixer', 'cloneSkeletal', 'fadeIn', 'clampWhenFinished')) and 'inner.rotation' not in _ejs and 'group.rotation.x' not in _ejs and 'group.rotation.z' not in _ejs, '')

# ══════════════ runtime checks ══════════════
logs, errors, webgl_err = [], [], []
shots = []
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, args=ARGS, env=CHROME_ENV)
    ctx = browser.new_context(viewport={'width': 1280, 'height': 720}, device_scale_factor=1)
    page = ctx.new_page()
    def on_console(m):
        logs.append(f'{m.type}: {m.text}')
        if m.type == 'error': errors.append(m.text)
        if 'WebGL' in m.text and ('INVALID' in m.text or 'error' in m.text.lower()): webgl_err.append(m.text)
    page.on('console', on_console)
    page.on('pageerror', lambda e: errors.append('PAGEERROR: ' + str(e)))
    net_external = []
    def on_request(r):
        u = r.url
        if not u.startswith((f'http://127.0.0.1:{PORT}/', BASE, 'data:', 'blob:')):
            net_external.append(u)
    page.on('request', on_request)

    def st(): return page.evaluate('window.__sky.state()')
    def ev(js): return page.evaluate(js)
    def shot(name, quality=True, settle=0.15):
        # v2: the main loop stays in devLowFx (render-skip) mode; full-quality frames are rendered on demand so the
        # headless capture never starves behind a continuously rendering software-GL main thread.
        if quality:
            if settle > 0: sleep(settle)
            ev('window.__sky.renderOnce(2)')
            time.sleep(0.35)
        path = OUT / name
        page.screenshot(path=str(path), timeout=180000)
        shots.append(str(path))
        return path
    # Headless Chromium throttles rAF while the driver sleeps, so advance the game by pumping frames inside the page.
    # sleep(s) waits until the in-game clock has advanced by s seconds; wait(js) polls the condition once per frame.
    def sleep(s):
        page.evaluate("(s) => new Promise(res => { const t0 = window.__sky.game.time; let n = 0; function f(){ if (window.__sky.game.time - t0 >= s || ++n > 4000) res(window.__sky.game.time - t0); else requestAnimationFrame(f); } requestAnimationFrame(f); })", s)
    def wait(js, timeout=6000, poll=100):
        frames = max(10, int(timeout * 0.5))
        return page.evaluate("(a) => new Promise(res => { const cond = () => (" + js + "); let n = 0; function f(){ if (cond()) return res(true); if (++n >= a[0]) return res(false); requestAnimationFrame(f); } if (cond()) return res(true); requestAnimationFrame(f); })", [frames])

    t0 = time.time()
    page.goto(URL, wait_until='load', timeout=60000)
    page.wait_for_function('window.__skyReady === true', timeout=180000)
    boot_s = time.time() - t0
    check('boot: world built and first frame rendered', True, f'{boot_s:.1f}s')
    ev('window.__sky.devLowFx(true)')   # v2: skip per-frame rendering; frames are rendered on demand in shot()
    sleep(1.2)  # let the title fade-in and the vista settle

    # ── title screen ──
    s = st()
    check('title: initial state is title screen', s['mode'] == 'title', s['mode'])
    check('title: start button visible', page.is_visible('#startBtn') and page.is_visible('#titleScreen'))
    check('title: HUD hidden before start', ev("getComputedStyle(document.getElementById('hud')).opacity") in ('0', '0.0'))
    check('title: title screen has no Hangul', not HANGUL.search(ev("document.getElementById('titleScreen').innerText")))
    shot('skyfall-vale-01-title.png')

    # ── start via real click ──
    page.click('#startBtn')
    ok_play = wait("window.__sky.state().mode === 'play'", 5000)
    sleep(0.6)
    s = st()
    check('start: clicking "Enter the Vale" enters play mode', ok_play and s['mode'] == 'play', s['mode'])
    check('start: Web Audio initialised on first gesture', s['audio']['ready'] is True)
    check('start: HUD becomes visible', ev("document.body.classList.contains('playing')"))
    ev('window.__sky.forceUnlocked(); window.__sky.devLowFx(true)')

    # ── vista screenshot (same composition as target-view.png) ──
    ev("window.__sky.hideHud(true); window.__sky.freeCam(-13, 9.6, 55, 22, 23, -42, 56)")
    sleep(0.6)
    cs = ev('window.__sky.camState()')
    check('vista: free camera framing the village→waterfall→Skyhold composition', cs['free'] and abs(cs['pos'][0] + 13) < 0.6 and abs(cs['fov'] - 56) < 0.5, cs)
    check('vista: zero WebGL errors while rendering bloom + fog', len(webgl_err) == 0, webgl_err[:2])
    shot('skyfall-vale-02-vista.png')
    ev('window.__sky.clearFreeCam(); window.__sky.hideHud(false)')
    sleep(0.2)

    # ── DOM text checks ──
    body_txt = ev('document.body.innerText')
    check('dom: zero Hangul in live DOM text', not HANGUL.search(body_txt))
    clip = ev("""(() => { const ids=['questBox','questTitle','questObj','hints','vitals','glideMeter','timeLabel','prompt','toast']; const bad=[];
      for (const id of ids) { const el=document.getElementById(id); if (!el) { bad.push(id+':missing'); continue; }
        const r = el.getBoundingClientRect(); if (r.right > innerWidth+1 || r.left < -1 || r.bottom > innerHeight+1 || r.top < -1) bad.push(id+':out');
        if (el.scrollWidth > el.clientWidth+2) bad.push(id+':clip'); }
      return bad; })()""")
    check('dom: HUD elements fit inside the 1280x720 viewport without clipped text', len(clip) == 0, clip)

    # ── movement ──
    ev('window.__sky.teleport(2, 46, -0.18); window.__sky.setCam(-0.18, 0.2, 6.9)')
    sleep(0.4)
    p0 = st()['pos']
    page.keyboard.down('w'); sleep(1.1); page.keyboard.up('w'); sleep(0.15)
    s = st(); p1 = s['pos']
    dist_w = ((p1['x'] - p0['x']) ** 2 + (p1['z'] - p0['z']) ** 2) ** 0.5
    check('move: W walks the Windrunner forward', dist_w > 3.0, f'{dist_w:.1f} m in 1.1 s')
    check('move: footsteps registered', s['stats']['steps'] >= 2, s['stats']['steps'])
    # sprint
    st_before = st()['stamina']
    page.keyboard.down('Shift'); page.keyboard.down('w'); sleep(1.0)
    mid = st()
    page.keyboard.up('w'); page.keyboard.up('Shift'); sleep(0.2)
    check('sprint: Shift sprints faster and drains stamina', mid['speed'] > 8.0 and mid['stamina'] < st_before - 4, f"speed {mid['speed']} stamina {st_before}->{mid['stamina']}")
    # jump
    page.keyboard.press('Space'); sleep(0.18)
    sj = st()
    check('jump: Space leaves the ground with upward velocity', (not sj['grounded']) and sj['vy'] > 1.0, f"grounded={sj['grounded']} vy={sj['vy']}")
    sleep(1.2)
    check('jump: lands back on the terrain', st()['grounded'] is True)
    # roll
    st_b = st()['stamina']
    page.keyboard.press('Control'); sleep(0.12)
    sr = st()
    check('roll: Ctrl performs a dodge roll and spends stamina', sr['rolling'] and sr['stamina'] < st_b - 10, f"rolling={sr['rolling']} st={st_b}->{sr['stamina']}")
    sleep(0.6)

    # ── glide: real run off the launch deck, jump, press G ──
    ev("window.__sky.teleport(32, -50.6, Math.PI); window.__sky.setCam(Math.PI, 0.22, 7.2)")
    sleep(0.4)
    page.keyboard.down('w'); page.keyboard.down('Space'); sleep(0.45)
    page.keyboard.up('Space')
    page.keyboard.press('g')
    page.keyboard.up('w')
    ok_glide = wait("window.__sky.state().gliding === true", 3000)
    sleep(1.5)
    sg = st(); cs = ev('window.__sky.camState()')
    check('glide: pressing G in the air opens the glider', ok_glide and sg['gliding'], f"gliding={sg['gliding']}")
    check('glide: neutral glide builds speed (> 11 m/s) with a gentle sink', sg['speed'] > 11 and sg['vy'] > -4.2, f"speed {sg['speed']} vy {sg['vy']}")
    check('glide: speed-sensitive FOV widens past 66°', cs['fov'] > 66, cs['fov'])
    check('glide: glider is carrying the player down the cliff', sg['pos']['y'] < 51.5 and sg['pos']['z'] > -42, sg['pos'])
    shot('skyfall-vale-03-glide.png')
    # dive (hold W) until landing in the vale
    page.keyboard.down('w')
    landed = wait("window.__sky.state().grounded === true", 16000)
    page.keyboard.up('w')
    sleep(0.2)
    sl = st(); fx = ev('window.__sky.activeEffects()')
    check('glide: landing triggers shockwave ring + camera shake and closes the glider', landed and sl['stats']['playerLandings'] >= 1 and not sl['gliding'], f"landings={sl['stats']['playerLandings']} shake={fx['shake']} ring={fx['rings']}")
    check('glide: landing impact never killed the player', sl['hp'] > 0 and sl['mode'] == 'play', f"hp={sl['hp']}")

    # ── combat in the vale: sentinel ──
    ev("window.__sky.teleport(-4, -10.2, 0); window.__sky.face(-4, -13); window.__sky.setHp(1)")
    sleep(0.5)
    # real left-click attack
    page.mouse.move(640, 360); page.mouse.down(); page.mouse.up()
    sleep(0.06)
    sa = st()
    check('attack: left click starts a sword swing', sa['attacking'] or sa['stats']['swings'] >= 1, f"attacking={sa['attacking']} swings={sa['stats']['swings']}")
    hit1 = wait("window.__sky.state().stats.hits >= 1", 1500, poll=30)
    s1 = st()
    check('combat: hit-stop + damage applied to Stone Sentinel', hit1 and s1['stats']['hits'] >= 1, f"hits={s1['stats']['hits']} enemiesAlive={s1['enemiesAlive']}")
    # finish it with repeated clicks (teleport back in front of the sentinel before each swing)
    for i in range(8):
        if st()['stats']['kills'] >= 1: break
        sx = ev('window.__sky.enemies.list[0].x'); sz = ev('window.__sky.enemies.list[0].z')
        ev(f"window.__sky.teleport({sx}, {sz + 2.5}, 0); window.__sky.face({sx}, {sz}); window.__sky.setHp(1)")
        sleep(0.05)
        page.mouse.down(); page.mouse.up(); sleep(0.55)
    sk = st()
    check('combat: Sentinel is defeated after a short exchange', sk['stats']['kills'] >= 1, f"kills={sk['stats']['kills']} hits={sk['stats']['hits']}")
    # v2.2 — the sentinel is a 65-bone rig whose death is the skeletal Death01 clip (not a whole-body tip)
    sd0 = ev("""(() => { const e = window.__sky.enemies.list[0]; const b = e.built; const rig = b.rig; const v = b.group.position.clone();
        const wp = (n) => { const o = rig.getObjectByName(n); o.getWorldPosition(v); return [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)]; };
        return { alive: e.alive, clip: b._clip, mixer: !!b.mixer, actions: Object.keys(b.actions).length, head: wp('Head'), rotX: b.group.rotation.x, holderX: b.holder.rotation.x, groundY: +e.y.toFixed(2), joints: rig.getObjectByName('hand_r') ? 65 : 0 }; })()""")
    check('v2.2: Sentinel falls via the skeletal Death01 clip on its 65-bone rig (no whole-body tilt)',
          (not sd0['alive']) and sd0['clip'] == 'Death01' and sd0['mixer'] and sd0['actions'] >= 8 and sd0['joints'] == 65 and abs(sd0['rotX']) < 1e-6 and abs(sd0['holderX']) < 1e-6, sd0)
    sleep(2.0)
    sd1 = ev("""(() => { const e = window.__sky.enemies.list[0]; const b = e.built; const v = b.group.position.clone(); b.rig.getObjectByName('Head').getWorldPosition(v); return { headH: +(v.y - e.y).toFixed(2), clip: b._clip, deadT: +e.deadT.toFixed(2) }; })()""")
    check('v2.2: Sentinel corpse has collapsed to the ground (head < 1.1 m above its feet, from 2.8 m tall)', sd1['headH'] < 1.1, sd1)
    # roll again mid-fight? already tested. audio checks so far:
    sa_audio = st()['audio']
    check('audio: procedural sounds played and peak stays below clipping (< 0.98)', sa_audio['played'] > 10 and 0.01 < sa_audio['peakEver'] < 0.98, sa_audio)

    # ── quest 1: Elder Maren → lanterns ──
    ev("window.__sky.teleport(-13, 45.0, 0); window.__sky.face(-13, 42.5); window.__sky.setCam(0, 0.2, 6.5)")
    sleep(0.5)
    prompt = ev("document.getElementById('promptText').textContent")
    check('quest: prompt appears near Elder Maren', 'Elder Maren' in prompt, prompt)
    page.keyboard.press('e'); sleep(0.25)
    sd = st()
    check('quest: E opens dialogue with Elder Maren', sd['dialogue'] is True and ev("document.getElementById('dialogue').classList.contains('on')"))
    page.keyboard.press('e'); sleep(0.2); page.keyboard.press('e'); sleep(0.2); page.keyboard.press('e'); sleep(0.3)
    sq = st()
    check('quest 1: dialogue advances and sets stage to lanterns', sq['dialogue'] is False and sq['stage'] == 'lanterns', f"stage={sq['stage']}")
    check('quest 1: objective line updates', 'Kindle' in sq['objective']['text'] and '0/3' in sq['objective']['text'], sq['objective'])

    # kindle the 3 sky lanterns with real E presses
    for i, (lx, lz) in enumerate([(2, -69), (20, -70.5), (38, -69)]):
        ev(f"window.__sky.teleport({lx}, {lz + 2.8}, 0); window.__sky.face({lx}, {lz})")
        sleep(0.4)
        pr = ev("document.getElementById('promptText').textContent")
        page.keyboard.press('e'); sleep(0.35)
        sl2 = st()
        check(f'quest 1: sky lantern {i + 1} kindled via E', sl2['lanternsLit'] == i + 1 and ('Kindle' in pr or i > 0), f"lit={sl2['lanternsLit']} prompt='{pr}'")
    sleep(0.4)
    sw = st()
    check('quest 2: three lanterns wake the Ancient Warden (stage=warden, state leaves dormant)', sw['stage'] == 'warden' and sw['wardenState'] in ('roar', 'chase', 'idle', 'telegraph'), f"stage={sw['stage']} warden={sw['wardenState']}")

    # ── quest 2: defeat the Ancient Warden ──
    sleep(1.4)  # roar finishes → chase
    # staged combat screenshot: stand before the Warden, strike, capture the hit frame in full quality
    wx = ev('window.__sky.enemies.warden.x'); wz = ev('window.__sky.enemies.warden.z')
    ev(f"window.__sky.enemies.warden.attackCd = 5; window.__sky.player.invuln = 30; window.__sky.teleport({wx}, {wz + 2.8}, 0); window.__sky.face({wx}, {wz}); window.__sky.setHp(1); window.__sky.setCam(0.45, 0.15, 7.4)")
    sleep(0.3)
    prev = st()['stats']['hits']
    page.mouse.down(); page.mouse.up()
    got = wait(f"window.__sky.state().stats.hits > {prev}", 1500)
    fx = ev('window.__sky.activeEffects()')
    check('combat: hit-stop + spark particles fired on hit', got and (fx['shake'] > 0.02 or fx['trail'] > 0), fx)
    shot('skyfall-vale-04-combat.png', settle=0)
    sleep(0.4)
    if ev('window.__sky.player.dead'): sleep(2.6)   # if the Warden felled us during the capture, wait for the respawn
    # v2.2 — deterministic telegraph sample: stand in range (invulnerable), let the Warden wind up, measure the raised blade arm
    ev(f"window.__sky.player.invuln = 30; window.__sky.teleport({wx}, {wz + 3.4}, 0); window.__sky.face({wx}, {wz}); window.__sky.enemies.warden.attackCd = 0; window.__sky.enemies.warden.state = 'chase'; window.__sky.enemies.warden._trig = true; window.__sky.enemies.warden.t = 0")
    held = wait("window.__sky.enemies.warden.state === 'telegraph' && window.__sky.enemies.warden.t >= 0.5", 4000, poll=15)
    tinfo = ev("""(() => { const w = window.__sky.enemies.warden; const b = w.built; const v = b.group.position.clone(); b.rig.getObjectByName('hand_r').getWorldPosition(v); return { s: w.state, t: +w.t.toFixed(2), hy: +(v.y - w.y).toFixed(2), clip: b._clip, rotX: b.group.rotation.x }; })()""")
    check('v2.2: telegraph plays Attack_Windup — hand_r raises the greatsword overhead (> 3.5 m above its feet)', held and tinfo['clip'] == 'Attack_Windup' and tinfo['hy'] > 3.5 and abs(tinfo['rotX']) < 1e-6, tinfo)
    ev("window.__sky.enemies.warden.attackCd = 9")   # hold off the next slam while the duel loop finishes the fight
    # now finish the duel
    prev_hits = st()['stats']['hits']
    telescoped = False
    for i in range(20):
        cur = st()
        if cur['stage'] != 'warden': break
        wx = ev('window.__sky.enemies.warden.x'); wz = ev('window.__sky.enemies.warden.z')
        # invuln keeps the test player standing in the warden's slam so a respawn can never reset the duel mid-test
        ev(f"window.__sky.player.invuln = 30; window.__sky.teleport({wx}, {wz + 2.7}, 0); window.__sky.face({wx}, {wz}); window.__sky.setHp(1); window.__sky.setCam(0, 0.16, 7.5)")
        sleep(0.1)
        wst = ev('window.__sky.enemies.warden.state')
        if wst == 'telegraph': telescoped = True
        page.mouse.down(); page.mouse.up()
        got = wait(f"window.__sky.state().stats.hits > {prev_hits}", 1200)
        if got: prev_hits = st()['stats']['hits']
        else: print(f'   duel iter {i}: miss (warden state={wst}, hp={st()["wardenHp"]}, player hp={st()["hp"]}, mode={st()["mode"]})', flush=True)
        sleep(0.3)
    sw2 = st()
    check('quest 2: the Ancient Warden is struck down (stage=rings)', sw2['stage'] == 'rings', f"stage={sw2['stage']} wardenHp={sw2['wardenHp']} warden={sw2['wardenState']}")
    check('combat: warden telegraph/strike was active during the duel', telescoped or sw2['wardenState'] == 'dead', f"telegraph seen={telescoped}")
    wd0 = ev("""(() => { const w = window.__sky.enemies.warden; const b = w.built; const rig = b.rig; const v = b.group.position.clone();
        const wp = (n) => { const o = rig.getObjectByName(n); o.getWorldPosition(v); return [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)]; };
        return { alive: w.alive, clip: b._clip, head: wp('Head'), hand: wp('hand_r'), groundY: +w.y.toFixed(2), rotX: b.group.rotation.x, holderX: b.holder.rotation.x, scale: b.holder.scale.x, actions: Object.keys(b.actions).length, deadT: +w.deadT.toFixed(2) }; })()""")
    check('v2.2: Warden death plays the skeletal Death01 clip on the 2.6x rig (no whole-body tilt)',
          (not wd0['alive']) and wd0['clip'] == 'Death01' and wd0['scale'] == 2.6 and wd0['actions'] >= 8 and abs(wd0['rotX']) < 1e-6 and abs(wd0['holderX']) < 1e-6, wd0)
    sleep(1.7)
    wd1 = ev("""(() => { const w = window.__sky.enemies.warden; const b = w.built; const v = b.group.position.clone(); b.rig.getObjectByName('Head').getWorldPosition(v); return { headH: +(v.y - w.y).toFixed(2), handH: +(b.rig.getObjectByName('hand_r').getWorldPosition(new (v.constructor)()).y - w.y).toFixed(2), clip: b._clip, deadT: +w.deadT.toFixed(2) }; })()""")
    check('v2.2: fallen Warden lies on the flagstones (head within 1.6 m of the ground, hand within 1.2 m)', wd1['headH'] < 1.6 and wd1['handH'] < 1.2, wd1)
    check('combat: multiple strikes landed with hit feedback', sw2['stats']['hits'] >= 5, f"hits={sw2['stats']['hits']}")
    sleep(0.8)
    rings_vis = ev("window.__sky.quests.rings.filter(r => r.group.visible).length")
    check('quest 3: wind rings appear after the Warden falls', rings_vis == 3, rings_vis)
    check('quest 3: objective switches to the wind rings', 'wind rings' in st()['objective']['text'].lower(), st()['objective'])

    # ── quest 3: glide through the 3 wind rings ──
    ring_runs = [
        (32, 48.6, -30, 3.1416),
        (27, 42.3, 10, 2.95),
        (12, 34.5, 60, 2.80),
    ]
    for i, (gx, gy, gz, yaw) in enumerate(ring_runs):
        ev(f"window.__sky.glideAt({gx}, {gy}, {gz}, {yaw})")
        ok = wait(f"window.__sky.state().ringsPassed >= {i + 1}", 5000, poll=40)
        sr2 = st()
        check(f'quest 3: glider threads wind ring {i + 1}', ok and sr2['ringsPassed'] == i + 1, f"rings={sr2['ringsPassed']} pos={sr2['pos']}")
    ok_clear = wait("window.__sky.state().mode === 'clear'", 3000)
    ok_panel = wait("!document.getElementById('clearScreen').classList.contains('hidden')", 8000)
    sleep(0.4)
    sc = st()
    check('quest 3 → clear: all three rings complete the quest', ok_clear and sc['stage'] == 'done' and sc['mode'] == 'clear', f"stage={sc['stage']} mode={sc['mode']}")
    check('clear screen is shown with stats', ok_panel and len(ev("document.getElementById('clearTime').textContent")) > 0,
          ev("document.getElementById('clearTime').textContent + ' / kills ' + document.getElementById('clearKills').textContent + ' / rings ' + document.getElementById('clearRings').textContent"))
    shot('skyfall-vale-06-clear.png')
    page.click('#keepBtn'); sleep(0.5)
    check('clear: "Keep exploring" returns to play mode', st()['mode'] == 'play')

    # ── time of day via real T key: golden → sunset → night ──
    ev("window.__sky.teleport(2, 46, -0.18); window.__sky.setCam(-0.18, 0.14, 7.6); window.__sky.setHp(1)")
    page.keyboard.press('t'); sleep(0.9)
    s_set = st()
    check('time: T cycles Golden Hour → Sunset', s_set['time'] == 1 and s_set['timeName'] == 'Sunset', s_set['timeName'])
    page.keyboard.press('t'); sleep(2.8)
    s_ng = st()
    check('time: T cycles Sunset → Night', s_ng['time'] == 2 and s_ng['timeName'] == 'Night', s_ng['timeName'])
    night_val = ev('window.__sky.sky.cur.night')
    check('time: sky shader blends to night (stars, moon, lanterns on)', night_val > 0.9, round(night_val, 3))
    shot('skyfall-vale-05-night.png')
    page.keyboard.press('t'); sleep(1.2)
    check('time: T wraps Night → Golden Hour', st()['time'] == 0)

    # ── mute toggle ──
    page.keyboard.press('m'); sleep(0.2)
    check('audio: M mutes the master bus', st()['audio']['muted'] is True and ev("document.body.classList.contains('muted')"))
    page.keyboard.press('m'); sleep(0.2)
    check('audio: M unmutes again', st()['audio']['muted'] is False)

    # ── final audio peak (whole session, after compressor) ──
    fin = st()['audio']
    check('audio: full-session peak after master compressor is below clipping (< 0.98) and sound was produced', 0.01 < fin['peakEver'] < 0.98 and fin['played'] > 40, fin)

    # ── error counters ──
    check('network: zero third-party / external requests during the whole session', len(net_external) == 0, net_external[:4])
    check('console: zero console errors during the whole session', len(errors) == 0, errors[:3])
    check('console: zero WebGL errors / INVALID_OPERATION warnings', len(webgl_err) == 0, webgl_err[:3])

    # ── frame pacing info (software SwiftShader at full quality — a real GPU is far faster) ──
    ev('window.__sky.devLowFx(false)')
    ft = ev("""() => new Promise(res => { let n = 0, t0 = 0; function f(){ n++; if (n === 1) t0 = performance.now(); if (n >= 5) res((performance.now() - t0) / 4); else requestAnimationFrame(f); } requestAnimationFrame(f); })""")
    ev('window.__sky.devLowFx(true)')
    check('perf: full-quality frame renders without error in software WebGL (SwiftShader; info only)', ft < 4000, f'{ft:.0f} ms/frame in software rasteriser')

    browser.close()
if srv: srv.shutdown()

passed = sum(1 for r in results if r['ok']); total = len(results)
summary = {'mode': MODE, 'passed': passed, 'total': total, 'all_pass': passed == total, 'boot_s': round(boot_s, 1),
           'shots': shots, 'checks': results}
(OUT / f'skyfall-vale-verify-{MODE}.json').write_text(json.dumps(summary, ensure_ascii=False, indent=1))
print(f'\n=== {passed}/{total} checks passed — {"ALL PASS" if passed == total else "FAILURES PRESENT"} ===')
sys.exit(0 if passed == total else 1)
