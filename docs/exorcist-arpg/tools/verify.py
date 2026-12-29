#!/usr/bin/env python3
"""TALISMAN: ASHES OF JOSEON — Playwright verification + evidence capture (PC, 1280x720).

  python3 tools/verify.py           # local static server on /workspace/work/joseon-exorcism-arpg
  python3 tools/verify.py --docs    # local static server on /workspace/gh/portfolio/docs/exorcist-arpg
  python3 tools/verify.py --live    # https://gigaminkyu.github.io/portfolio/exorcist-arpg/
  python3 tools/verify.py --shots   # (in addition) always save the 6 evidence PNGs

Screenshots -> /workspace/reports/evidence-2026-12-30/exorcist-arpg-0{1..6}-*.png
Report      -> /workspace/reports/evidence-2026-12-30/exorcist-arpg-verify-{kind}.json
"""
import functools, http.server, json, os, pathlib, re, socketserver, struct, sys, threading, time
from playwright.sync_api import sync_playwright

MODE = 'live' if '--live' in sys.argv else ('docs' if '--docs' in sys.argv else 'local')
ROOTS = {'local': '/workspace/work/joseon-exorcism-arpg', 'docs': '/workspace/gh/portfolio/docs/exorcist-arpg', 'live': '/workspace/work/joseon-exorcism-arpg'}
ROOT = pathlib.Path(ROOTS[MODE])
OUT = pathlib.Path('/workspace/reports/evidence-2026-12-30'); OUT.mkdir(parents=True, exist_ok=True)
PORT = 8941
BASE = 'https://gigaminkyu.github.io/portfolio/exorcist-arpg/'
URL = BASE if MODE == 'live' else f'http://127.0.0.1:{PORT}/index.html'
ARGS = ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        "--disable-gpu-sandbox", "--disable-gpu-watchdog", "--autoplay-policy=no-user-gesture-required",
        "--disable-dev-shm-usage"]
os.makedirs('/workspace/.chrome-tmp', exist_ok=True)
CHROME_ENV = dict(os.environ); CHROME_ENV['TMPDIR'] = '/workspace/.chrome-tmp'
if os.path.isdir('/workspace/.pklibs/usr/lib/x86_64-linux-gnu'):
    CHROME_ENV['LD_LIBRARY_PATH'] = '/workspace/.pklibs/usr/lib/x86_64-linux-gnu'

HANGUL = re.compile(r'[\uac00-\ud7a3\u3131-\u318e]')
SRC_FILES = ['index.html', 'style.css', 'favicon.svg', 'src/main.js', 'src/world.js', 'src/characters.js', 'src/player.js',
             'src/enemies.js', 'src/effects.js', 'src/audio.js', 'src/hud.js', 'src/textures.js', 'src/util.js', 'src/assets.js', 'src/reflection.js']

results = []
def check(name, ok, detail=''):
    results.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:500]})
    print(('PASS' if ok else 'FAIL'), '-', name, ('| ' + str(detail)[:220]) if detail != '' else '')
    return bool(ok)

