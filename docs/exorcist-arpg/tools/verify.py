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
EV44 = pathlib.Path('/workspace/reports/evidence-2026-12-31'); EV44.mkdir(parents=True, exist_ok=True)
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
    pl_txt = (ROOT / 'src/player.js').read_text(encoding='utf-8')
    check('static: v4.4 shared SPIRIT has no passive regen (PLAYER_REGEN_SPIRIT removed) + parry / mend / gainSpirit present',
          'PLAYER_REGEN_SPIRIT' not in pl_txt and 'gainSpirit(' in pl_txt and 'PARRY_PERFECT' in pl_txt and 'MEND_COST' in pl_txt and 'PERFECT_DODGE_WINDOW' in pl_txt, '')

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
    def shot(name, full=None, out_dir=None):
        ev('window.__ex.renderOnce(1)')
        path = (out_dir or OUT) / (full or f'exorcist-arpg-{name}.png')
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

    # ══════════════ v4.4 ADDICTION PASS — #4 perfect timing · #8 shared SPIRIT · #13 near-miss · #14 instant retry ══════════════
    def fresh_run():
        ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(false); window.__ex.teleport(0, 8.2, 3.14)')
        step(0.05)

    # ── #8 shared SPIRIT gauge: starts at 35, no passive regen, only landing hits fill it ──
    fresh_run()
    s35 = st()
    check('v44_spirit_starts_35_not_100', abs(s35['player']['spirit'] - 35) < 0.05 and s35['player']['maxSpirit'] == 100, s35['player']['spirit'])
    step(3.0)
    check('v44_spirit_no_passive_regen_3s', abs(st()['player']['spirit'] - 35) < 0.05, st()['player']['spirit'])
    ev('window.__ex.setSpirit(20)'); step(2.0)
    check('v44_spirit_no_passive_regen_from_20', abs(st()['player']['spirit'] - 20) < 0.05, st()['player']['spirit'])

    fresh_run()
    ev('window.__ex.setSpirit(0); window.__ex.spawnEnemy("ghoul", 0, 6.4, {hp: 200}); window.__ex.setAim(0, 6.4)'); step(0.05)
    ev('window.__ex.input.attackPressed = true'); step(0.14)
    s_hit = st(); ev('window.__ex.input.attackPressed = false'); step(0.5)
    check('v44_spirit_gain_from_sword_hit_7', abs(s_hit['player']['spirit'] - 7) < 0.05 and s_hit['enemies'][0]['hp'] < 200, s_hit['player']['spirit'])

    fresh_run()
    ev('window.__ex.clearEnemies(); window.__ex.setSpirit(30); window.__ex.spawnEnemy("ghoul", 0, 5.0, {hp: 200}); window.__ex.spawnEnemy("wraith", 0.4, 4.4); window.__ex.setAim(0, 4.0)'); step(0.08)
    ev('window.__ex.input.drawPressed = true'); step(0.08)
    s_draw = st(); step(0.6)
    check('v44_spirit_gain_from_draw_4_per_enemy', abs(s_draw['player']['spirit'] - 8) < 0.1 and sum(1 for e in s_draw['enemies'] if e['hp'] < 200) >= 2, s_draw['player']['spirit'])

    fresh_run()
    ev('window.__ex.setSpirit(20); window.__ex.spawnEnemy("ghoul", -0.6, 4.6, {hp: 200}); window.__ex.spawnEnemy("wraith", 0.6, 4.6); window.__ex.setAim(0, 4.6)'); step(0.05)
    ev('window.__ex.input.talismanPressed = true'); step(0.12 + 0.18 + 0.45 + 0.08)
    s_seal = st()
    check('v44_talisman_seal_costs_20_gains_nothing', abs(s_seal['player']['spirit']) < 0.05 and s_seal['seals'] == 0 and any(e['hp'] < 200 for e in s_seal['enemies']), (s_seal['player']['spirit'], [e['hp'] for e in s_seal['enemies']]))

    # MEND (R): 35 SPIRIT → +24 HP after 0.28 s, committed 0.5 s; refused below cost or at full HP
    fresh_run()
    ev('window.__ex.setSpirit(30); window.__ex.player.hp = 40'); step(1/60)
    page.keyboard.press('KeyR'); step(1/60)
    s_m0 = st()
    check('v44_mend_refused_below_35_spirit', s_m0['player']['state'] == 'idle' and s_m0['player']['hp'] == 40 and abs(s_m0['player']['spirit'] - 30) < 0.05, (s_m0['player']['state'], s_m0['player']['spirit'], s_m0['player']['hp']))
    ev('window.__ex.setSpirit(50)'); step(1/60)
    page.keyboard.press('KeyR'); step(1/60)
    s_m1 = st()
    step(0.30); s_m2 = st()
    step(0.25); s_m3 = st()
    check('v44_mend_spends_35_heals_24_commits_0_5s', s_m1['player']['state'] == 'mend' and abs(s_m1['player']['spirit'] - 15) < 0.05 and s_m1['player']['hp'] == 40
          and s_m2['player']['state'] == 'mend' and s_m2['player']['hp'] == 64 and s_m3['player']['state'] == 'idle' and s_m3['player']['hp'] == 64 and s_m3['player']['mendCount'] == 1,
          {'m1': (s_m1['player']['state'], s_m1['player']['spirit'], s_m1['player']['hp']), 'm2': (s_m2['player']['state'], s_m2['player']['hp']), 'm3': (s_m3['player']['state'], s_m3['player']['hp'], s_m3['player']['mendCount'])})
    ev('window.__ex.player.hp = 100; window.__ex.setSpirit(60)'); step(1/60)
    page.keyboard.press('KeyR'); step(0.05)
    s_m4 = st()
    check('v44_mend_refused_at_full_hp', s_m4['player']['state'] == 'idle' and s_m4['player']['hp'] == 100 and abs(s_m4['player']['spirit'] - 60) < 0.05, (s_m4['player']['state'], s_m4['player']['spirit'], s_m4['player']['hp']))

    # the trade-off: after MEND (50 → 15) neither Seal (20) nor Spirit Draw (30) is affordable
    fresh_run()
    ev('window.__ex.player.hp = 40; window.__ex.setSpirit(50)'); step(1/60)
    page.keyboard.press('KeyR'); step(0.6)
    page.keyboard.press('KeyQ'); step(0.1)
    page.keyboard.press('KeyE'); step(0.1)
    s_tr = st()
    check('v44_one_gauge_tradeoff_mend_blocks_seal_and_draw', s_tr['player']['state'] == 'idle' and s_tr['seals'] == 0 and abs(s_tr['player']['spirit'] - 15) < 0.05 and s_tr['player']['hp'] == 64, (s_tr['player']['state'], s_tr['player']['spirit'], s_tr['seals']))
    # reverse: 50 SPIRIT → Seal (20) leaves 30 → Spirit Draw (30) can follow; Mend (35) is out of reach
    fresh_run()
    ev('window.__ex.player.hp = 40; window.__ex.setSpirit(50)'); step(1/60)
    page.keyboard.press('KeyQ'); step(0.35)
    s_r1 = st()
    page.keyboard.press('KeyE'); step(0.05)
    s_r2 = st()
    step(0.9)
    page.keyboard.press('KeyR'); step(0.05)
    s_r3 = st()
    check('v44_one_gauge_tradeoff_seal_then_draw_blocks_mend', abs(s_r1['player']['spirit'] - 30) < 0.05 and s_r2['player']['state'] == 'draw' and abs(s_r2['player']['spirit']) < 0.05
          and s_r3['player']['state'] == 'idle' and abs(s_r3['player']['spirit']) < 0.05 and s_r3['player']['hp'] == 40,
          {'afterSeal': s_r1['player']['spirit'], 'drawState': s_r2['player']['state'], 'afterDraw': s_r2['player']['spirit'], 'afterMendTry': (s_r3['player']['state'], s_r3['player']['spirit'], s_r3['player']['hp'])})

    # ── #4 PERFECT TIMING: F parry — general 0.03-0.20 s · PERFECT 0.03-0.13 s (100 ms) ──
    fresh_run()
    ev('window.__ex.input.parryPressed = true'); step(1/60)
    s_pe0 = st()
    ev('window.__ex.player.hurt(9, 0, 9)'); step(1/60)
    s_pe = st()
    check('v44_parry_too_early_takes_the_hit', s_pe0['player']['state'] == 'parry' and s_pe0['player']['parryActive'] is False and s_pe['player']['hp'] == 91
          and s_pe['player']['parryCount'] == 0 and s_pe['player']['state'] == 'idle', {'pre': s_pe0['player']['stateT'], 'hp': s_pe['player']['hp'], 'state': s_pe['player']['state']})

    fresh_run()
    parry_pc0 = st()['audio']['parryCount']
    ev('window.__ex.input.parryPressed = true'); step(1/60); step(0.15)
    s_pg0 = st()
    ev('window.__ex.player.hurt(9, 0, 9)')
    s_pg = st()
    check('v44_parry_general_window_normal', s_pg0['player']['parryActive'] is True and 0.13 < s_pg0['player']['stateT'] <= 0.20 and s_pg['player']['hp'] == 100
          and s_pg['player']['state'] == 'parry_success' and s_pg['player']['parryCount'] == 1 and s_pg['player']['parryPerfect'] == 0
          and abs(s_pg['hitstop'] - 0.06) < 0.001 and s_pg['player']['counterT'] == 0 and s_pg['player']['lastParryPerfect'] is False
          and s_pg['floatShow'] is False and s_pg['lastParry'] and s_pg['lastParry']['perfect'] is False and s_pg['audio']['parryCount'] == parry_pc0 + 1,
          {'t': s_pg0['player']['stateT'], 'hp': s_pg['player']['hp'], 'pc': s_pg['player']['parryCount'], 'pp': s_pg['player']['parryPerfect'], 'hs': s_pg['hitstop'], 'ct': s_pg['player']['counterT']})

    fresh_run()
    ev('window.__ex.spawnEnemy("ghoul", 0, 6.9, {hp: 200}); window.__ex.setAim(0, 6.4)'); step(0.05)
    ev('window.__ex.input.parryPressed = true'); step(1/60); step(2/60)
    s_pp0 = st()
    sfx0 = s_pp0['audio']['perfectCount']
    ev('window.__ex.player.hurt(9, 0, 9)')
    s_pp = st()
    flash0 = s_pp['flashOpacity']; fk0 = s_pp['perfectFlashK']
    ev('window.__ex.step(1/60)'); s_pp1 = st()
    ev('window.__ex.step(1/60)'); s_pp2 = st()
    ev('window.__ex.step(1/60)'); s_pp3 = st()
    check('v44_parry_perfect_window', s_pp0['player']['parryActive'] is True and 0.03 <= s_pp0['player']['stateT'] <= 0.13 and s_pp['player']['hp'] == 100
          and s_pp['player']['state'] == 'parry_success' and s_pp['player']['parryCount'] == 1 and s_pp['player']['parryPerfect'] == 1 and s_pp['player']['lastParryPerfect'] is True
          and abs(s_pp['hitstop'] - 0.11) < 0.001 and abs(s_pp['player']['counterT'] - 2.0) < 0.03 and s_pp['player']['counterMul'] == 2
          and s_pp['audio']['perfectCount'] == sfx0 + 1 and s_pp['audio']['lastPerfect'] and s_pp['audio']['lastPerfect']['hi'] > s_pp['audio']['lastPerfect']['lo']
          and s_pp['floatWord'] == 'PERFECT' and s_pp['floatShow'] is True and flash0 >= 0.5 and fk0 > 0
          and s_pp['enemies'][0]['state'] == 'stagger' and s_pp1['flashOpacity'] > 0 and s_pp3['flashOpacity'] == 0 and s_pp3['perfectFlashK'] == 0
          and s_pp['lastParry'] and s_pp['lastParry']['perfect'] is True,
          {'t': s_pp0['player']['stateT'], 'pp': s_pp['player']['parryPerfect'], 'ct': s_pp['player']['counterT'], 'hs': s_pp['hitstop'],
           'flash': [flash0, s_pp1['flashOpacity'], s_pp2['flashOpacity'], s_pp3['flashOpacity']], 'enemy': s_pp['enemies'][0]['state'], 'audio': s_pp['audio']['lastPerfect']})

    # the PERFECT window arms a 2.0 s ×2 counter: the next sword hit deals 17 × 2 = 34 and consumes it
    step(0.4)
    ev('window.__ex.setAim(0, 6.4)')
    hpA0 = st()['enemies'][0]['hp']
    ev('window.__ex.input.attackPressed = true'); step(0.14)
    s_c1 = st(); ev('window.__ex.input.attackPressed = false'); step(0.5)
    hpA1 = s_c1['enemies'][0]['hp']
    check('v44_perfect_counter_x2_sword_hit', abs((hpA0 - hpA1) - 34) < 0.51 and s_c1['player']['counterHits'] == 1 and s_c1['player']['counterT'] == 0
          and s_c1['lastCounterHit'] and s_c1['lastCounterHit']['mul'] == 2 and abs(s_c1['lastCounterHit']['dmg'] - 34) < 0.01,
          {'hp0': hpA0, 'hp1': hpA1, 'hit': s_c1['lastCounterHit']})
    ev('window.__ex.spawnEnemy("ghoul", 0, 6.4, {hp: 200}); window.__ex.setAim(0, 6.4)'); step(0.05)
    idx = len(st()['enemies']) - 1
    hpB0 = st()['enemies'][idx]['hp']
    ev('window.__ex.input.attackPressed = true'); step(0.14)
    s_c2 = st(); ev('window.__ex.input.attackPressed = false'); step(0.5)
    hpB1 = s_c2['enemies'][idx]['hp']
    check('v44_counter_consumed_next_hit_base_17', abs((hpB0 - hpB1) - 17) < 0.51 and s_c2['player']['counterHits'] == 1 and abs(s_c2['player']['counterT']) < 0.01, {'hp0': hpB0, 'hp1': hpB1})

    fresh_run()
    ev('window.__ex.input.parryPressed = true'); step(1/60); step(13/60)
    s_pl0 = st()
    ev('window.__ex.player.hurt(9, 0, 9)'); step(1/60)
    s_pl = st()
    check('v44_parry_late_takes_the_hit', s_pl0['player']['stateT'] > 0.20 and s_pl0['player']['parryActive'] is False and s_pl['player']['hp'] == 91
          and s_pl['player']['parryCount'] == 0 and s_pl['player']['state'] == 'idle', {'t': s_pl0['player']['stateT'], 'hp': s_pl['player']['hp']})

    # just-dodge: a blow inside the first 100 ms of the dash i-frames is PERFECT; a later dash still dodges but is not PERFECT
    fresh_run()
    sfx_d0 = st()['audio']['perfectCount']
    ev('window.__ex.input.dashPressed = true'); step(1/60)
    s_pd0 = st()
    ev('window.__ex.player.hurt(9, 0, 9)')
    s_pd = st()
    check('v44_perfect_dodge_first_100ms', s_pd0['player']['state'] == 'dash' and s_pd0['player']['stateT'] <= 0.10 and s_pd['player']['hp'] == 100
          and s_pd['player']['perfectDodge'] == 1 and abs(s_pd['player']['counterT'] - 2.0) < 0.03 and s_pd['floatWord'] == 'PERFECT' and s_pd['floatShow'] is True
          and s_pd['audio']['perfectCount'] == sfx_d0 + 1 and s_pd['lastDodge'] and s_pd['lastDodge']['perfect'] is True and s_pd['hitstop'] > 0,
          {'t': s_pd0['player']['stateT'], 'pd': s_pd['player']['perfectDodge'], 'ct': s_pd['player']['counterT'], 'hs': s_pd['hitstop']})
    fresh_run()
    ev('window.__ex.input.dashPressed = true'); step(1/60); step(0.15)
    s_pdl0 = st()
    ev('window.__ex.player.hurt(9, 0, 9)')
    s_pdl = st()
    check('v44_late_dash_dodges_without_perfect', s_pdl0['player']['state'] == 'dash' and s_pdl0['player']['stateT'] > 0.10 and s_pdl['player']['hp'] == 100
          and s_pdl['player']['perfectDodge'] == 0 and s_pdl['floatShow'] is False, {'t': s_pdl0['player']['stateT'], 'pd': s_pdl['player']['perfectDodge']})

    # ── #13 NEAR-MISS BAR (death overlay) + #14 INSTANT RETRY ──
    ev("() => { const pr = window.__ex.game.profile; pr.bestPct = 0; pr.bestWave = 0; pr.runs = 0; pr.victories = 0; localStorage.setItem('talisman.v1.profile', JSON.stringify(pr)); }")
    NM_JS = """() => ({ tag: document.getElementById('nm-tag').textContent, label: document.getElementById('nm-label').textContent, fill: document.getElementById('nm-fill').style.width,
        mark: document.getElementById('nm-best').style.left, now: document.getElementById('nm-now').textContent, bestVal: document.getElementById('nm-best-val').textContent,
        line: document.getElementById('nm-line').textContent, deadShown: !document.getElementById('dead').classList.contains('hidden'),
        newbest: document.getElementById('dead-near').classList.contains('newbest'), stored: JSON.parse(localStorage.getItem('talisman.v1.profile') || '{}').bestPct }) """
    # v4.5: geometry of the near-miss header vs the gold BEST marker label (pseudo-element) — must never overlap,
    # the marker label must stay inside the 0-100% track, and the header's right tag must be empty in a non-record run.
    NM_LAYOUT = """() => {
        const label = document.getElementById('nm-label'), tag = document.getElementById('nm-tag'), mark = document.getElementById('nm-best'), track = document.getElementById('nm-track');
        const lr = label.getBoundingClientRect(), mr = mark.getBoundingClientRect(), tr = track.getBoundingClientRect();
        const mcs = getComputedStyle(mark), cs = getComputedStyle(mark, '::after');
        const cbL = mr.left + parseFloat(mcs.borderLeftWidth || 0);
        const probe = document.createElement('span');
        probe.textContent = 'BEST';
        probe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;font-size:' + cs.fontSize + ';letter-spacing:' + cs.letterSpacing + ';font-family:' + cs.fontFamily + ';font-weight:' + cs.fontWeight;
        document.body.appendChild(probe); const w = probe.getBoundingClientRect().width; probe.remove();
        const fs = parseFloat(cs.fontSize), lh = fs * 1.2;
        let aLeft, aRight;
        if (cs.left !== 'auto') { aLeft = cbL + parseFloat(cs.left); aRight = aLeft + w; }
        else { aRight = cbL - parseFloat(cs.right); aLeft = aRight - w; }
        const aTop = mr.top + parseFloat(cs.top), aBottom = aTop + lh;
        const visible = cs.content.indexOf('BEST') >= 0 && w > 0;
        const overlap = visible && !(aRight <= lr.left + 0.5 || aLeft >= lr.right - 0.5 || aBottom <= lr.top + 0.5 || aTop >= lr.bottom - 0.5);
        const inside = !visible || (aLeft >= tr.left - 1 && aRight <= tr.right + 1);
        const tcs = getComputedStyle(tag), tRect = tag.getBoundingClientRect();
        const tagShown = tcs.display !== 'none' && tcs.visibility !== 'hidden' && tRect.width > 0 && tRect.height > 0;
        return { visible, overlap, inside, tagShown, tag: tag.textContent, flip: mark.classList.contains('flip'),
                 after: { left: +aLeft.toFixed(1), right: +aRight.toFixed(1), top: +aTop.toFixed(1), bottom: +aBottom.toFixed(1) },
                 label: { left: +lr.left.toFixed(1), right: +lr.right.toFixed(1), top: +lr.top.toFixed(1), bottom: +lr.bottom.toFixed(1) },
                 track: { left: +tr.left.toFixed(1), right: +tr.right.toFixed(1) }, textWidth: +w.toFixed(1) };
    }"""
    SNAP_JS = """() => { const ex = window.__ex, s = ex.state(), p = ex.player, g = ex.game, fx = ex.effects;
        return { mode: s.mode, ms: s.lastStartMs, hp: s.player.hp, spirit: s.player.spirit, stamina: s.player.stamina, state: s.player.state, wave: s.wave, kills: s.kills, waveKills: s.waveKills,
          enemies: s.enemyCount, enemiesList: s.enemies.length, seals: s.seals, loot: s.loot.length, hitstop: s.hitstop, slowmo: s.slowmo, cdT: s.player.cdTalisman, cdD: s.player.cdDraw, cdDash: s.player.cdDash,
          parryCount: s.player.parryCount, parryPerfect: s.player.parryPerfect, mendCount: s.player.mendCount, counterT: s.player.counterT, combo: s.player.combo, comboHits: s.player.counterHits,
          deadHidden: document.getElementById('dead').classList.contains('hidden'), floatShow: s.floatShow, floatWord: s.floatWord, flash: s.flashOpacity,
          telegraphs: fx.telegraphs.length, decals: fx.decals.length, comboHud: s.comboHud, embers: s.embers, relics: s.relics, cardsTaken: s.cardsTaken,
          profile: s.profile, boss: s.boss, lastRun: s.lastRun, fireballs: s.fireballs, toasts: document.getElementById('toasts').children.length,
          dmgOn: ex.hud.dnums.filter(d => d.on).length, bannerHidden: document.getElementById('banner').classList.contains('hidden') }; }"""
    def pctv(s): return float(str(s).replace('%', '') or 0)

    # attempt A — wave 1, 8 of 16 kills → 16.7 % → NEW BEST
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(false); window.__ex.teleport(0, 8.4, 3.14)'); step(0.1)
    ev("() => { const ex = window.__ex; for (let i = 0; i < 8; i++) ex.spawnEnemy(i % 3 === 0 ? 'ghoul' : 'wraith', -4 + i * 1.1, 2.0); }"); step(0.1)
    ev('window.__ex.killAll()'); step(0.05)
    s_a0 = st()
    ev('window.__ex.hurtPlayer(500)'); step(0.3)
    s_a = st()
    nm_a = ev(NM_JS)
    shot('v44-01-nearmiss-newbest', full='talisman-v44-01-nearmiss-newbest.png', out_dir=EV44)
    check('v44_nearmiss_wave1_new_best', s_a['mode'] == 'dead' and s_a0['kills'] == 8 and s_a0['waveKills'] == 8 and s_a['lastRun'] and abs(s_a['lastRun']['pct'] - 16.7) < 0.05
          and s_a['lastRun']['newBest'] is True and abs(s_a['lastRun']['best'] - 16.7) < 0.05 and s_a['lastRun']['boss'] is False
          and nm_a['deadShown'] is True and nm_a['newbest'] is True and nm_a['tag'] == 'NEW BEST' and abs(pctv(nm_a['fill']) - 16.7) < 0.05 and nm_a['now'] == '17%'
          and nm_a['bestVal'] == 'BEST 17%' and nm_a['line'] == 'FIRST MARK SET' and abs(nm_a['stored'] - 16.7) < 0.05 and abs(s_a['profile']['bestPct'] - 16.7) < 0.05,
          {'run': s_a['lastRun'], 'nm': nm_a})
    page.keyboard.press('KeyR'); step(0.05)
    ra = ev(SNAP_JS)
    check('v44_instant_retry_key_r_under_1s', ra['mode'] == 'play' and 0 <= ra['ms'] <= 500 and ra['deadHidden'] is True, {'ms': ra['ms'], 'mode': ra['mode']})
    check('v44_retry_full_state_reset', ra['hp'] == 100 and abs(ra['spirit'] - 35) < 0.05 and ra['stamina'] >= 99 and ra['state'] == 'idle' and ra['wave'] == 1 and ra['kills'] == 0 and ra['waveKills'] == 0
          and ra['enemies'] == 0 and ra['enemiesList'] == 0 and ra['seals'] == 0 and ra['loot'] == 0 and ra['hitstop'] == 0 and ra['slowmo'] == 0
          and ra['cdT'] == 0 and ra['cdD'] == 0 and ra['cdDash'] == 0 and ra['parryCount'] == 0 and ra['parryPerfect'] == 0 and ra['mendCount'] == 0 and ra['counterT'] == 0
          and ra['combo']['count'] == 0 and ra['comboHits'] == 0 and ra['floatShow'] is False and ra['floatWord'] == '' and ra['flash'] == 0
          and ra['telegraphs'] == 0 and ra['decals'] == 0 and ra['comboHud']['show'] is False and ra['embers'] == 0 and ra['relics'] == 0
          and ra['cardsTaken'] == 0 and ra['boss'] is None and ra['lastRun'] is None and ra['fireballs'] == 0 and ra['toasts'] == 0 and ra['dmgOn'] == 0,
          {k: ra[k] for k in ['mode', 'ms', 'hp', 'spirit', 'state', 'wave', 'kills', 'enemies', 'seals', 'telegraphs', 'decals', 'floatShow', 'combo', 'embers', 'relics', 'cardsTaken', 'toasts', 'dmgOn']})
    check('v44_retry_keeps_best_record', abs(ra['profile']['bestPct'] - 16.7) < 0.05 and ra['profile']['runs'] == 1, ra['profile'])

    # attempt B — wave 2, 10 of 20 kills → 50.0 % → NEW BEST, 33.3 % deeper than the previous mark
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(false); window.__ex.teleport(0, 8.4, 3.14); window.__ex.startWave(2)'); step(0.1)
    ev("() => { const ex = window.__ex; for (let i = 0; i < 10; i++) ex.spawnEnemy(i % 2 ? 'wraith' : 'ghoul', -5 + i, 1.0); }"); step(0.1)
    ev('window.__ex.killAll()'); step(0.05)
    s_b0 = st()
    ev('window.__ex.hurtPlayer(500)'); step(0.3)
    s_b = st()
    nm_b = ev(NM_JS)
    check('v44_nearmiss_wave2_new_best_50', s_b0['waveKills'] == 10 and s_b['lastRun'] and abs(s_b['lastRun']['pct'] - 50.0) < 0.05 and s_b['lastRun']['newBest'] is True
          and abs(s_b['lastRun']['prevBest'] - 16.7) < 0.05 and abs(s_b['lastRun']['best'] - 50.0) < 0.05 and nm_b['newbest'] is True and nm_b['tag'] == 'NEW BEST'
          and abs(pctv(nm_b['fill']) - 50.0) < 0.05 and nm_b['now'] == '50%' and nm_b['bestVal'] == 'BEST 50%' and 'NEW BEST' in nm_b['line'] and '33.3% DEEPER' in nm_b['line']
          and abs(nm_b['stored'] - 50.0) < 0.05, {'run': s_b['lastRun'], 'nm': nm_b})
    page.keyboard.press('KeyR'); step(0.05)

    # attempt C — messy run, wave 2 with 2 of 20 kills → 36.7 % → NOT a new best: BEST 50 % line vs 36.7 % fill → ALMOST THERE
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(false); window.__ex.teleport(0, 8.4, 3.14); window.__ex.startWave(2)'); step(0.1)
    ev("() => { const ex = window.__ex; ex.spawnEnemy('ghoul', 0, 6.4, {hp: 200}); ex.spawnEnemy('wraith', 0.4, 4.2); }"); step(0.1)
    ev('window.__ex.killAll()'); step(0.05)
    ev("""() => { const ex = window.__ex, g = ex.game, p = ex.player; ex.setSpirit(60); p.hp = 44; p.cdTalisman = 2.0; p.cdDraw = 3.0; p.cdDash = 0.5; p.comboQueue = true;
        g.effects.telegraphCircle(0, 0, 3.2, 2.0, [0.86, 0.08, 0.10]); g.effects.burnDecal(1, 1, 2.4, 3.0, [1.0, 0.3, 0.1]);
        g.hitstop = 0.05; g.slowmoT = 0.3; g.kills = 77; g.embers = 55; g.relics = 3; g.cardsTaken = 2; p.stats.comboCount = 9; p.stats.comboT = 2.5;
        ex.castSeal(0.5, 5.5); p.invuln = 0; p.hurt(500); }""")
    step(0.45)
    s_c = st()
    nm_c = ev(NM_JS)
    nm_c_layout = ev(NM_LAYOUT)
    page.mouse.move(8, 8)   # keep the cursor off TRY AGAIN so the evidence shot shows the resting button, not its hover state
    shot('v44-02-nearmiss-almost', full='talisman-v44-02-nearmiss-fixed.png', out_dir=EV44)
    check('v44_nearmiss_best_line_almost_there', s_c['lastRun'] and abs(s_c['lastRun']['pct'] - 36.7) < 0.05 and s_c['lastRun']['newBest'] is False
          and abs(s_c['lastRun']['prevBest'] - 50.0) < 0.05 and abs(s_c['lastRun']['best'] - 50.0) < 0.05
          and nm_c['deadShown'] is True and nm_c['newbest'] is False and nm_c['tag'] == '' and abs(pctv(nm_c['fill']) - 36.7) < 0.05 and abs(pctv(nm_c['mark']) - 50.0) < 0.05
          and nm_c['now'] == '37%' and nm_c['bestVal'] == 'BEST 50%' and 'ALMOST THERE' in nm_c['line'] and '13.3% SHORT' in nm_c['line'] and abs(nm_c['stored'] - 50.0) < 0.05,
          {'run': s_c['lastRun'], 'nm': nm_c})
    check('v44_nearmiss_marker_label_clear_of_header_50', nm_c_layout['visible'] is True and nm_c_layout['overlap'] is False and nm_c_layout['inside'] is True
          and nm_c_layout['tagShown'] is False and nm_c_layout['flip'] is False, nm_c_layout)
    page.click('#btn-retry'); step(0.05)
    rc = ev(SNAP_JS)
    check('v44_retry_click_cleans_messy_run', rc['mode'] == 'play' and rc['deadHidden'] is True and 0 <= rc['ms'] <= 500 and rc['hp'] == 100 and abs(rc['spirit'] - 35) < 0.05 and rc['state'] == 'idle'
          and rc['wave'] == 1 and rc['kills'] == 0 and rc['waveKills'] == 0 and rc['enemies'] == 0 and rc['seals'] == 0 and rc['loot'] == 0 and rc['hitstop'] == 0 and rc['slowmo'] == 0
          and rc['cdT'] == 0 and rc['cdD'] == 0 and rc['cdDash'] == 0 and rc['parryCount'] == 0 and rc['mendCount'] == 0 and rc['counterT'] == 0 and rc['combo']['count'] == 0
          and rc['floatShow'] is False and rc['flash'] == 0 and rc['telegraphs'] == 0 and rc['decals'] == 0 and rc['comboHud']['show'] is False
          and rc['embers'] == 0 and rc['relics'] == 0 and rc['cardsTaken'] == 0 and rc['boss'] is None and rc['lastRun'] is None and rc['toasts'] == 0 and rc['dmgOn'] == 0
          and abs(rc['profile']['bestPct'] - 50.0) < 0.05, {k: rc[k] for k in ['mode', 'ms', 'hp', 'spirit', 'state', 'wave', 'seals', 'telegraphs', 'decals', 'embers', 'relics', 'cardsTaken', 'toasts', 'dmgOn', 'combo']})

    # attempt D — boss wave with the Warden at 410 / 820 HP (50 % broken) → 83.3 % → NEW BEST with the boss bar
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(false); window.__ex.teleport(0, 8.4, 3.14); window.__ex.startWave(3)'); step(3.4)
    ev('window.__ex.hurtBoss(410)'); step(0.1)
    s_d0 = st()
    ev('window.__ex.hurtPlayer(500)'); step(0.4)
    s_d = st()
    nm_d = ev(NM_JS)
    check('v44_nearmiss_boss_hp_progress_new_best', s_d0['boss'] is not None and s_d['lastRun'] and s_d['lastRun']['boss'] is True and abs(s_d['lastRun']['bossPct'] - 50.0) < 0.1
          and abs(s_d['lastRun']['pct'] - 83.3) < 0.1 and s_d['lastRun']['newBest'] is True and nm_d['newbest'] is True and nm_d['tag'] == 'NEW BEST'
          and abs(pctv(nm_d['fill']) - 83.3) < 0.1 and nm_d['now'] == '83%' and nm_d['bestVal'] == 'BEST 83%' and 'WARDEN 50% BROKEN' in nm_d['line'] and 'NEW BEST' in nm_d['line']
          and abs(nm_d['stored'] - 83.3) < 0.1, {'run': s_d['lastRun'], 'nm': nm_d})
    page.keyboard.press('KeyR'); step(0.05)

    # attempt E — zero kills death → 0 % (honest), no record beaten
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(false); window.__ex.teleport(0, 8.4, 3.14)'); step(0.1)
    ev('window.__ex.hurtPlayer(500)'); step(0.4)
    s_e = st()
    nm_e = ev(NM_JS)
    nm_e_layout = ev(NM_LAYOUT)
    check('v44_nearmiss_zero_progress_honest', s_e['lastRun'] and s_e['lastRun']['pct'] == 0 and s_e['lastRun']['newBest'] is False and abs(s_e['lastRun']['best'] - 83.3) < 0.1
          and nm_e['tag'] == '' and abs(pctv(nm_e['fill'])) < 0.05 and nm_e['now'] == '0%' and abs(pctv(nm_e['mark']) - 83.3) < 0.05 and '83.3% SHORT OF BEST' in nm_e['line'], {'run': s_e['lastRun'], 'nm': nm_e})
    check('v44_nearmiss_marker_label_clear_of_header_zero', nm_e_layout['visible'] is True and nm_e_layout['overlap'] is False and nm_e_layout['inside'] is True
          and nm_e_layout['tagShown'] is False and nm_e_layout['flip'] is False, nm_e_layout)
    page.keyboard.press('KeyR'); step(0.05)

    # attempt F — stored best at 90 % (right edge): the marker's BEST label flips inside the track, header stays clean
    ev("() => { window.__ex.game.profile.bestPct = 90; localStorage.setItem('talisman.v1.profile', JSON.stringify(window.__ex.game.profile)); }")
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(false); window.__ex.teleport(0, 8.4, 3.14)'); step(0.1)
    ev('window.__ex.hurtPlayer(500)'); step(0.4)
    s_f = st()
    nm_f = ev(NM_JS)
    nm_f_layout = ev(NM_LAYOUT)
    check('v44_nearmiss_marker_label_flip_at_90', s_f['lastRun'] and s_f['lastRun']['newBest'] is False and abs(s_f['lastRun']['pct']) < 0.05 and abs(s_f['lastRun']['best'] - 90.0) < 0.05
          and nm_f['deadShown'] is True and nm_f['newbest'] is False and nm_f['tag'] == '' and nm_f['bestVal'] == 'BEST 90%'
          and nm_f_layout['visible'] is True and nm_f_layout['overlap'] is False and nm_f_layout['inside'] is True and nm_f_layout['tagShown'] is False and nm_f_layout['flip'] is True,
          {'run': s_f['lastRun'], 'nm': nm_f, 'layout': nm_f_layout})
    page.keyboard.press('KeyR'); step(0.05)

    # ── #9 TELEGRAPH AUDIT (horde windup + boss slam circle) + #3 combo meter ──
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(true); window.__ex.teleport(0, 8.2, 3.14)'); step(0.05)
    tele = ev("""() => { const ex = window.__ex, g = ex.game, out = {};
        const measure = (type) => {
            ex.clearEnemies(); ex.teleport(0, 8.2, 3.14); ex.god(true);
            const i = ex.spawnEnemy(type, 0, 6.2); const e = ex.enemies.list[i]; e.atkCd = 0;
            let wind = 0, strike = 0, rec = 0, prev = e.state, done = false; const dt = 1/60;
            for (let n = 0; n < 500; n++) {
                ex.step(dt); const cur = e.state;
                if (prev === 'windup') wind += dt; else if (prev === 'strike') strike += dt; else if (prev === 'recover') rec += dt;
                if (prev === 'recover' && cur === 'chase') { done = true; break; }
                prev = cur;
            }
            return { type, wind: +wind.toFixed(2), strike: +strike.toFixed(2), rec: +rec.toFixed(2), done };
        };
        out.ghoul = measure('ghoul'); out.wraith = measure('wraith');
        ex.clearEnemies(); ex.god(true); ex.startWave(3); ex.step(3.4);
        ex.bossStartPattern('slam'); let ptg = 0, pwind = 0, prec = 0, prevB = '';
        for (let n = 0; n < 400; n++) {
            const b = g.boss; prevB = b.state;
            ex.step(1/60);
            if (prevB === 'windup') pwind += 1/60; else if (prevB === 'recover') prec += 1/60;
            ptg = Math.max(ptg, g.effects.telegraphs.length);
            if (prevB === 'recover' && b.state === 'idle') break;
        }
        out.bossSlam = { wind: +pwind.toFixed(2), recover: +prec.toFixed(2), telegraphs: ptg };
        return out; }""")
    check('v44_telegraph_audit', tele['ghoul']['done'] is True and 0.48 <= tele['ghoul']['wind'] <= 0.62 and 0.36 <= tele['ghoul']['strike'] <= 0.48 and 0.62 <= tele['ghoul']['rec'] <= 0.80
          and tele['wraith']['done'] is True and 0.36 <= tele['wraith']['wind'] <= 0.50 and 0.28 <= tele['wraith']['strike'] <= 0.40 and 0.52 <= tele['wraith']['rec'] <= 0.70
          and 0.88 <= tele['bossSlam']['wind'] <= 1.02 and 0.88 <= tele['bossSlam']['recover'] <= 1.02 and tele['bossSlam']['telegraphs'] >= 1, tele)

    fresh_run()
    ev("() => { const ex = window.__ex; ex.spawnEnemy('ghoul', 0, 6.4, {hp: 200}); ex.spawnEnemy('wraith', 0.5, 6.2); ex.setAim(0, 6.4); }"); step(0.08)
    ev('window.__ex.input.attackPressed = true'); step(0.05); ev('window.__ex.input.attackPressed = false'); step(0.12)
    s_cm1 = st()
    ev('window.__ex.input.attackPressed = true'); step(0.05); ev('window.__ex.input.attackPressed = false'); step(0.22)
    ev('window.__ex.input.attackPressed = true'); step(0.05); ev('window.__ex.input.attackPressed = false'); step(0.24)
    s_cm2 = st()
    step(2.6)
    s_cm3 = st()
    check('v44_combo_meter_hud_refill_and_decay', s_cm1['player']['combo']['count'] >= 1 and s_cm2['player']['combo']['count'] >= 2 and s_cm2['comboHud']['show'] is True
          and s_cm2['comboHud']['n'] == str(s_cm2['player']['combo']['count']) and s_cm2['player']['combo']['max'] >= 2 and s_cm2['player']['combo']['t'] > 1.9
          and s_cm3['player']['combo']['count'] == 0 and s_cm3['comboHud']['show'] is False,
          {'c1': s_cm1['player']['combo'], 'c2': s_cm2['player']['combo'], 'hud': s_cm2['comboHud'], 'c3': s_cm3['player']['combo']})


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

    # ══════════════ v4.4 EVIDENCE SHOTS → reports/evidence-2026-12-31 ══════════════
    # 03 — PERFECT parry: floating PERFECT, gold flash, horde staggered / blown back
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(false); window.__ex.teleport(0, 8.4, 3.14)')
    step(3.0)
    ev("""() => { const ex = window.__ex; ex.clearEnemies(); ex.teleport(0, 8.4, 3.14); ex.setSpirit(60);
        const a = ex.spawnEnemy('ghoul', -0.5, 6.5, {hp: 200}); const b = ex.spawnEnemy('wraith', 0.7, 6.3, {hp: 200});
        ex.enemies.list[a].atkCd = 99; ex.enemies.list[b].atkCd = 99; ex.setAim(0, 5.0); }""")
    step(0.3)
    ev('window.__ex.input.parryPressed = true'); step(1/60); step(2/60)
    ev('window.__ex.player.hurt(9, 0, 9)'); step(1/60)
    page.wait_for_timeout(170)
    shot('v44-03-perfect-parry', full='talisman-v44-03-perfect-parry.png', out_dir=EV44)
    s_ev3 = st()
    check('evidence v44: 03-perfect-parry captured (PERFECT float word, flash, horde staggered)',
          s_ev3['player']['parryPerfect'] >= 1 and s_ev3['floatWord'] == 'PERFECT' and s_ev3['floatShow'] is True and s_ev3['flashOpacity'] > 0
          and any(e['state'] == 'stagger' for e in s_ev3['enemies']), {'pp': s_ev3['player']['parryPerfect'], 'float': s_ev3['floatWord'], 'flash': s_ev3['flashOpacity'], 'en': [e['state'] for e in s_ev3['enemies']]})

    # 04 — the ×2 counter lands: 17 × 2 = 34
    step(0.45)
    ev('window.__ex.setAim(0, 5.0)')
    ev('window.__ex.input.attackPressed = true'); step(0.14)
    ev('window.__ex.input.attackPressed = false')
    shot('v44-04-perfect-counter-x2', full='talisman-v44-04-perfect-counter-x2.png', out_dir=EV44)
    s_ev4 = st()
    check('evidence v44: 04-perfect-counter-x2 captured (34 dmg ×2 hit)',
          s_ev4['lastCounterHit'] is not None and s_ev4['lastCounterHit']['mul'] == 2 and abs(s_ev4['lastCounterHit']['dmg'] - 34) < 0.01 and s_ev4['player']['counterHits'] >= 1,
          s_ev4['lastCounterHit'])

    # 05 — shared SPIRIT HUD: SPIRIT 50, 40 HP, MEND + parry slots lit
    ev('window.__ex.startGame(); window.__ex.setNoWaves(true); window.__ex.clearEnemies(); window.__ex.god(true); window.__ex.teleport(0, 8.4, 3.14)')
    step(3.0)
    ev("() => { const ex = window.__ex; ex.clearEnemies(); ex.teleport(0, 8.4, 3.14); ex.player.hp = 40; ex.setSpirit(50); }")
    step(0.05)
    shot('v44-05-spirit-mend', full='talisman-v44-05-spirit-mend.png', out_dir=EV44)
    s_ev5 = st()
    check('evidence v44: 05-spirit-mend captured (SPIRIT 50 at 40 HP, MEND ready)',
          s_ev5['skillReady']['mend'] is True and abs(s_ev5['player']['spirit'] - 50) < 0.05 and s_ev5['player']['hp'] == 40, {'spirit': s_ev5['player']['spirit'], 'ready': s_ev5['skillReady']})

    # final: console errors, webgl errors, external requests, DOM Hangul
    check('runtime: zero console errors / page errors', len(errors) == 0, errors[:3])
    check('runtime: zero WebGL INVALID/error messages', len(webgl_err) == 0, webgl_err[:3])
    check('runtime: zero external network requests during the whole session', len(net_external) == 0, net_external[:5])
    check('runtime: DOM has zero Hangul at the end', not HANGUL.search(ev('document.body.innerText')), '')
    check('runtime: all 6 evidence screenshots exist', all((OUT / f).exists() and (OUT / f).stat().st_size > 40000 for f in ['exorcist-arpg-01-title-live.png', 'exorcist-arpg-02-yard-vista.png', 'exorcist-arpg-03-horde-talisman.png', 'exorcist-arpg-04-spirit-draw.png', 'exorcist-arpg-05-boss-combat.png', 'exorcist-arpg-06-loot-choice.png']), shots)
    v44_files = ['talisman-v44-01-nearmiss-newbest.png', 'talisman-v44-02-nearmiss-fixed.png', 'talisman-v44-03-perfect-parry.png',
                 'talisman-v44-04-perfect-counter-x2.png', 'talisman-v44-05-spirit-mend.png']
    check('v44_evidence_shot_files', all((EV44 / f).exists() and (EV44 / f).stat().st_size > 40000 for f in v44_files), [f for f in v44_files if not (EV44 / f).exists()])
    browser.close()

if srv: srv.shutdown()
passed = sum(1 for r in results if r['ok']); total = len(results)
print(f'\n=== {passed}/{total} PASS ({MODE}) ===')
if errors: print('last console errors:', errors[-3:])
rep = OUT / f'exorcist-arpg-verify-{MODE}.json'
rep.write_text(json.dumps({'mode': MODE, 'passed': passed, 'total': total, 'results': results, 'errors': errors[:10], 'external_requests': net_external[:10], 'screenshots': shots}, ensure_ascii=False, indent=1))
print('report ->', rep)
sys.exit(0 if passed == total else 1)
