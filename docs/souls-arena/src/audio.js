// Game audio adapter — the full zero-file engine lives in packages/choir-of-ash-audio.js (single source).
import { ChoirOfAsh } from '../packages/choir-of-ash-audio.js';

export class AudioEngine extends ChoirOfAsh {
  init(ctx = null) {
    const was = this.ready;
    const ok = super.init(ctx);
    if (ok && !was) {
      const st = this.state || 'title';
      this.state = '';
      this.setMusicState(st);
      this.start();
    }
    return ok;
  }
  /** Convenience used by the game: swing whoosh with combo-aware pitch. */
  swingWhoosh(heavy, comboStep = 0) { this.swing(heavy, comboStep); }
}