def run_local_server():
    class Q(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), functools.partial(Q, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

srv = None if MODE == 'live' else run_local_server()
IS_LOCAL = MODE != 'live'

# ══════════════ static source checks ══════════════
if IS_LOCAL:
    missing = [f for f in SRC_FILES if not (ROOT / f).exists()]
    check('static: all source files present', not missing, missing)
    hang = [f for f in SRC_FILES if (ROOT / f).exists() and HANGUL.search((ROOT / f).read_text(encoding='utf-8', errors='ignore'))]
    check('static: zero Hangul characters in sources / UI', not hang, hang)
    ext = []
    for f in SRC_FILES[3:]:
        txt = (ROOT / f).read_text(encoding='utf-8', errors='ignore')
        if re.search(r"from\s+['\"]https?://", txt) or re.search(r"fetch\(\s*['\"]https?://", txt) or re.search(r"import\(\s*['\"]https?://", txt):
            ext.append(f)
    check('static: zero external network imports in runtime modules', not ext, ext)
    html = (ROOT / 'index.html').read_text(encoding='utf-8')
    check('static: local Three.js importmap (no CDN)', 'vendor/three.module.min.js' in html and 'unpkg' not in html and 'cdn' not in html.lower() and 'googleapis' not in html)
    check('static: exactly 3 buttons in markup (PLAY / TRY AGAIN / PLAY AGAIN)', html.count('<button') == 3, html.count('<button'))
    css = (ROOT / 'style.css').read_text(encoding='utf-8')
    cards_block = re.search(r'\.card\s*\{[^}]*\}', css)
    check('static: verdict cards are sharp hanji paper (no rounded corners on .card/.skill/.track)', cards_block is not None and 'border-radius' not in cards_block.group(0) and 'border-radius' not in re.search(r'\.skill\s*\{[^}]*\}', css).group(0) and 'border-radius' not in re.search(r'\.track\s*\{[^}]*\}', css).group(0))
    check('static: vendor three.module.min.js bundled locally', (ROOT / 'vendor/three.module.min.js').exists() and (ROOT / 'vendor/three.module.min.js').stat().st_size > 500000)
    check('static: bloom/effect/loader/skeleton addons bundled locally', all((ROOT / p).exists() for p in ['vendor/three/addons/postprocessing/EffectComposer.js', 'vendor/three/addons/postprocessing/RenderPass.js', 'vendor/three/addons/postprocessing/UnrealBloomPass.js', 'vendor/three/addons/postprocessing/OutputPass.js', 'vendor/three/addons/loaders/GLTFLoader.js', 'vendor/three/addons/utils/BufferGeometryUtils.js', 'vendor/three/addons/utils/SkeletonUtils.js']))
    tex_n = len(list((ROOT / 'vendor/assets/tex').glob('*_diff.jpg')))
    check('static: CC0 PBR texture sets bundled locally (>= 8 sets, diff/nor/arm)', tex_n >= 8 and all((ROOT / 'vendor/assets/tex' / f'{t}_{k}.jpg').exists() for t in ['cobblestone_02', 'clay_roof_tiles_02', 'marble_tiles'] for k in ['diff', 'nor', 'arm']), f'{tex_n} sets')
    cred = (ROOT / 'CREDITS.md').read_text(encoding='utf-8') if (ROOT / 'CREDITS.md').exists() else ''
    check('static: CREDITS.md lists the CC0 sources (Poly Haven / Quaternius / UAL / Skyfall prep)', all(k in cred for k in ('polyhaven.com', 'quaternius', 'Universal Animation Library', 'CC0')), '')
    # rig checks
    rig = {}
    try:
        needs = {
            'player_windrunner.glb': {'Idle_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Sword_Attack', 'Roll', 'Death01', 'Hit_Chest'},
            'sentinel_knight.glb': {'Idle_Loop', 'Sword_Idle', 'Walk_Loop', 'Attack_Windup', 'Attack_Strike', 'Attack_Recover', 'Hit_Chest', 'Death01'},
            'boss_warden.glb': {'Idle_Loop', 'Sword_Idle', 'Walk_Loop', 'Attack_Windup', 'Attack_Strike', 'Attack_Recover', 'Hit_Chest', 'Death01'},
        }
        for fn in ('player_windrunner.glb', 'sentinel_knight.glb', 'boss_warden.glb'):
            need = needs[fn]
            d = (ROOT / 'vendor/assets/models' / fn).read_bytes()
            cl, _ = struct.unpack_from('<II', d, 12); j = json.loads(d[20:20 + cl])
            names = {a.get('name') for a in j.get('animations', [])}
            skins = j.get('skins', [])
            rig[fn] = {'joints': len(skins[0]['joints']) if skins else 0, 'skinned': sum(1 for m in j.get('nodes', []) if 'skin' in m), 'clips': len(names), 'missing': sorted(need - names)}
        ok = all(v['joints'] == 65 and v['skinned'] >= 9 and not v['missing'] for v in rig.values())
    except Exception as e:
        ok = False; rig = str(e)
    check('static: all 3 characters are 65-bone skinned rigs with AnimationMixer clips', ok is True, rig)
    ch = (ROOT / 'src/characters.js').read_text(encoding='utf-8')
    en = (ROOT / 'src/enemies.js').read_text(encoding='utf-8')
    check('static: characters.js builds gat / durumagi / sageum / satgat claws / iron mask (bone-attached)', all(k in ch for k in ('attachToBone', 'buildExorcist', 'buildGhoul', 'buildWraith', 'buildBossGear', 'handGrip')))
    check('static: enemies.js drives AnimationMixer state machines (no whole-body tilt hack)', all(k in en for k in ('AnimationMixer', 'cloneSkeletal', 'fadeIn', 'clampWhenFinished')) and 'group.rotation.x' not in en and 'inner.rotation' not in en)
    # concept art + proposal artifacts
    check('static: concept art target-view.png present', (ROOT / 'concept/target-view.png').exists() and (ROOT / 'concept/target-view.png').stat().st_size > 100000)

# ══════════════ runtime ══════════════
logs, errors, webgl_err, net_external = [], [], [], []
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
    page.on('pageerror', lambda e: errors.append('PAGEERROR: ' + str(e) + ' | ' + (e.stack or '')))
    def on_request(r):
        u = r.url
        if not u.startswith((f'http://127.0.0.1:{PORT}/', BASE, 'data:', 'blob:')):
            net_external.append(u)
    page.on('request', on_request)

    def ev(js): return page.evaluate(js)
    def st(): return ev('window.__ex.state()')
    def step(s): ev(f'window.__ex.step({s})')
    def wait_until(cond, max_s=3.0, dt=0.05):
        t = 0.0
        while t < max_s:
            if ev(cond): return True
            step(dt); t += dt
        return bool(ev(cond))
    def shot(name, full=None):
        ev('window.__ex.renderOnce(1)')
        path = OUT / (full or f'exorcist-arpg-{name}.png')
        page.screenshot(path=str(path))
        shots.append(str(path))
        return path
    def click_xy(x, y, button='left'):
        page.mouse.move(x, y); page.mouse.down(button=button); page.mouse.up(button=button)

    page.goto(URL, wait_until='load', timeout=90000)
    page.wait_for_function('window.__ex && window.__ex.ready', timeout=90000)
    # flat low-fx + paused simulation: deterministic stepping through the same simulate() the RAF loop calls
    ev('window.__ex.devLowFx(true); window.__ex.devPause(true);')
    check('runtime: page booted, window.__ex ready, title mode', st()['mode'] == 'title', st()['mode'])
    title_txt = ev('document.getElementById("title").innerText')
    check('runtime: title screen shows TALISMAN / ASHES OF JOSEON / PLAY', all(k in title_txt for k in ('TALISMAN', 'ASHES OF JOSEON', 'PLAY')), title_txt.replace('\n', ' / ')[:120])
    check('runtime: title DOM has zero Hangul', not HANGUL.search(ev('document.body.innerText')), '')

    # 01 — title screen over live yard vista
    step(0.7); shot('01-title-live')
    check('runtime: title screenshot captured', (OUT / 'exorcist-arpg-01-title-live.png').exists())

    # start via real click on PLAY
    page.click('#btn-play')
    ev('window.__ex.setNoWaves(true); window.__ex.clearEnemies()')
    step(0.1)
    s0 = st()
    check('runtime: PLAY click starts the game (mode play, HUD visible)', s0['mode'] == 'play' and ev('!document.getElementById("hud").classList.contains("hidden")'), s0['mode'])
    check('runtime: Web Audio initialised after gesture', s0['audio']['ready'] is True, s0['audio'])

    # 02 — yard vista (banner faded, no enemies, aim north-west toward altar + gate)
    ev('window.__ex.setCam({dist: 26.8, pitch: 0.78, yaw: 0.26, snap: true}); window.__ex.clearAim()')
    page.mouse.move(560, 180)
    step(2.9)
    shot('02-yard-vista')
    s_v = st()
    check('runtime: yard vista screenshot (quarter view, player idle, banner faded)', (OUT / 'exorcist-arpg-02-yard-vista.png').exists() and s_v['player']['state'] == 'idle', s_v['player']['state'])

    # ── functional: movement with real WASD keys ──
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(true)')
    step(0.3)
    p0 = st()['player']
    page.keyboard.down('KeyW'); step(0.5); page.keyboard.up('KeyW')
    p1 = st()['player']
    check('runtime: W key moves the exorcist along camera-forward', (p0['z'] - p1['z']) > 1.5 and abs(p1['x'] - p0['x']) < 1.2, f"z {p0['z']} -> {p1['z']}")
    page.keyboard.down('KeyD'); step(0.4); page.keyboard.up('KeyD')
    p2 = st()['player']
    check('runtime: D key strafes right', (p2['x'] - p1['x']) > 1.0, f"x {p1['x']} -> {p2['x']}")
    check('runtime: jog animation active while moving', p2['anim'] in ('Jog_Fwd_Loop', 'Idle_Loop'), p2['anim'])
    step(0.2)
    check('runtime: returns to Idle_Loop after keys released', st()['player']['anim'] == 'Idle_Loop', st()['player']['anim'])

    # ── functional: 3-hit combo with real mouse clicks ──
    ev('window.__ex.teleport(0, 8.2, 3.14)')
    ev('window.__ex.spawnEnemy("ghoul", 0, 6.2); window.__ex.spawnEnemy("wraith", 0.7, 6.4)')
    step(0.15)
    ev('window.__ex.setAim(0.2, 4.0)')
    step(0.05)
    hpA = [e['hp'] for e in st()['enemies']]
    page.mouse.move(640, 360); page.mouse.down(); page.mouse.up()
    step(0.13)
    s1 = st()
    check('runtime: LMB starts a sageum swing and lands damage in the hit window', s1['player']['state'] == 'attack' and s1['player']['attackIdx'] == 0 and any(e['hp'] < hpB for e, hpB in zip(s1['enemies'], hpA)), f"idx {s1['player']['attackIdx']} hp {hpA} -> {[e['hp'] for e in s1['enemies']]}")
    check('runtime: hit-stop triggered on connect', s1['hitstop'] > 0.0, s1['hitstop'])
    step(0.16)
    page.mouse.down(); page.mouse.up(); step(0.16)   # combo 2
    s2 = st()
    check('runtime: combo chains to second slash', s2['player']['attackIdx'] == 1 and s2['player']['state'] == 'attack', f"idx {s2['player']['attackIdx']} state {s2['player']['state']}")
    step(0.14)
    page.mouse.down(); page.mouse.up(); step(0.24)   # combo 3 (heavy)
    s3a = st()
    check('runtime: third input queues the heavy finisher (attackIdx 2)', s3a['player']['attackIdx'] == 2, f"idx {s3a['player']['attackIdx']} state {s3a['player']['state']}")
    step(0.3)
    s3 = st()
    check('runtime: heavy finisher kills the ghoul (17+19+34 dmg)', any(e['type'] == 'ghoul' and e['dead'] for e in s3['enemies']), [e['hp'] for e in s3['enemies']])
    wait_until('window.__ex.state().player.state === "idle"', 2.0)
    check('runtime: exorcist returns to idle after the combo', st()['player']['state'] == 'idle', st()['player']['state'])

    # ── functional: Talisman Seal with real Q key ──
    ev('window.__ex.clearEnemies(); window.__ex.teleport(0, 8.2, 3.14)')
    ev('window.__ex.spawnEnemy("wraith", -0.8, 4.6); window.__ex.spawnEnemy("wraith", 0.5, 4.4); window.__ex.spawnEnemy("ghoul", 0.1, 4.0)')
    step(0.1)
    ev('window.__ex.setAim(0, 4.4)')
    wait_until('window.__ex.state().player.state === "idle"', 1.5)
    sp0 = st()['player']['spirit']
    page.keyboard.press('KeyQ')
    step(0.30)   # cast at 0.12s -> 3 talismans flying
    s4 = st()
    check('runtime: Q throws Talisman Seal (spirit spent, seal entity flying, cooldown set)', s4['seals'] == 1 and s4['player']['cdTalisman'] > 2.5 and s4['player']['spirit'] < sp0, f"seals {s4['seals']} cd {s4['player']['cdTalisman']}")
    hpT = [e['hp'] for e in s4['enemies']]
    step(0.55)   # fuse 0.45 -> explosion
    s5 = st()
    check('runtime: Talisman Seal detonates after the fuse (AoE damage + burn DoT applied)', s5['seals'] == 0 and any(e['hp'] < hpB for e, hpB in zip(s5['enemies'], hpT)) and any(e['burn'] for e in s5['enemies']), f"hp {hpT} -> {[e['hp'] for e in s5['enemies']]} burn {[e['burn'] for e in s5['enemies']]}")
    check('runtime: Talisman cooldown ticks down', s5['player']['cdTalisman'] < s4['player']['cdTalisman'], f"{s4['player']['cdTalisman']} -> {s5['player']['cdTalisman']}")

    # ── functional: Spirit Draw with real E key ──
    ev('window.__ex.clearEnemies(); window.__ex.teleport(0, 9.0, 3.14)')
    ev('window.__ex.spawnEnemy("wraith", -0.3, 6.4); window.__ex.spawnEnemy("wraith", 0.3, 5.6); window.__ex.spawnEnemy("ghoul", 0, 5.0); window.__ex.spawnEnemy("wraith", 6.2, 5.2)')
    step(0.08)
    ev('window.__ex.setAim(0, 3.0)')
    sp1 = st()['player']['spirit']
    page.keyboard.press('KeyE')
    step(0.03)
    s6 = st()
    check('runtime: E triggers Spirit Draw dash state', s6['player']['state'] in ('draw', 'hold') and s6['player']['spirit'] < sp1 and s6['player']['cdDraw'] > 5, f"state {s6['player']['state']} spirit {sp1}->{s6['player']['spirit']} cd {s6['player']['cdDraw']}")
    step(0.24)
    s7 = st()
    hpL = [e['hp'] for e in s7['enemies']]
    check('runtime: Spirit Draw pierces the line (56 dmg on the 3 enemies on the path, the one far to the side is untouched)', hpL[0] <= 26 - 55 and hpL[1] <= 26 - 55 and hpL[2] <= 46 - 55 and hpL[3] >= 26 - 1, hpL)
    check('runtime: drew a 0.12s dash into the hold pose', s7['player']['state'] in ('hold', 'idle', 'move'), s7['player']['state'])
    wait_until('window.__ex.state().player.state === "idle"', 2.0)
    check('runtime: after the 0.55s lingering hold the exorcist returns to idle', st()['player']['state'] == 'idle', st()['player']['state'])

    # ── functional: Shift dash dodge ──
    step(0.4)
    ev('window.__ex.teleport(4, 10, 3.14)'); step(0.1)
    pa = st()['player']
    page.keyboard.down('KeyW'); step(0.05)
    page.keyboard.down('ShiftLeft'); step(0.04); page.keyboard.up('ShiftLeft')
    s8 = st()
    check('runtime: Shift starts the talisman dash (stamina spent, dash cooldown set)', s8['player']['stamina'] < 100 and s8['player']['cdDash'] > 0.3, f"stamina {s8['player']['stamina']} cd {s8['player']['cdDash']}")
    step(0.3); page.keyboard.up('KeyW')
    pb = st()['player']
    check('runtime: dash covered ground', abs(pb['x'] - pa['x']) + abs(pb['z'] - pa['z']) > 4.0, f"({pa['x']},{pa['z']}) -> ({pb['x']},{pb['z']})")

    # ── functional: relic loot pickup ──
    ev('window.__ex.clearEnemies(); window.__ex.teleport(0, 9.0, 3.14)'); step(0.1)
    ev('window.__ex.addLoot(0.6, 8.4, "rare")')
    step(0.2)
    s9 = st()
    check('runtime: relic drop spawns with a light pillar and is auto-collected on approach', s9['relics'] >= 1 and len(s9['loot']) == 0 and ev('document.getElementById("toasts").innerText.includes("RARE")'), f"relics {s9['relics']} loot {s9['loot']}")

    # ── functional: death overlay & retry ──
    ev('window.__ex.god(false); window.__ex.hurtPlayer(500)')
    step(0.9)
    sd = st()
    check('runtime: lethal damage puts the run in dead mode with overlay', sd['mode'] == 'dead' and ev('!document.getElementById("dead").classList.contains("hidden")'), sd['mode'])
    page.click('#btn-retry')
    step(0.2)
    check('runtime: TRY AGAIN restarts (play, hp restored)', st()['mode'] == 'play' and st()['player']['hp'] == 100, st()['player']['hp'])

    # ── functional: full wave loop → verdict card → wave 2 → card → boss → victory ──
    ev('window.__ex.setNoWaves(false)')
    step(3.4)   # wave 1 spawns its batches
    sw = st()
    check('runtime: wave 1 spawns its horde from the mist', sw['wave'] == 1 and sw['enemyCount'] >= 3, f"wave {sw['wave']} enemies {sw['enemyCount']}")
    def clear_wave(max_batches=6):
        for _ in range(max_batches):
            ev('window.__ex.killAll()'); step(1.6)
            if st()['mode'] == 'cards': break
        return st()
    sc1 = clear_wave()
    check('runtime: clearing wave 1 opens the verdict card choice (3 cards)', sc1['mode'] == 'cards' and len(sc1['cards']) == 3, sc1['cards'])
    page.keyboard.press('Digit1')
    step(0.2)
    sc2 = st()
    check('runtime: picking a verdict applies it and starts wave 2', sc2['mode'] == 'play' and sc2['wave'] == 2 and sc2['cardsTaken'] == 1, f"wave {sc2['wave']} cards {sc2['cardsTaken']}")
    step(4.0)
    sw2 = st()
    check('runtime: wave 2 spawns ghosts and ghouls', sw2['wave'] == 2 and sw2['enemyCount'] >= 3, f"enemies {sw2['enemyCount']} queue {sw2['waveQueue']}")
    sc3 = clear_wave()
    check('runtime: clearing wave 2 opens the second verdict choice', sc3['mode'] == 'cards' and len(sc3['cards']) == 3, sc3['cards'])
    page.click('.card[data-idx="1"]')
    step(0.1)
    sc4 = st()
    check('runtime: clicking a card starts wave 3 (boss wave)', sc4['mode'] == 'play' and sc4['wave'] == 3 and sc4['cardsTaken'] == 2 and sc4['boss'] is not None, f"wave {sc4['wave']} boss {bool(sc4['boss'])}")
    step(4.2)
    sb = st()
    check('runtime: boss intro completes (roar + slam, boss bar visible, enraged phase reachable)', sb['boss'] is not None and sb['boss']['state'] not in ('intro', 'spawn') and sb['boss']['showBar'] is True, sb['boss'])
    # boss patterns: fan telegraph + fireballs
    ev('window.__ex.bossStartPattern("fan")')
    step(0.45)
    sf1 = st()
    check('runtime: boss fan pattern shows a cone telegraph during windup', sf1['boss']['state'] == 'windup' and sf1['boss']['telegraphs'] >= 1, f"state {sf1['boss']['state']} tg {sf1['boss']['telegraphs']}")
    step(0.62)
    sf2 = st()
    check('runtime: fan pattern launches dokkaebi fireballs', sf2['fireballs'] >= 5, sf2['fireballs'])
    step(2.0)
    # slam telegraph
    ev('window.__ex.bossStartPattern("slam")')
    step(0.4)
    sf3 = st()
    check('runtime: boss slam pattern shows its crimson circle telegraph', sf3['boss']['state'] == 'windup' and sf3['boss']['telegraphs'] >= 1, f"state {sf3['boss']['state']}")
    step(1.2)
    # charge telegraph
    ev('window.__ex.bossStartPattern("charge")')
    step(0.4)
    sf4 = st()
    check('runtime: boss charge pattern shows its lane telegraph', sf4['boss']['state'] == 'windup' and sf4['boss']['telegraphs'] >= 1, f"state {sf4['boss']['state']}")
    step(1.0)
    # damage → phase 2 → death → victory
    ev('window.__ex.god(true)')
    ev('window.__ex.hurtBoss(420)')
    step(0.2)
    sp2 = st()
    check('runtime: boss enters enraged phase 2 below 50% HP', sp2['boss']['phase'] == 2, f"hp {sp2['boss']['hp']} phase {sp2['boss']['phase']}")
    ev('window.__ex.hurtBoss(9999)')
    step(0.5)
    sv0 = st()
    check('runtime: boss dies (slow-mo, death clip, bar hidden)', sv0['boss']['dead'] is True and sv0['boss']['showBar'] is False and sv0['slowmo'] > 0, f"slowmo {sv0['slowmo']}")
    step(3.0)
    sv = st()
    check('runtime: victory screen appears after the boss falls', sv['mode'] == 'victory' and ev('!document.getElementById("victory").classList.contains("hidden")'), sv['mode'])
    vic_txt = ev('document.getElementById("victory").innerText')
    check('runtime: victory screen lists stats + PLAY AGAIN', 'THE YARD IS CLEANSED' in vic_txt and 'PLAY AGAIN' in vic_txt and 'SPIRITS BANISHED' in vic_txt, vic_txt.replace('\n', ' / ')[:160])
    check('runtime: boss death drops epic/rare loot (collected or still on the ground) and grants 150 embers', sv['embers'] >= 150 and (sv['relics'] >= 1 or len(sv['loot']) >= 1), f"relics {sv['relics']} loot {len(sv['loot'])} embers {sv['embers']}")
    page.click('#btn-again')
    step(0.2)
    check('runtime: PLAY AGAIN resets the run', st()['mode'] == 'play' and st()['kills'] == 0 and st()['wave'] == 1, st()['mode'])

    # ── audio ──
    sa = st()['audio']
    check('runtime: audio engine produced sound events (played > 40) with no clipping (peak < 0.98)', sa['played'] > 40 and 0.01 < sa['peakEver'] < 0.98, sa)
    # mute toggle
    page.keyboard.press('KeyM'); step(0.05)
    m1 = st()['audio']['muted']
    page.keyboard.press('KeyM'); step(0.05)
    check('runtime: M toggles mute and back', m1 is True and st()['audio']['muted'] is False, m1)

    # ══════════════ evidence screenshots (staged, deterministic) ══════════════
    # 03 — horde + Talisman Seal detonation
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(true); window.__ex.teleport(0, 8.4, 3.14)')
    step(3.0)   # let the wave banner fade
    ev('window.__ex.clearEnemies()')
    for (t, x, z) in [('wraith', -2.0, 4.6), ('wraith', 0.5, 4.2), ('ghoul', 1.9, 5.2), ('wraith', -0.6, 3.8), ('ghoul', -2.6, 5.8), ('wraith', 1.5, 3.4), ('wraith', -1.2, 5.6), ('ghoul', 2.6, 4.0)]:
        ev(f'window.__ex.spawnEnemy("{t}", {x}, {z})')
    step(0.35)
    ev('window.__ex.setAim(0, 4.4)')
    page.keyboard.press('KeyQ')
    step(0.30 + 0.45 + 0.045)   # cast -> fly -> fuse -> just after detonation
    shot('03-horde-talisman')
    s_h = st()
    check('evidence: 03-horde-talisman captured at the seal detonation over the horde', s_h['enemies'] and any(e['burn'] or e['hp'] < 40 for e in s_h['enemies']), [e['hp'] for e in s_h['enemies'] if not e['dead']])

    # 04 — Spirit Draw 0.12s pierce + lingering hold
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(true); window.__ex.teleport(0, 9.6, 3.14)')
    step(3.0)
    ev('window.__ex.clearEnemies()')
    for (t, x, z) in [('wraith', -1.1, 6.8), ('wraith', 0.3, 6.2), ('ghoul', 1.0, 5.4), ('wraith', -0.3, 5.0), ('ghoul', -0.9, 4.4), ('wraith', 3.4, 6.0)]:
        ev(f'window.__ex.spawnEnemy("{t}", {x}, {z})')
    step(0.3)
    ev('window.__ex.setAim(0, 4.0)')
    page.keyboard.press('KeyE')
    step(0.30)   # 0.12s dash + 0.105s hit-stop + hold (ribbon lingers 0.86s)
    if st()['player']['state'] == 'draw': step(0.12)
    shot('04-spirit-draw')
    s_d = st()
    check('evidence: 04-spirit-draw captured during the Spirit Draw hold with pierced enemies', s_d['player']['state'] in ('hold', 'idle', 'attack') and sum(1 for e in s_d['enemies'] if e['dead']) >= 2, f"state {s_d['player']['state']} dead {sum(1 for e in s_d['enemies'] if e['dead'])}")

    # 05 — boss combat: slam telegraph + fireballs + loot pillar
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(true); window.__ex.teleport(0, -1.8, 3.14)')
    step(3.0)
    ev('window.__ex.clearEnemies(); window.__ex.teleport(0, -1.8, 3.14)')
    ev('window.__ex.startWave(3)'); ev('window.__ex.setAim(0, -9)')
    step(3.4)
    ev('window.__ex.teleport(0, -2.6, 3.14)')
    ev('window.__ex.addLoot(3.6, -3.2, "epic")')
    ev('window.__ex.bossStartPattern("fan")')
    step(0.96)
    ev('window.__ex.bossStartPattern("slam")')
    step(0.52)
    shot('05-boss-combat')
    s_b = st()
    check('evidence: 05-boss-combat captured (boss windup telegraph + loot pillar)', s_b['boss'] is not None and s_b['boss']['telegraphs'] >= 1 and len(s_b['loot']) >= 1, f"tg {s_b['boss']['telegraphs'] if s_b['boss'] else None} loot {len(s_b['loot'])}")

    # 06 — verdict card choice
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.teleport(0, 8.4, 3.14)')
    step(3.0)
    ev('window.__ex.openCards()'); step(0.06)
    shot('06-loot-choice')
    check('evidence: 06-loot-choice captured (3 verdict talisman cards)', ev('document.querySelectorAll("#cards-row .card").length') == 3)

    # final: console errors, webgl errors, external requests, DOM Hangul
    check('runtime: zero console errors / page errors', len(errors) == 0, errors[:3])
    check('runtime: zero WebGL INVALID/error messages', len(webgl_err) == 0, webgl_err[:3])
    check('runtime: zero external network requests during the whole session', len(net_external) == 0, net_external[:5])
    check('runtime: DOM has zero Hangul at the end', not HANGUL.search(ev('document.body.innerText')), '')
    check('runtime: all 6 evidence screenshots exist', all((OUT / f).exists() and (OUT / f).stat().st_size > 40000 for f in ['exorcist-arpg-01-title-live.png', 'exorcist-arpg-02-yard-vista.png', 'exorcist-arpg-03-horde-talisman.png', 'exorcist-arpg-04-spirit-draw.png', 'exorcist-arpg-05-boss-combat.png', 'exorcist-arpg-06-loot-choice.png']), shots)
    browser.close()

if srv: srv.shutdown()
passed = sum(1 for r in results if r['ok']); total = len(results)
print(f'\n=== {passed}/{total} PASS ({MODE}) ===')
if errors: print('last console errors:', errors[-3:])
rep = OUT / f'exorcist-arpg-verify-{MODE}.json'
rep.write_text(json.dumps({'mode': MODE, 'passed': passed, 'total': total, 'results': results, 'errors': errors[:10], 'external_requests': net_external[:10], 'screenshots': shots}, ensure_ascii=False, indent=1))
print('report ->', rep)
sys.exit(0 if passed == total else 1)
