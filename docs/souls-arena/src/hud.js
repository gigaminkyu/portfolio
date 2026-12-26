// DOM HUD: player bars, boss bar + posture, cinematic banner, context prompt, start/end screens.
export class Hud {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      hpFill: $('hpFill'), hpGhost: $('hpGhost'), staminaFill: $('staminaFill'),
      estusCount: $('estusCount'), estusBox: $('estusBox'),
      hudBoss: $('hudBoss'), bossFill: $('bossFill'), bossGhost: $('bossGhost'),
      postureFill: $('postureFill'), bossStatus: $('bossStatus'), postureBar: $('postureFill')?.parentElement,
      banner: $('banner'), bannerMain: $('bannerMain'), bannerSub: $('bannerSub'),
      prompt: $('prompt'), legend: $('legend'),
      startScreen: $('startScreen'), endScreen: $('endScreen'),
      endEyebrow: $('endEyebrow'), endTitle: $('endTitle'), endSub: $('endSub'), endStats: $('endStats'),
      pausedNote: $('pausedNote'), hurtFlash: $('hurtFlash'),
    };
    this.hpGhost = 100; this.bossGhost = 1000;
    this.bannerT = 0;
    this.flash = 0;
    this.bossVisible = false;
  }

  setPlayer(p) {
    const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
    this.el.hpFill.style.width = hpPct.toFixed(1) + '%';
    const stPct = Math.max(0, Math.min(100, (p.stamina / p.maxStamina) * 100));
    this.el.staminaFill.style.width = stPct.toFixed(1) + '%';
    this.el.staminaFill.parentElement.classList.toggle('empty', p.stamina <= 0.5);
    this.el.estusCount.textContent = '× ' + p.estus;
    this.el.estusBox.classList.toggle('empty', p.estus <= 0);
    this.hpTarget = hpPct;
  }

  setBoss(b) {
    if (b.visible !== this.bossVisible) {
      this.bossVisible = b.visible;
      this.el.hudBoss.hidden = !b.visible;
      if (b.visible) { this.bossGhost = Math.max(0, Math.min(100, (b.hp / b.maxHp) * 100)); }
    }
    const pct = Math.max(0, Math.min(100, (b.hp / b.maxHp) * 100));
    this.el.bossFill.style.width = pct.toFixed(1) + '%';
    this.bossTarget = pct;
    this.el.postureFill.style.width = Math.max(0, Math.min(100, b.posture)).toFixed(1) + '%';
    this.el.postureBar.classList.toggle('full', b.posture >= 99);
    this.el.bossStatus.textContent = b.status || '';
  }

  banner(main, sub = '', kind = 'bone', dur = 1.7, small = false) {
    const b = this.el.banner;
    this.el.bannerMain.textContent = main;
    this.el.bannerSub.textContent = sub;
    b.className = 'banner show ' + kind + (small ? ' small' : '');
    this.bannerT = dur;
  }

  hideBanner() { this.el.banner.className = 'banner'; this.bannerT = 0; }

  prompt(text) {
    if (!text) { this.el.prompt.hidden = true; return; }
    this.el.prompt.hidden = false;
    this.el.prompt.textContent = text;
  }

  hurt(strength = 0.8) { this.flash = Math.max(this.flash, strength); }

  setStart(v) {
    this.el.startScreen.classList.toggle('out', !v);
    if (v) this.el.startScreen.hidden = false;
    else setTimeout(() => { if (this.el.startScreen.classList.contains('out')) this.el.startScreen.hidden = true; }, 750);
  }

  setEnd(kind, stats) {
    const s = this.el.endScreen;
    if (!kind) { s.hidden = true; s.className = 'screen end'; return; }
    s.hidden = false;
    s.className = 'screen end' + (kind === 'win' ? ' win' : '');
    if (kind === 'win') {
      this.el.endEyebrow.textContent = 'THE PILLAR WARDEN HAS FALLEN';
      this.el.endTitle.textContent = 'WARDEN FELLED';
      this.el.endSub.textContent = '기둥의 파수꾼을 쓰러뜨렸다';
    } else {
      this.el.endEyebrow.textContent = 'THE ARENA CLAIMS ANOTHER';
      this.el.endTitle.textContent = 'YOU DIED';
      this.el.endSub.textContent = '아직 쓰러지지 않았다';
    }
    if (stats) {
      this.el.endStats.innerHTML =
        `<div><b>${stats.time.toFixed(1)}s</b>전투 시간</div>` +
        `<div><b>${stats.parries}</b>패링</div>` +
        `<div><b>${stats.pillars}</b>부순 기둥</div>` +
        `<div><b>${stats.debris}</b>파편</div>`;
    }
  }

  setPaused(v) { this.el.pausedNote.hidden = !v; }
  toggleLegend() { this.el.legend.classList.toggle('hidden'); }

  update(dt) {
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.el.banner.className = 'banner';
    }
    if (this.hpTarget !== undefined) {
      if (this.hpGhost < this.hpTarget) this.hpGhost = this.hpTarget;
      else this.hpGhost += (this.hpTarget - this.hpGhost) * (1 - Math.exp(-1.1 * dt));
      this.el.hpGhost.style.width = Math.max(0, Math.min(100, this.hpGhost)).toFixed(1) + '%';
    }
    if (this.bossTarget !== undefined) {
      if (this.bossGhost < this.bossTarget) this.bossGhost = this.bossTarget;
      else this.bossGhost += (this.bossTarget - this.bossGhost) * (1 - Math.exp(-0.9 * dt));
      this.el.bossGhost.style.width = Math.max(0, Math.min(100, this.bossGhost)).toFixed(1) + '%';
    }
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 2.4);
      this.el.hurtFlash.style.opacity = (this.flash * 0.9).toFixed(3);
    }
  }

  resetTransient() {
    this.hideBanner();
    this.prompt(null);
    this.flash = 0;
    this.el.hurtFlash.style.opacity = '0';
    this.hpGhost = this.hpTarget ?? 100;
    this.el.hpGhost.style.width = (this.hpGhost ?? 100) + '%';
  }
}
