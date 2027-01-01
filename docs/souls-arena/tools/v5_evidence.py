#!/usr/bin/env python3
"""v5.0 evidence capture: in-game action frames (1280x720, High) → contact sheet, hero cuts, v4.5↔v5.0 comparison.

  python3 tools/v5_evidence.py

Outputs to /workspace/reports/evidence-2027-01-01/:
  v5-frames/*.png
  souls-v50-action-sheet.png          (contact sheet of every action / boss telegraph / dopamine beat)
  souls-v50-01-combo3-impact.png      hero 1
  souls-v50-02-perfect-parry.png      hero 2
  souls-v50-03-boss-slam-telegraph.png hero 3
  souls-v50-04-riposte-220.png        dopamine
  souls-v50-05-stagger-gold-lockon.png
  souls-v50-compare-v45-vs-v50.png    (v4.5 rigid GLB  |  v5.0 skeletal, same sunder slam moment)
"""
import functools, http.server, json, os, pathlib, socketserver, threading, time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path('/workspace/work/souls-arena')
EV = pathlib.Path('/workspace/reports/evidence-2027-01-01'); EV.mkdir(parents=True, exist_ok=True)
FR = EV / 'v5-frames'; FR.mkdir(parents=True, exist_ok=True)
PORT = 8895
ARGS = ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        "--disable-gpu-sandbox", "--disable-gpu-watchdog", "--autoplay-policy=no-user-gesture-required", "--disable-dev-shm-usage"]
ENV = dict(os.environ); ENV['TMPDIR'] = '/workspace/.chrome-tmp'; os.makedirs('/workspace/.chrome-tmp', exist_ok=True)
if os.path.isdir('/workspace/.pklibs/usr/lib/x86_64-linux-gnu'):
    ENV['LD_LIBRARY_PATH'] = '/workspace/.pklibs/usr/lib/x86_64-linux-gnu'


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store'); super().end_headers()


class S(socketserver.ThreadingTCPServer):
    allow_reuse_address = True; daemon_threads = True


HELPER = r"""() => {
  const d = window.__SOULS_DEBUG__, g = d.game;
  window.__V5S = {
    d, g,
    reset(px, pz, bx, bz, opts = {}) {
      d.setQuality('high'); d.setOverview(false); g.reset(); d.hideBanner(); g.pause(); g.bannerCd = 99; g.boss.cooldown = 999;
      g.introActive = false; document.body.classList.remove('intro', 'epilogue', 'killcam-on', 'letterbox-on', 'ended');
      g.player.pos.set(px, 0, pz); g.player.yaw = Math.PI; g.player.stamina = 100; g.player.ember = opts.ember || 0; g.player.hp = opts.hp || g.player.maxHp;
      g.boss.pos.set(bx, 0, bz); g.boss.yaw = opts.bossYaw !== undefined ? opts.bossYaw : 0; g.boss.state = 'idle'; g.boss.stateT = 0; g.boss.stateDur = 0; g.boss.hp = opts.bossHp || g.boss.maxHp; g.boss.phase = opts.phase || 1; g.boss.posture = 0;
      d.setCameraOcclusion(false);
      g.lockOn = !!opts.lock; g._camInit = false; g.camYaw = opts.yaw === undefined ? 0.6 : opts.yaw; g.camPitch = opts.pitch === undefined ? 0.15 : opts.pitch; g.camDistOverride = opts.dist || 5.8;
      g.input.x = 0; g.input.y = 0;
      for (const id of ['subtitle', 'inscription']) { const el = document.getElementById(id); if (el) { el.classList.remove('show'); el.textContent = ''; } }
      g.step(1/60); g.step(1/60);
    },
    cam(yaw, pitch, dist) { const g = this.g; g.camYaw = yaw; g.camPitch = pitch; g.camDistOverride = dist; g._camInit = false; },
    hit(target, max = 60) { const g = this.g; const c0 = g.counters.hitCount; let n = 0; while (g.counters.hitCount <= c0 && n++ < max) g.step(1/60); return g.counters.hitCount > c0; },
    finish() { const d = this.d, g = this.g; try { d.hideBanner(); const b = document.getElementById('banner'); if (b) { b.style.transition = 'none'; b.style.opacity = '0'; } } catch (e) {} d.renderOnce(); return true; },
  };
  return true;
}"""

