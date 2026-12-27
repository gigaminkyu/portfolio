// DOM HUD: player bars (+ EMBER gauge), boss bar + posture, E/Q skill slots, combo/chain counter,
// cinematic banner, context prompt, start/end screens.
export class Hud {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      hpFill: $('hpFill'), hpGhost: $('hpGhost'), staminaFill: $('staminaFill'),
      estusCount: $('estusCount'), estusBox: $('estusBox'),
      emberFill: $('emberFill'), emberVal: $('emberVal'), emberBar: $('emberBar'),
      skillE: $('skillE'), skillQ: $('skillQ'), cdE: $('cdE'), cdQ: $('cdQ'),
      skillBar: $('skillBar'),
      combo: $('comboCounter'), comboHits: $('comboHits'), comboName: $('comboName'), comboChain: $('comboChain'),
      hudBoss: $('hudBoss'), bossFill: $('bossFill'), bossGhost: $('bossGhost'),
      postureFill: $('postureFill'), bossStatus: $('bossStatus'), postureBar: $('postureFill')?.parentElement,
      banner: $('banner'), bannerMain: $('bannerMain'), bannerSub: $('bannerSub'),
      prompt: $('prompt'), legend: $('legend'),
      startScreen: $('startScreen'), endScreen: $('endScreen'),
      endEyebrow: $('endEyebrow'), endTitle: $('endTitle'), endSub: $('endSub'), endStats: $('endStats'),
      pausedNote: $('pausedNote'), hurtFlash: $('hurtFlash'),
      touchE: document.querySelector('.tbtn[data-act="cinder"]'),
      touchQ: document.querySelector('.tbtn[data-act="lance"]'),
    };
    this.hpGhost = 100; this.bossGhost = 1000;
    this.bannerT = 0;
    this.flash = 0;
    this.bossVisible = false;
    this._comboShow = false; this._comboHitsText = ''; this._comboLabel = '\u0000'; this._chainText = '\u0000';
    this._skillState = '';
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
    if (p.ember !== undefined) {
      const ePct = Math.max(0, Math.min(100, (p.ember / (p.emberMax || 100)) * 100));
      if (this.el.emberFill) this.el.emberFill.style.width = ePct.toFixed(1) + '%';
      if (this.el.emberVal) this.el.emberVal.textContent = String(Math.round(p.ember));
      if (this.el.emberBar) {
        this.el.emberBar.classList.toggle('ready', p.ember >= 40);
        this.el.emberBar.classList.toggle('full', p.ember >= 99.5);
      }
    }
  }

  setSkills(s) {
    const ep = s.eMaxCd > 0 ? Math.max(0, Math.min(1, s.eCd / s.eMaxCd)) : 0;
    const qp = s.qMaxCd > 0 ? Math.max(0, Math.min(1, s.qCd / s.qMaxCd)) : 0;
    if (this.el.cdE) this.el.cdE.style.height = (ep * 100).toFixed(1) + '%';
    if (this.el.cdQ) this.el.cdQ.style.height = (qp * 100).toFixed(1) + '%';
    const state = (s.eReady ? '1' : '0') + (s.qReady ? '1' : '0') + (s.eCd > 0 ? '1' : '0') + (s.qCd > 0 ? '1' : '0');
    if (state !== this._skillState) {
      this._skillState = state;
      if (this.el.skillE) { this.el.skillE.classList.toggle('ready', !!s.eReady); this.el.skillE.classList.toggle('cooling', s.eCd > 0); this.el.skillE.classList.toggle('low', !s.eReady && !(s.eCd > 0)); }
      if (this.el.skillQ) { this.el.skillQ.classList.toggle('ready', !!s.qReady); this.el.skillQ.classList.toggle('cooling', s.qCd > 0); this.el.skillQ.classList.toggle('low', !s.qReady && !(s.qCd > 0)); }
      if (this.el.touchE) { this.el.touchE.classList.toggle('ready', !!s.eReady); this.el.touchE.classList.toggle('cooling', s.eCd > 0); }
      if (this.el.touchQ) { this.el.touchQ.classList.toggle('ready', !!s.qReady); this.el.touchQ.classList.toggle('cooling', s.qCd > 0); }
    }
  }

  setCombo(c) {
    if (c.show !== this._comboShow) {
      this._comboShow = c.show;
      this.el.combo.classList.toggle('show', c.show);
    }
    const hitsText = c.hits > 0 ? c.hits + ' HIT' : '';
    if (hitsText !== this._comboHitsText) { this._comboHitsText = hitsText; this.el.comboHits.textContent = hitsText; }
    const label = c.label || '';
    if (label !== this._comboLabel) { this._comboLabel = label; this.el.comboName.textContent = label; }
    const chainText = c.chain ? 'CHAIN ×' + (c.chainMul || 1.35).toFixed(2) : '';
    if (chainText !== this._chainText) {
      this._chainText = chainText;
      this.el.comboChain.textContent = chainText;
      this.el.combo.classList.toggle('chain', !!c.chain);
    }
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
    b.style.transition = ''; b.style.opacity = '';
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
      this.el.endSub.textContent = 'THE PILLAR WARDEN IS SLAIN';
    } else {
      this.el.endEyebrow.textContent = 'THE ARENA CLAIMS ANOTHER';
      this.el.endTitle.textContent = 'YOU DIED';
      this.el.endSub.textContent = 'RISE AGAIN, ASHEN ONE';
    }
    if (stats) {
      this.el.endStats.innerHTML =
        `<div><b>${stats.time.toFixed(1)}s</b>COMBAT TIME</div>` +
        `<div><b>${stats.parries}</b>PARRIES</div>` +
        `<div><b>${stats.pillars}</b>PILLARS BROKEN</div>` +
        `<div><b>${stats.debris}</b>DEBRIS</div>`;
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
    this.setCombo({ hits: 0, label: '', chain: false, show: false });
  }
}
