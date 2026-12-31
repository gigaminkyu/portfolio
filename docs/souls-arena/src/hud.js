// DOM HUD: player bars (+ EMBER gauge), boss bar + posture + six oath pips, E/Q skill slots, combo/chain
// counter, cinematic banner, subtitle line (barks), pillar inscription, hint strip, gold riposte number,
// start/end screens (ending A/B), pause note.
export class Hud {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      hpFill: $('hpFill'), hpGhost: $('hpGhost'), staminaFill: $('staminaFill'),
      estusCount: $('estusCount'), estusBox: $('estusBox'),
      emberFill: $('emberFill'), emberVal: $('emberVal'), emberBar: $('emberBar'),
      skillE: $('skillE'), skillQ: $('skillQ'), skillG: $('skillG'), cdE: $('cdE'), cdQ: $('cdQ'), cdG: $('cdG'),
      skillBar: $('skillBar'),
      combo: $('comboCounter'), comboHits: $('comboHits'), comboName: $('comboName'), comboChain: $('comboChain'),
      hudBoss: $('hudBoss'), bossFill: $('bossFill'), bossGhost: $('bossGhost'),
      postureFill: $('postureFill'), bossStatus: $('bossStatus'), postureBar: $('postureFill')?.parentElement,
      oathPips: $('oathPips'),
      banner: $('banner'), bannerMain: $('bannerMain'), bannerSub: $('bannerSub'),
      prompt: $('prompt'), legend: $('legend'),
      subtitle: $('subtitle'), inscription: $('inscription'), hintStrip: $('hintStrip'), dmgNum: $('dmgNum'),
      startScreen: $('startScreen'), endScreen: $('endScreen'),
      endEyebrow: $('endEyebrow'), endTitle: $('endTitle'), endSub: $('endSub'), endStats: $('endStats'),
      endCrest: $('endCrest'), endBtn: $('endBtn'),
      pausedNote: $('pausedNote'), hurtFlash: $('hurtFlash'), perfectFlash: $('perfectFlash'),
      floatWord: $('floatWord'), retryHint: $('retryHint'),
      nearMiss: $('nearMiss'), nmLabel: $('nmLabel'), nmTag: $('nmTag'), nmFill: $('nmFill'),
      nmBestMark: $('nmBestMark'), nmNow: $('nmNow'), nmBestVal: $('nmBestVal'), nmLine: $('nmLine'),
      titleSigils: $('titleSigils'), oathCodex: $('oathCodex'), oathCodexList: $('oathCodexList'),
      titleProgress: $('titleProgress'),
    };
    this.hpGhost = 100; this.bossGhost = 1000;
    this.pflash = 0; this._floatT = 0; this.floatWordText = '';
    this.bannerT = 0;
    this.flash = 0;
    this.bossVisible = false;
    this._comboShow = false; this._comboHitsText = ''; this._comboLabel = '\u0000'; this._chainText = '\u0000';
    this._skillState = '';
    this._subT = 0; this._insT = 0; this._hintT = 0; this._dmgT = 0;
    this._oathState = '';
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
    // low-HP: bar desaturates and pulses slowly (never flickers)
    if (this.el.hpFill.parentElement) this.el.hpFill.parentElement.classList.toggle('low', hpPct < 30 && hpPct > 0);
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
    const state = (s.eReady ? '1' : '0') + (s.qReady ? '1' : '0') + (s.eCd > 0 ? '1' : '0') + (s.qCd > 0 ? '1' : '0') + (s.mendReady ? '1' : '0');
    if (state !== this._skillState) {
      this._skillState = state;
      if (this.el.skillE) { this.el.skillE.classList.toggle('ready', !!s.eReady); this.el.skillE.classList.toggle('cooling', s.eCd > 0); this.el.skillE.classList.toggle('low', !s.eReady && !(s.eCd > 0)); }
      if (this.el.skillQ) { this.el.skillQ.classList.toggle('ready', !!s.qReady); this.el.skillQ.classList.toggle('cooling', s.qCd > 0); this.el.skillQ.classList.toggle('low', !s.qReady && !(s.qCd > 0)); }
      // v4.4 MEND — the third use of the same EMBER gauge: burns EMBER 60 for a short heal
      if (this.el.skillG) { this.el.skillG.classList.toggle('ready', !!s.mendReady); this.el.skillG.classList.toggle('low', !s.mendReady); }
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

  /** Six oath pips under the boss bar: true = intact (lit), false = broken (dark). */
  setOaths(oaths) {
    if (!this.el.oathPips) return;
    const key = oaths.map((o) => (o.intact ? '1' : '0')).join('');
    if (key === this._oathState) return;
    this._oathState = key;
    const pips = this.el.oathPips.children;
    for (let i = 0; i < pips.length && i < oaths.length; i++) {
      pips[i].classList.toggle('broken', !oaths[i].intact);
      pips[i].title = oaths[i].oath || '';
    }
  }

  banner(main, sub = '', kind = 'bone', dur = 1.7, small = false) {
    const b = this.el.banner;
    b.style.transition = ''; b.style.opacity = '';
    this.el.bannerMain.textContent = main;
    this.el.bannerSub.textContent = sub;
    this.el.bannerSub.style.display = sub ? '' : 'none';
    b.className = 'banner show ' + kind + (small ? ' small' : '');
    this.bannerT = dur;
  }

  hideBanner() { this.el.banner.className = 'banner'; this.bannerT = 0; }

  /** One bark line at the bottom of the screen (never two at once). */
  subtitle(text, dur = 2.6) {
    if (!this.el.subtitle) return;
    this.el.subtitle.textContent = text;
    this.el.subtitle.classList.add('show');
    this._subT = dur;
  }

  /** One-line pillar inscription, projected above the broken pillar base. */
  inscription(text, x, y, dur = 2.6) {
    if (!this.el.inscription) return;
    this.el.inscription.textContent = text;
    this.el.inscription.style.left = Math.round(x) + 'px';
    this.el.inscription.style.top = Math.round(y) + 'px';
    this.el.inscription.classList.add('show');
    this._insT = dur;
  }

  hintStrip(text, dur = 6) {
    if (!this.el.hintStrip) return;
    this.el.hintStrip.textContent = text;
    this.el.hintStrip.classList.add('show');
    this._hintT = dur;
  }
  hideHintStrip() { if (this.el.hintStrip) { this.el.hintStrip.classList.remove('show'); this._hintT = 0; } }

  /** The single gold number in the game — the riposte payoff. */
  damageNumber(v) {
    if (!this.el.dmgNum) return;
    this.el.dmgNum.textContent = String(v);
    this.el.dmgNum.classList.remove('show');
    // restart the CSS animation
    void this.el.dmgNum.offsetWidth;
    this.el.dmgNum.classList.add('show');
    this._dmgT = 0.6;
  }

  prompt(text) {
    if (!text) { this.el.prompt.hidden = true; return; }
    this.el.prompt.hidden = false;
    this.el.prompt.textContent = text;
  }

  hurt(strength = 0.8) { this.flash = Math.max(this.flash, strength); }

  /** v4.4: 2-frame gold flash on a perfect parry (opacity decays in ~0.034 s ≈ 2 frames at 60 fps). */
  perfectFlash() { if (!this.el.perfectFlash) return; this.pflash = 0.034; this.el.perfectFlash.style.opacity = '0.9'; }

  /** v4.4: one floating word (PERFECT / ×2) at a screen point, rising and fading once. */
  floatWord(text, x, y, kind = 'perfect') {
    const el = this.el.floatWord; if (!el) return;
    this.floatWordText = text;
    el.textContent = text;
    el.className = 'float-word ' + kind;
    el.style.left = Math.round(x) + 'px';
    el.style.top = Math.round(y) + 'px';
    void el.offsetWidth;
    el.classList.add('show');
    this._floatT = 0.9;
  }

  /** v4.4: the retry affordance during the death cam / defeat screen. */
  setRetryHint(v) { if (this.el.retryHint) this.el.retryHint.hidden = !v; }

  setStart(v) {
    this.el.startScreen.classList.toggle('out', !v);
    if (v) this.el.startScreen.hidden = false;
    else setTimeout(() => { if (this.el.startScreen.classList.contains('out')) this.el.startScreen.hidden = true; }, 750);
  }

  /** Title-screen progress: two ending sigils (filled when found) + collected inscriptions codex. */
  setProfile(profile) {
    const e = (profile && profile.endings) || 0;
    if (this.el.titleSigils) {
      const s = this.el.titleSigils.children;
      if (s[0]) s[0].classList.toggle('lit', !!(e & 1));
      if (s[1]) s[1].classList.toggle('lit', !!(e & 2));
    }
    if (this.el.oathCodex && this.el.oathCodexList) {
      const list = (profile && profile.inscriptions) || [];
      const have = e !== 0 || list.length > 0;
      this.el.oathCodex.hidden = !have;
      if (have) {
        this.el.oathCodexList.innerHTML = list.map((t) => `<li>${t}</li>`).join('');
      }
    }
  }

  /**
   * kind: 'defeat' | 'ending_a' | 'ending_b' (or legacy 'win').
   * stats: { time, parries, oathsBroken, debris, endings, bestTime }
   */
  setEnd(kind, stats) {
    const s = this.el.endScreen;
    if (!kind) { s.hidden = true; s.className = 'screen end'; return; }
    s.hidden = false;
    const isB = kind === 'ending_b';
    s.className = 'screen end' + (kind === 'defeat' ? ' lose' : ' win') + (isB ? ' ending-b' : '');
    if (kind === 'defeat') {
      this.el.endEyebrow.textContent = 'THE HALL KEEPS ITS KEEPER';
      this.el.endTitle.textContent = 'YOU DIED';
      this.el.endSub.innerHTML = 'He is still standing.';
    } else if (isB) {
      this.el.endEyebrow.textContent = 'ENDING II · THE VIGIL CONTINUES';
      this.el.endTitle.textContent = 'THE SEVENTH OATH';
      this.el.endSub.innerHTML = 'The Warden falls. One oath remains.<br>You kneel. The braziers stay lit.';
    } else {
      this.el.endEyebrow.textContent = 'ENDING I · THE VIGIL ENDS';
      this.el.endTitle.textContent = 'LAST OATH BROKEN';
      this.el.endSub.innerHTML = 'Six oaths, and nothing left to hold him.<br>The hall is only stone now.';
    }
    if (this.el.endCrest) this.el.endCrest.classList.toggle('show', isB);
    if (this.el.endBtn) this.el.endBtn.innerHTML = kind === 'defeat' ? 'RETRY <span>R</span>' : 'WALK THE HALL AGAIN <span>ENTER</span>';
    // v4.4 #13 NEAR-MISS BAR — honest boss-HP progress (0-100%) against the stored best attempt
    const nm = stats && stats.nearMiss;
    if (this.el.nearMiss) {
      if (kind === 'defeat' && nm) {
        const pct = Math.max(0, Math.min(100, nm.pct || 0));
        const best = Math.max(0, Math.min(100, nm.best || 0));
        const prev = Math.max(0, Math.min(100, nm.prevBest || 0));
        const gap = Math.max(0, best - pct);
        this.el.nearMiss.hidden = false;
        this.el.nearMiss.classList.toggle('newbest', !!nm.newBest);
        this.el.nmFill.style.width = pct.toFixed(1) + '%';
        this.el.nmBestMark.style.left = best.toFixed(2) + '%';
        this.el.nmNow.textContent = Math.round(pct) + '%';
        this.el.nmBestVal.textContent = 'BEST ' + (best > 0 ? Math.round(best) + '%' : '—');
        // v4.5: no duplicate 'BEST n%' tag in the header — the foot (bottom-right) is the single BEST readout;
        // the header's right side only carries the NEW BEST badge (where the marker's own BEST label is hidden).
        this.el.nmTag.textContent = nm.newBest ? 'NEW BEST' : '';
        this.el.nmBestMark.classList.toggle('flip', !nm.newBest && best >= 90);
        this.el.nmLabel.textContent = 'WARDEN BROKEN';
        let line;
        if (nm.newBest) line = prev > 0 ? 'NEW BEST — ' + (pct - prev).toFixed(1) + '% DEEPER' : 'FIRST MARK SET';
        else if (gap <= 0.05) line = best <= 0 ? 'NO WOUNDS LANDED' : 'MATCHED YOUR BEST';
        else if (gap <= 15) line = 'ALMOST THERE — ' + gap.toFixed(1) + '% SHORT';
        else line = gap.toFixed(1) + '% SHORT OF BEST';
        this.el.nmLine.textContent = line;
      } else {
        this.el.nearMiss.hidden = true;
      }
    }
    if (stats) {
      const total = stats.endingsTotal ?? 2;
      const found = stats.endingsFound ?? 0;
      const best = (stats.bestTime && stats.bestTime > 0) ? stats.bestTime.toFixed(1) + 's' : '—';
      const rows = [
        [`${stats.time.toFixed(1)}s`, 'COMBAT TIME'],
        [`${stats.parries}`, 'PARRIES'],
        [`${stats.oathsBroken}/6`, 'OATHS BROKEN'],
        [`${stats.debris}`, 'DEBRIS'],
      ];
      if (kind !== 'defeat') rows.push([`${found}/${total}`, 'ENDINGS FOUND'], [best, 'BEST TIME']);
      this.el.endStats.innerHTML = rows.map(([v, k]) => `<div><b>${v}</b>${k}</div>`).join('');
    }
  }

  setPaused(v) { if (this.el.pausedNote) this.el.pausedNote.hidden = !v; }
  toggleLegend() {
    this.el.legend.classList.toggle('hidden');
    const shown = !this.el.legend.classList.contains('hidden');
    this.el.legend.setAttribute('aria-hidden', shown ? 'false' : 'true');
  }

  update(dt) {
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.el.banner.className = 'banner';
    }
    if (this._subT > 0) {
      this._subT -= dt;
      if (this._subT <= 0 && this.el.subtitle) this.el.subtitle.classList.remove('show');
    }
    if (this._insT > 0) {
      this._insT -= dt;
      if (this._insT <= 0 && this.el.inscription) this.el.inscription.classList.remove('show');
    }
    if (this._hintT > 0) {
      this._hintT -= dt;
      if (this._hintT <= 0 && this.el.hintStrip) this.el.hintStrip.classList.remove('show');
    }
    if (this._dmgT > 0) {
      this._dmgT -= dt;
      if (this._dmgT <= 0 && this.el.dmgNum) this.el.dmgNum.classList.remove('show');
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
    if (this.pflash > 0) {
      this.pflash = Math.max(0, this.pflash - dt);
      if (this.el.perfectFlash) this.el.perfectFlash.style.opacity = this.pflash > 0 ? (0.9 * this.pflash / 0.034).toFixed(3) : '0';
    }
    if (this._floatT > 0) {
      this._floatT -= dt;
      if (this._floatT <= 0 && this.el.floatWord) this.el.floatWord.classList.remove('show');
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
    for (const k of ['subtitle', 'inscription']) {
      if (this.el[k]) { this.el[k].textContent = ''; this.el[k].classList.remove('show'); }
    }
    this._subT = 0; this._insT = 0;
    if (this.el.dmgNum) this.el.dmgNum.classList.remove('show');
    this._dmgT = 0;
    this._oathState = '';
    this.pflash = 0; this._floatT = 0; this.floatWordText = '';
    if (this.el.perfectFlash) this.el.perfectFlash.style.opacity = '0';
    if (this.el.floatWord) this.el.floatWord.classList.remove('show');
    this.setRetryHint(false);
    if (this.el.nearMiss) this.el.nearMiss.hidden = true;
  }
}