SHOTS = [
    # name, js body (S = window.__V5S, g = S.g, d = S.d) — player shots: camera front-left quarter of the Fallen (dist 4.6)
    ('01_p_combo1_impact', "S.reset(0, 0, 0, -3.1, {yaw: 2.05, pitch: 0.11, dist: 4.6}); d.attackLight(); S.hit(); S.finish();"),
    ('02_p_combo2_impact', "S.reset(0, 0, 0, -3.1, {yaw: 2.05, pitch: 0.11, dist: 4.6}); d.attackLight(); S.hit(); for (let i=0;i<14;i++) g.step(1/60); d.attackLight(); S.hit(); S.finish();"),
    ('03_p_combo3_impact', "S.reset(0, 0, 0, -3.1, {yaw: 2.05, pitch: 0.11, dist: 4.6}); d.attackLight(); S.hit(); for (let i=0;i<14;i++) g.step(1/60); d.attackLight(); S.hit(); for (let i=0;i<14;i++) g.step(1/60); d.attackLight(); S.hit(); S.finish();"),
    ('04_p_combo3_windup', "S.reset(0, 0, 0, -3.1, {yaw: 2.05, pitch: 0.11, dist: 4.6}); d.attackLight(); S.hit(); for (let i=0;i<14;i++) g.step(1/60); d.attackLight(); S.hit(); for (let i=0;i<14;i++) g.step(1/60); d.attackLight(); for (let i=0;i<8;i++) g.step(1/60); S.finish();"),
    ('05_p_heavy_impact', "S.reset(0, 0, 0, -3.1, {yaw: 2.05, pitch: 0.11, dist: 4.6}); d.attackHeavy(); S.hit(); S.finish();"),
    ('06_p_sunder_apex', "S.reset(0, 0, 0, -3.1, {yaw: 2.05, pitch: 0.09, dist: 4.8}); g.startSunder(); for (let i=0;i<13;i++) g.step(1/60); S.finish();"),
    ('07_p_sunder_impact', "S.reset(0, 0, 0, -3.1, {yaw: 2.05, pitch: 0.09, dist: 4.8}); g.startSunder(); S.hit(); S.finish();"),
    ('08_p_roll_mid', "S.reset(0, 1.2, 0, -7.0, {yaw: 2.1, pitch: 0.09, dist: 4.4}); d.dodge(); for (let i=0;i<13;i++) g.step(1/60); S.finish();"),
    ('09_p_roll_slash', "S.reset(0, 0, 0, -3.1, {yaw: 2.05, pitch: 0.10, dist: 4.6}); d.dodge(); for (let i=0;i<13;i++) g.step(1/60); d.attackLight(); S.hit(); S.finish();"),
    ('10_p_parry_guard', "S.reset(0, 0, 0, -3.0, {yaw: 2.1, pitch: 0.11, dist: 4.6, bossYaw: 0}); g.player.yaw = Math.atan2(g.boss.pos.x - g.player.pos.x, g.boss.pos.z - g.player.pos.z); d.pressParry(); for (let i=0;i<4;i++) g.step(1/60); S.finish();"),
    ('11_p_perfect_parry', "S.reset(0, 0, 0, -3.0, {yaw: 2.1, pitch: 0.18, dist: 6.4}); g.boss.posture = 20; g.player.yaw = Math.atan2(g.boss.pos.x - g.player.pos.x, g.boss.pos.z - g.player.pos.z); d.advanceN(20); d.pressParry(); g.step(1/60); g.step(1/60); g.step(1/60); g.bossAttackPlayer(22, {x:0, z:1}, 0.3, {parryable:true, source:'sweep'}); g.step(1/60); S.finish();"),
    ('12_p_riposte_220', "S.reset(0, 0, 0, -3.0, {yaw: 2.1, pitch: 0.11, dist: 4.8}); g.boss.posture = 20; g.player.yaw = Math.atan2(g.boss.pos.x - g.player.pos.x, g.boss.pos.z - g.player.pos.z); d.advanceN(20); d.pressParry(); g.step(1/60); g.step(1/60); g.step(1/60); g.bossAttackPlayer(22, {x:0, z:1}, 0.3, {parryable:true, source:'sweep'}); g.step(1/60); for (let i=0;i<16;i++) g.step(1/60); d.attackLight(); S.hit(90); S.finish();"),
    ('13_p_cinder_arc', "S.reset(0, 0, 0, -3.1, {yaw: 2.05, pitch: 0.11, dist: 4.8, ember: 100}); d.cinder(); S.hit(); S.finish();"),
    ('14_p_lance_dash', "S.reset(0, 1.4, 0, -3.1, {yaw: 2.05, pitch: 0.09, dist: 5.0, ember: 100}); d.lance(); S.hit(80); S.finish();"),
    ('15_p_thrust', "S.reset(0, 0, 0, -3.1, {yaw: 2.05, pitch: 0.10, dist: 4.6}); g.startThrust(); S.hit(); S.finish();"),
    # boss shots: camera behind the Fallen (souls-like framing), boss facing the player
    ('16_b_sweep_tele', "S.reset(1.0, 3.4, -0.2, 0.2, {yaw: 0.22, pitch: 0.10, dist: 9.4, bossYaw: 0.36}); g.boss.state='sweep_tele'; g.boss.stateT=0; g.boss.stateDur=1.15; for (let i=0;i<44;i++) g.step(1/60); S.finish();"),
    ('17_b_sweep_hit', "S.reset(1.0, 3.4, -0.2, 0.2, {yaw: 0.22, pitch: 0.10, dist: 9.4, bossYaw: 0.36}); g.boss.state='sweep_tele'; g.boss.stateT=0; g.boss.stateDur=1.15; for (let i=0;i<44;i++) g.step(1/60); g.boss.state='sweep_hit'; g.boss.stateT=0; g.boss.stateDur=0.30; g.boss.hitApplied=true; for (let i=0;i<4;i++) g.step(1/60); S.finish();"),
    ('18_b_slam_tele', "S.reset(1.0, 3.4, -0.2, 0.2, {yaw: 0.22, pitch: 0.08, dist: 9.8, bossYaw: 0.36}); g.boss.state='slam_tele'; g.boss.stateT=0; g.boss.stateDur=0.9; g.boss.atkPoint.set(0.9, 0, 2.6); for (let i=0;i<42;i++) g.step(1/60); S.finish();"),
    ('19_b_slam_hit', "S.reset(1.0, 3.4, -0.2, 0.2, {yaw: 0.22, pitch: 0.08, dist: 9.8, bossYaw: 0.36}); g.boss.state='slam_tele'; g.boss.stateT=0; g.boss.stateDur=0.9; g.boss.atkPoint.set(0.9, 0, 2.6); for (let i=0;i<42;i++) g.step(1/60); g.boss.state='slam_hit'; g.boss.stateT=0; g.boss.stateDur=0.45; g.boss.hitApplied=true; for (let i=0;i<5;i++) g.step(1/60); S.finish();"),
    ('20_b_phase_kneel', "S.reset(1.0, 3.4, -0.2, 0.2, {yaw: 0.22, pitch: 0.10, dist: 9.4, bossYaw: 0.36}); g.boss.state='phase_shift'; g.boss.stateT=0; g.boss.stateDur=1.6; for (let i=0;i<20;i++) g.step(1/60); S.finish();"),
    ('21_b_phase_roar', "S.reset(1.0, 3.4, -0.2, 0.2, {yaw: 0.22, pitch: 0.10, dist: 9.4, bossYaw: 0.36, phase: 2}); g.boss.state='phase_shift'; g.boss.stateT=0; g.boss.stateDur=1.6; for (let i=0;i<40;i++) g.step(1/60); S.finish();"),
    ('22_b_stagger_lockon', "S.reset(0.2, 1.6, -0.1, -2.2, {yaw: 0.08, pitch: 0.12, dist: 6.4, lock: true}); g.boss.state='stagger'; g.boss.stateT=0; g.boss.stateDur=2.0; for (let i=0;i<26;i++) g.step(1/60); S.finish();"),
    ('23_b_whirl_tele', "S.reset(1.0, 3.6, -0.2, 0.2, {yaw: 0.22, pitch: 0.10, dist: 9.6, bossYaw: 0.36}); g.boss.state='whirl_tele'; g.boss.stateT=0; g.boss.stateDur=0.9; for (let i=0;i<46;i++) g.step(1/60); S.finish();"),
    ('25_sunder_gameplay_cam', "S.reset(0, 1.9, 0, -1.2, {lock: true, pitch: 0.19, dist: 7.9, ember: 100}); g.player.yaw = Math.atan2(g.boss.pos.x - g.player.pos.x, g.boss.pos.z - g.player.pos.z); d.advanceN(30); g.startSunder(); S.hit(); S.finish();"),
    ('24_p_death_slayed', "S.reset(0, 0, 0, -3.1, {yaw: 2.05, pitch: 0.10, dist: 5.2, bossHp: 1}); g.lastStandUsed = true; g.boss.phase = 2; g.player.yaw = Math.atan2(g.boss.pos.x - g.player.pos.x, g.boss.pos.z - g.player.pos.z); d.attackLight(); S.hit(); for (let i=0;i<26;i++) g.step(1/60); S.finish();"),
]


