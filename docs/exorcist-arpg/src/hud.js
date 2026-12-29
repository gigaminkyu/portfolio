// TALISMAN: ASHES OF JOSEON — ink/paper/gold HUD, damage numbers, wave banners, verdict cards
import * as THREE from 'three';
import { clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
const _v = new THREE.Vector3();

function drawIcon(canvas, kind) {
  const g = canvas.getContext('2d');
  const s = canvas.width;
  g.clearRect(0, 0, s, s);
  g.fillStyle = '#10131c'; g.fillRect(0, 0, s, s);
  // faint kintsugi hairlines
  g.strokeStyle = 'rgba(200,168,90,0.16)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(6, s - 14); g.lineTo(s - 18, 8); g.stroke();
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (kind === 'combo') {
    const gr = g.createLinearGradient(10, 54, 56, 10);
    gr.addColorStop(0, 'rgba(255,60,50,0.1)'); gr.addColorStop(1, '#ff5a48');
    g.strokeStyle = gr; g.lineWidth = 7;
    g.beginPath(); g.arc(30, 42, 34, -1.25, -0.05); g.stroke();
    g.strokeStyle = '#f2ead8'; g.lineWidth = 3.4;
    g.beginPath(); g.moveTo(14, 46); g.lineTo(52, 16); g.stroke();
    g.fillStyle = '#c8a85a'; g.fillRect(10, 43, 9, 9);
  } else if (kind === 'talisman') {
    g.save(); g.translate(20, 7); g.rotate(0.08);
    g.fillStyle = '#dcb848'; g.fillRect(0, 0, 24, 50);
    g.strokeStyle = '#b0221b'; g.lineWidth = 2; g.strokeRect(2.5, 2.5, 19, 45);
    g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(8, 13); g.lineTo(16, 13); g.moveTo(12, 9); g.lineTo(12, 22); g.stroke();
    g.beginPath(); g.arc(12, 17, 6, 0.4, 5.2); g.stroke();
    g.beginPath(); g.moveTo(7, 31); g.lineTo(17, 31); g.moveTo(12, 27); g.lineTo(12, 42); g.moveTo(7, 38); g.lineTo(17, 38); g.stroke();
    g.restore();
    g.fillStyle = 'rgba(255,120,60,0.75)'; g.beginPath(); g.arc(48, 44, 4, 0, Math.PI * 2); g.fill();
  } else if (kind === 'draw') {
    const gr = g.createLinearGradient(4, 32, 60, 32);
    gr.addColorStop(0, 'rgba(255,40,50,0)'); gr.addColorStop(0.35, '#ff2a38'); gr.addColorStop(1, '#ffe6c8');
    g.strokeStyle = gr; g.lineWidth = 9;
    g.beginPath(); g.moveTo(4, 40); g.quadraticCurveTo(34, 30, 60, 18); g.stroke();
    g.strokeStyle = 'rgba(255,240,220,0.9)'; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(8, 40); g.quadraticCurveTo(34, 31, 58, 19); g.stroke();
    g.fillStyle = '#dcb848'; g.fillRect(44, 42, 7, 12); g.fillRect(52, 36, 5, 9);
  } else {
    g.strokeStyle = '#8fc0ff'; g.lineWidth = 4;
    for (let i = 0; i < 3; i++) { g.globalAlpha = 1 - i * 0.28; g.beginPath(); g.moveTo(12 + i * 12, 18); g.lineTo(26 + i * 12, 32); g.lineTo(12 + i * 12, 46); g.stroke(); }
    g.globalAlpha = 1;
  }
}

export class Hud {
  constructor() {
    this.hud = $('hud'); this.title = $('title'); this.cards = $('cards'); this.dead = $('dead'); this.victory = $('victory');
    this.hpFill = $('hp-fill'); this.spFill = $('sp-fill'); this.stFill = $('st-fill');
    this.hpText = $('hp-text'); this.spText = $('sp-text'); this.stText = $('st-text');
    this.waveVal = $('wave-val'); this.killsVal = $('kills-val'); this.embersVal = $('embers-val');
    this.bossbar = $('bossbar'); this.bossFill = $('boss-fill'); this.bossLag = $('boss-fill-lag');
    this.bannerEl = $('banner'); this.bannerMain = $('banner-main'); this.bannerSub = $('banner-sub');
    this.cardsRow = $('cards-row'); this.cardsTitle = $('cards-title'); this.cardsSub = $('cards-sub');
    this.dmgLayer = $('dmg'); this.toastLayer = $('toasts'); this.lootline = $('lootline');
    this.victoryStats = $('victory-stats');
    this.dnums = []; this.toasts = [];
    this.bannerT = 0;
    this.skills = {
      combo: { el: $('sk-combo'), cd: $('sk-combo').querySelector('.cd'), t: $('sk-combo').querySelector('.cdt') },
      talisman: { el: $('sk-talisman'), cd: $('sk-talisman').querySelector('.cd'), t: $('sk-talisman').querySelector('.cdt') },
      draw: { el: $('sk-draw'), cd: $('sk-draw').querySelector('.cd'), t: $('sk-draw').querySelector('.cdt') },
      dash: { el: $('sk-dash'), cd: $('sk-dash').querySelector('.cd'), t: $('sk-dash').querySelector('.cdt') },
    };
    drawIcon(this.skills.combo.el.querySelector('canvas'), 'combo');
    drawIcon(this.skills.talisman.el.querySelector('canvas'), 'talisman');
    drawIcon(this.skills.draw.el.querySelector('canvas'), 'draw');
    drawIcon(this.skills.dash.el.querySelector('canvas'), 'dash');
    // damage number DOM pool
    for (let i = 0; i < 26; i++) {
      const el = document.createElement('div'); el.className = 'dnum'; el.style.opacity = '0'; el.style.display = 'none';
      this.dmgLayer.appendChild(el);
      this.dnums.push({ el, on: false, x: 0, y: 0, z: 0, t: 0, life: 0.8, vy: 1.6, ox: 0 });
    }
    this.icons = { combo: 0, talisman: 0, draw: 0, dash: 0 };
  }

  setMode(mode) {
    this.hud.classList.toggle('hidden', mode === 'title');
    this.title.classList.toggle('hidden', mode !== 'title');
    this.cards.classList.toggle('hidden', mode !== 'cards');
    this.dead.classList.toggle('hidden', mode !== 'dead');
    this.victory.classList.toggle('hidden', mode !== 'victory');
  }

  banner(main, sub = '', dur = 2.6) {
    this.bannerMain.textContent = main; this.bannerSub.textContent = sub;
    this.bannerEl.classList.remove('hidden', 'fade');
    this.bannerT = dur;
  }
  _tickBanner(dt) {
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0.6) this.bannerEl.classList.add('fade');
      if (this.bannerT <= 0) this.bannerEl.classList.add('hidden');
    }
  }

  showCards(cards) {
    this.cardsRow.innerHTML = '';
    cards.forEach((c, i) => {
      const el = document.createElement('div'); el.className = 'card'; el.dataset.idx = String(i);
      el.innerHTML = `<div class="c-idx">VERDICT ${ROMAN[i + 1]}</div><div class="c-seal">${c.seal || String(i + 1)}</div><div class="c-title">${c.title}</div><div class="c-rule"></div><div class="c-desc">${c.desc}</div><div class="c-key">[ ${i + 1} ]</div>`;
      this.cardsRow.appendChild(el);
    });
  }

  showVictory(stats) {
    this.victoryStats.innerHTML = `
      <div><b>${stats.kills}</b>SPIRITS BANISHED</div>
      <div><b>${stats.time}</b>TIME</div>
      <div><b>${stats.embers}</b>SOUL EMBERS</div>
      <div><b>${stats.maxCombo}</b>BEST COMBO</div>
      <div><b>${stats.relics}</b>RELICS</div>
      <div><b>${stats.cards}</b>VERDICTS</div>`;
  }

  toast(t1, t2 = '', kind = '') {
    const el = document.createElement('div'); el.className = `toast ${kind}`;
    el.innerHTML = `<div class="t1">${t1}</div><div class="t2">${t2}</div>`;
    this.toastLayer.appendChild(el);
    this.toasts.push({ el, t: 3.0 });
    if (this.toasts.length > 5) { const o = this.toasts.shift(); o.el.remove(); }
  }

  damage(x, y, z, text, kind = '') {
    let d = this.dnums.find((q) => !q.on);
    if (!d) d = this.dnums[0];
    d.on = true; d.t = 0; d.life = kind === 'draw' ? 1.0 : 0.78; d.x = x; d.y = y; d.z = z; d.ox = (Math.random() - 0.5) * 34;
    d.el.textContent = text; d.el.className = `dnum ${kind}`; d.el.style.display = 'block';
  }

  pulse(kind) {
    const s = this.skills[kind]; if (!s) return;
    s.el.classList.remove('pulse'); void s.el.offsetWidth; s.el.classList.add('pulse');
  }

  update(dt, game, camera, W, H) {
    this._tickBanner(dt);
    const p = game.player;
    // vitals
    const hpK = clamp(p.hp / p.maxHp, 0, 1);
    this.hpFill.style.width = (hpK * 100).toFixed(1) + '%';
    this.hpText.textContent = `${Math.max(0, Math.ceil(p.hp))} / ${Math.round(p.maxHp)}`;
    this.spFill.style.width = (clamp(p.spirit / p.maxSpirit, 0, 1) * 100).toFixed(1) + '%';
    this.spText.textContent = String(Math.floor(p.spirit));
    this.stFill.style.width = (clamp(p.stamina / p.maxStamina, 0, 1) * 100).toFixed(1) + '%';
    this.waveVal.textContent = `${ROMAN[Math.min(3, Math.max(1, game.wave))]} / III`;
    this.killsVal.textContent = String(game.kills).padStart(2, '0');
    this.embersVal.textContent = String(game.embers);

    // skills
    this._skill('talisman', p.cdTalisman, p.cdTalismanMax);
    this._skill('draw', p.cdDraw, p.cdDrawMax);
    this._skill('dash', p.cdDash, p.cdDashMax);
    {
      const s = this.skills.combo;
      const k = p.attackT >= 0 ? clamp(p.attackT / p.attackDur, 0, 1) : 0;
      s.cd.style.setProperty('--p', `${(k * 360).toFixed(0)}deg`);
      s.t.textContent = '';
    }

    // boss bar
    const b = game.boss;
    if (b && b.showBar && !b.dead) {
      this.bossbar.classList.remove('hidden');
      const k = clamp(b.hp / b.maxHp, 0, 1) * 100;
      this.bossFill.style.width = k.toFixed(1) + '%';
      this.bossLag.style.width = k.toFixed(1) + '%';
    } else this.bossbar.classList.add('hidden');

    // damage numbers
    for (const d of this.dnums) {
      if (!d.on) continue;
      d.t += dt;
      if (d.t >= d.life) { d.on = false; d.el.style.display = 'none'; continue; }
      const k = d.t / d.life;
      _v.set(d.x, d.y + k * d.vy, d.z).project(camera);
      if (_v.z > 1) { d.el.style.opacity = '0'; continue; }
      const sx = (_v.x * 0.5 + 0.5) * W + d.ox * k;
      const sy = (-_v.y * 0.5 + 0.5) * H - k * 26;
      d.el.style.transform = `translate(-50%, -50%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) scale(${(1 + (1 - k) * 0.25).toFixed(2)})`;
      d.el.style.opacity = String(clamp((1 - k) * 2.2, 0, 1));
    }
    // toasts
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      const t = this.toasts[i]; t.t -= dt;
      if (t.t < 0.5) t.el.classList.add('out');
      if (t.t <= 0) { t.el.remove(); this.toasts.splice(i, 1); }
    }
  }

  _skill(kind, cd, cdMax) {
    const s = this.skills[kind];
    const k = cdMax > 0 ? clamp(cd / cdMax, 0, 1) : 0;
    s.cd.style.setProperty('--p', `${(k * 360).toFixed(0)}deg`);
    s.t.textContent = cd > 0.05 ? (cd >= 1 ? Math.ceil(cd) : cd.toFixed(1)) : '';
    s.el.classList.toggle('ready', cd <= 0.05);
  }
}
