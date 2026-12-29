// Skyfall Vale — minimal DOM HUD (thin bars, one quest line, prompt, dialogue, toast)
import { clamp } from './util.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.el = {
      hpFill: $('hpFill'), stFill: $('stFill'), questTitle: $('questTitle'), questObj: $('questObj'),
      prompt: $('prompt'), toast: $('toast'), dlg: $('dialogue'), dlgName: $('dlgName'), dlgText: $('dlgText'), dlgNext: $('dlgNext'),
      hints: $('hints'), timeLabel: $('timeLabel'), glide: $('glideMeter'), glideSpeed: $('glideSpeed'), glideAlt: $('glideAlt'),
      hurt: $('hurtFlash'), fade: $('fade'), title: $('titleScreen'), clear: $('clearScreen'),
      clearTime: $('clearTime'), clearKills: $('clearKills'), clearRings: $('clearRings'), clearDeaths: $('clearDeaths'),
      loading: $('loading'), mute: $('muteTag'), promptKey: $('promptKey'), promptText: $('promptText'),
    };
    this.toastT = 0; this.toastDur = 0;
    this.timeLabelT = 0; this.hurtT = 0;
    this.lastQuest = ''; this.lastPrompt = '';
    this.hintsT = 0;
    this._lastBars = { hp: -1, st: -1 };
  }

  setLoading(on) { if (this.el.loading) this.el.loading.style.opacity = on ? '1' : '0'; }
  showTitle(show) { this.el.title.classList.toggle('hidden', !show); }
  showHud(show) { document.body.classList.toggle('playing', show); }

  setDialogue(name, text) {
    if (!name) { this.el.dlg.classList.remove('on'); return; }
    this.el.dlg.classList.add('on');
    this.el.dlgName.textContent = name;
    this.el.dlgText.textContent = text;
    this.el.dlgNext.textContent = '[E] continue';
  }
  toast(msg, dur = 2.4) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.add('on');
    this.toastT = 0; this.toastDur = dur;
  }
  timeFlash(name) {
    this.el.timeLabel.textContent = name;
    this.el.timeLabel.classList.add('on');
    this.timeLabelT = 0;
  }
  hurtFlash() { this.hurtT = 1; }
  fadeTo(on, dur = 0.45) {
    this.el.fade.style.transition = `opacity ${dur}s ease`;
    this.el.fade.style.opacity = on ? '1' : '0';
  }
  showClear(stats) {
    this.el.clearTime.textContent = stats.time;
    this.el.clearKills.textContent = String(stats.kills);
    this.el.clearRings.textContent = `${stats.rings}/3`;
    this.el.clearDeaths.textContent = String(stats.deaths);
    this.el.clear.classList.remove('hidden');
  }
  hideClear() { this.el.clear.classList.add('hidden'); }

  update(dt, s) {
    const { player, quests, sky } = s;
    // bars
    const hp = Math.round(clamp(player.hp / player.maxHp, 0, 1) * 100);
    const st = Math.round(clamp(player.stamina / player.maxStamina, 0, 1) * 100);
    if (hp !== this._lastBars.hp) { this.el.hpFill.style.width = hp + '%'; this.el.hpFill.classList.toggle('low', hp < 30); this._lastBars.hp = hp; }
    if (st !== this._lastBars.st) { this.el.stFill.style.width = st + '%'; this._lastBars.st = st; }

    // quest
    const q = quests.getObjective();
    const qKey = q.title + '|' + q.text;
    if (qKey !== this.lastQuest) { this.el.questTitle.textContent = q.title; this.el.questObj.textContent = q.text; this.lastQuest = qKey; }

    // prompt
    const p = quests.getPrompt();
    if (p !== this.lastPrompt) { this.lastPrompt = p; if (p) { this.el.promptText.textContent = p; this.el.prompt.classList.add('on'); } else this.el.prompt.classList.remove('on'); }

    // toast
    if (this.toastDur > 0) {
      this.toastT += dt;
      if (this.toastT > this.toastDur) { this.toastDur = 0; this.el.toast.classList.remove('on'); }
    }
    // time label
    if (this.timeLabelT >= 0 && this.el.timeLabel.classList.contains('on')) {
      this.timeLabelT += dt;
      if (this.timeLabelT > 2.4) this.el.timeLabel.classList.remove('on');
    }
    // hints fade after 24 s of play
    this.hintsT += dt;
    if (this.hintsT > 26) this.el.hints.classList.add('dim');

    // hurt flash
    this.hurtT = Math.max(0, this.hurtT - dt * 1.8);
    this.el.hurt.style.opacity = String(this.hurtT * 0.85);

    // glide meter
    if (player.gliding) {
      this.el.glide.classList.add('on');
      this.el.glideSpeed.textContent = String(Math.round(Math.hypot(player.hvx, player.hvz) * 3.6));
      this.el.glideAlt.textContent = String(Math.max(0, Math.round(player.pos.y - s.groundY)));
    } else this.el.glide.classList.remove('on');
  }
}