def main():
    srv = S(('127.0.0.1', PORT), functools.partial(Q, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    meta = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=ARGS, env=ENV)
        page = browser.new_page(viewport={'width': 1280, 'height': 720})
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(f'http://127.0.0.1:{PORT}/index.html?tutorial=0', wait_until='load')
        page.wait_for_function("() => window.__SOULS_DEBUG__ && window.__SOULS_DEBUG__.ready()", timeout=120000)
        page.evaluate("() => { const d = window.__SOULS_DEBUG__; d.start(); d.pause(); }")
        page.evaluate(HELPER)
        for name, js in SHOTS:
            try:
                page.evaluate("() => { const S = window.__V5S, g = S.g, d = S.d; " + js + " }")
            except Exception as e:
                print('ERR', name, str(e)[:200]); continue
            page.wait_for_timeout(260)
            try:
                page.evaluate("() => window.__SOULS_DEBUG__.renderOnce()")
            except Exception:
                pass
            page.wait_for_timeout(220)
            path = FR / (name + '.png')
            for attempt in range(3):
                try:
                    page.screenshot(path=str(path)); break
                except Exception:
                    page.wait_for_timeout(400)
            info = page.evaluate("() => { const g = window.__SOULS_DEBUG__.game; return { ps: g.player.state, pclip: g.playerRig.anim.clip, bs: g.boss.state, bclip: g.bossRig.anim.clip, hp: g.boss.hp, hit: g.counters.hitCount, combo: g.comboCount, label: g.comboLabel, killcam: !!g.killcam.active }; }")
            meta[name] = {'bytes': path.stat().st_size if path.exists() else 0, **info}
            print(name, meta[name])
        print('ERRS', errs[:4])
        browser.close()
    srv.shutdown()
    json.dump(meta, open(EV / 'souls-v50-evidence-meta.json', 'w'), indent=1)

    # ---------------- compose: contact sheet + hero cuts + comparison
    from PIL import Image, ImageDraw, ImageFont
    def font(sz):
        for fp in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'):
            if os.path.exists(fp):
                try: return ImageFont.truetype(fp, sz)
                except Exception: pass
        return ImageFont.load_default()

    labels = {
        '01_p_combo1_impact': 'FALLEN · J1 horizontal cut · IMPACT (hitstop+sparks)',
        '02_p_combo2_impact': 'FALLEN · J2 backhand · IMPACT (combo x2)',
        '03_p_combo3_impact': 'FALLEN · J3 overhead hammer · IMPACT',
        '04_p_combo3_windup': 'FALLEN · J3 windup (both hands overhead)',
        '05_p_heavy_impact': 'FALLEN · K heavy diagonal cleave · IMPACT',
        '06_p_sunder_apex': 'FALLEN · SUNDER SLAM airborne apex',
        '07_p_sunder_impact': 'FALLEN · SUNDER SLAM landing · IMPACT',
        '08_p_roll_mid': 'FALLEN · dodge ROLL (somersault mid-air)',
        '09_p_roll_slash': 'FALLEN · ROLL SLASH rising cut · IMPACT',
        '10_p_parry_guard': 'FALLEN · PARRY guard (shield braced)',
        '11_p_perfect_parry': 'FALLEN · PERFECT PARRY (gold ring + PERFECT)',
        '12_p_riposte_220': 'FALLEN · RIPOSTE x2 (PERFECT counter 220)',
        '13_p_cinder_arc': 'FALLEN · E CINDER ARC fire sweep · IMPACT',
        '14_p_lance_dash': 'FALLEN · Q LANCE DASH low lunge · IMPACT',
        '15_p_thrust': 'FALLEN · EMBER THRUST · IMPACT',
        '16_b_sweep_tele': 'WARDEN · SWEEP telegraph (coil, blade drawn back)',
        '17_b_sweep_hit': 'WARDEN · SWEEP hit (giant horizontal cleave)',
        '18_b_slam_tele': 'WARDEN · SLAM telegraph (greatsword overhead)',
        '19_b_slam_hit': 'WARDEN · SLAM hit (folds forward, blade to stone)',
        '20_b_phase_kneel': 'WARDEN · PHASE SHIFT — crashes to one knee',
        '21_b_phase_roar': 'WARDEN · EMBER UNBOUND roar (head back, arms wide)',
        '22_b_stagger_lockon': 'WARDEN · STAGGERED (one knee, gold lock-on)',
        '23_b_whirl_tele': 'WARDEN · WHIRL telegraph (arms wide, blade level)',
        '24_p_death_slayed': 'SLAYED · killcam (Warden felled)',
        '25_sunder_gameplay_cam': 'FALLEN · SUNDER SLAM impact (gameplay lock-on camera)',
    }
    cols, tw, th = 4, 480, 270
    names = [n for n, _ in SHOTS if (FR / (n + '.png')).exists() and meta.get(n, {}).get('bytes', 0) > 30000]
    rows = (len(names) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * tw, rows * (th + 30)), (10, 10, 14))
    dr = ImageDraw.Draw(sheet); f = font(15)
    for i, n in enumerate(names):
        im = Image.open(FR / (n + '.png')).convert('RGB').resize((tw, th), Image.LANCZOS)
        x, y = (i % cols) * tw, (i // cols) * (th + 30)
        sheet.paste(im, (x, y + 30))
        dr.text((x + 8, y + 6), labels.get(n, n), fill=(232, 208, 150), font=f)
    sheet.save(EV / 'souls-v50-action-sheet.png')
    print('sheet', EV / 'souls-v50-action-sheet.png', sheet.size)

    hero = [('03_p_combo3_impact', 'souls-v50-01-combo3-impact.png'),
            ('11_p_perfect_parry', 'souls-v50-02-perfect-parry.png'),
            ('18_b_slam_tele', 'souls-v50-03-boss-slam-telegraph.png'),
            ('12_p_riposte_220', 'souls-v50-04-riposte-220.png'),
            ('22_b_stagger_lockon', 'souls-v50-05-stagger-gold-lockon.png')]
    for src, dst in hero:
        if (FR / (src + '.png')).exists():
            Image.open(FR / (src + '.png')).save(EV / dst)

    # v4.5 rigid vs v5.0 skeletal comparison — same sunder slam beat
    v45 = EV / 'day1-v45-short-02.3s-sunder-slam.png'
    v50 = FR / '25_sunder_gameplay_cam.png'
    if v45.exists() and v50.exists():
        a = Image.open(v45).convert('RGB'); b = Image.open(v50).convert('RGB')
        W, H = 1280, 720
        a = a.resize((W, int(a.height * W / a.width)), Image.LANCZOS).crop((0, 0, W, H)) if a.width != W else a.crop((0, 0, W, min(H, a.height)))
        b = b.resize((W, H), Image.LANCZOS)
        cmpimg = Image.new('RGB', (W, H), (8, 8, 12))
        cmpimg.paste(a.crop((0, 0, W, H)) if a.height >= H else a.resize((W, H)), (0, 0))
        cmpimg.paste(b, (W, 0))
        cmpimg = cmpimg.resize((W, H // 2), Image.LANCZOS) if False else cmpimg
        # side by side, each 640 wide
        left = a.resize((W, H)).resize((640, 360), Image.LANCZOS); right = b.resize((640, 360), Image.LANCZOS)
        out = Image.new('RGB', (1282, 360 + 44), (10, 10, 14))
        out.paste(left, (0, 44)); out.paste(right, (642, 44))
        d2 = ImageDraw.Draw(out); f2 = font(20)
        d2.text((12, 10), 'v4.5  |  rigid static GLB (whole body tilted, no limb motion)', fill=(235, 120, 100), font=f2)
        d2.text((654, 10), 'v5.0  |  65-bone skeleton + SUNDER SLAM clip (hit frame)', fill=(240, 210, 140), font=f2)
        out.save(EV / 'souls-v50-compare-v45-vs-v50.png')
        print('compare written')


if __name__ == '__main__':
    main()
