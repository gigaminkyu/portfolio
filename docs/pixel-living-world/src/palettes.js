// palettes.js — indexed palette LUT with palette cycling (zero extra sprites)
// Every pixel in the scene is drawn through a named slot in this LUT.
// 1) Season/biome morph = blending between flat palettes (summer / autumn / snow / ice / lava).
// 2) Palette cycling     = 4 water slots + 6 lava slots rotate through a colour ramp over time,
//                          so a static pattern in the pixel buffer animates by LUT shift alone.

export const SLOTS = [
  'sky0', 'sky1', 'sky2', 'sun', 'sunHalo', 'star', 'cloud', 'cloudShade',
  'hazeFar', 'hazeNear',
  'mtnFar', 'mtnFarLit', 'mtnFarShade',
  'mtnMid', 'mtnMidLit', 'mtnMidShade',
  'snowCap', 'snowCapShade',
  'aquaStone', 'aquaShade', 'aquaLit', 'aquaMoss',
  'forestFar', 'forestFar2',
  'pine', 'pineLit', 'pineShade',
  'mist',
  'canopyDark', 'canopyMid', 'canopyLit', 'canopyHi', 'trunk', 'trunkLit',
  'ruin', 'ruinShade', 'ruinLit', 'ruinMoss',
  'bgGrass', 'bgGrass2', 'bgRock', 'bgRockLit',
  'groundTop', 'groundHi', 'groundEdge', 'groundMid', 'groundMidLit', 'groundDeep', 'groundSpeck',
  'snow', 'snowShade', 'snowLit',
  'ice', 'iceShine', 'iceCrack', 'iceDeep',
  'crack',
  'flowerA', 'flowerB', 'flowerC',
  'water0', 'water1', 'water2', 'water3',
  'lava0', 'lava1', 'lava2', 'lava3', 'lava4', 'lava5',
  'ember',
  'skin', 'skinShade', 'hair', 'hairHi', 'tunic', 'tunicLit', 'tunicDark', 'belt', 'boot',
  'scarf', 'scarfShade', 'cloak', 'cloakLit', 'cloakDark', 'eye',
  'spBody', 'spLit', 'spLeg', 'spEye',
  'clothA', 'clothB', 'clothC', 'clothD', 'clothShade', 'clothStripe', 'rope', 'wood', 'woodLit',
  'lantern', 'lanternGlow',
  'fgSil', 'fgSil2',
  'dust', 'flk', 'emberP',
];

export const BIOME_KEYS = ['summer', 'autumn', 'snow', 'ice', 'lava'];

export const BIOME_META = {
  summer: { label: 'SUMMER', key: '1' },
  autumn: { label: 'AUTUMN', key: '' },
  snow:   { label: 'SNOW',   key: '2' },
  ice:    { label: 'ICE',    key: '3' },
  lava:   { label: 'LAVA',   key: '4' },
};

// Slots that are driven by the cycling ramps instead of a fixed colour.
const WATER_SLOTS = ['water0', 'water1', 'water2', 'water3'];
const LAVA_SLOTS = ['lava0', 'lava1', 'lava2', 'lava3', 'lava4', 'lava5'];
const CYCLIC = new Set([...WATER_SLOTS, ...LAVA_SLOTS]);

// HUD palette swatches (live LUT values).
export const SWATCH_SLOTS = [
  'sky1', 'sun', 'canopyMid', 'canopyLit', 'canopyHi', 'groundTop', 'groundMid',
  'water2', 'ice', 'lava2', 'lava4', 'lava5', 'clothA', 'clothB', 'clothC', 'snow',
];

// Constant across biomes: the traveller, the IK spider, laundry cloth, props.
const COMMON = {
  skin: '#f3c79e', skinShade: '#cf956a', hair: '#2b2a3e', hairHi: '#4a4866',
  tunic: '#33405e', tunicLit: '#506793', tunicDark: '#222c44', belt: '#b07a3c', boot: '#3b2c24',
  scarf: '#f5e9d0', scarfShade: '#cdbb9a',
  cloak: '#c94a30', cloakLit: '#e5744c', cloakDark: '#8d2e1f', eye: '#191320',
  spBody: '#2a2440', spLit: '#544a7d', spLeg: '#1b172c', spEye: '#ffd76a',
  clothA: '#d4573a', clothB: '#f2e3c2', clothC: '#3e8f8a', clothD: '#5b6fae',
  clothShade: '#9c3d2a', clothStripe: '#f1c55a', rope: '#3a3028', wood: '#5a4632', woodLit: '#80654a',
  lantern: '#ffd36b', lanternGlow: '#ff9d45',
  fgSil: '#14221c', fgSil2: '#0d1713',
  dust: '#d9cfb4', flk: '#f6fbff', emberP: '#ffb347', ember: '#ffd27a',
};

const SUMMER = {
  ...COMMON,
  sky0: '#3f8fbd', sky1: '#6fb4cf', sky2: '#bfe0d2', sun: '#fff3c4', sunHalo: '#ffe19a', star: '#ffffff',
  cloud: '#fbf7ea', cloudShade: '#cfdfd8',
  hazeFar: '#a9cfc6', hazeNear: '#8bbab0',
  mtnFar: '#7196a1', mtnFarLit: '#a3c1c2', mtnFarShade: '#587a87',
  mtnMid: '#4c7672', mtnMidLit: '#7aa294', mtnMidShade: '#3a5b5c',
  snowCap: '#f6faf5', snowCapShade: '#cddde0',
  aquaStone: '#87998f', aquaShade: '#5f726c', aquaLit: '#b0c0b1', aquaMoss: '#6f9a58',
  forestFar: '#4d8168', forestFar2: '#3c6a57',
  pine: '#3a6c5c', pineLit: '#6c9c80', pineShade: '#2a5248',
  mist: '#c3e0d3',
  canopyDark: '#25543c', canopyMid: '#357044', canopyLit: '#559451', canopyHi: '#8fbd62',
  trunk: '#4b382c', trunkLit: '#70573f',
  ruin: '#909684', ruinShade: '#6a7166', ruinLit: '#bcc1a7', ruinMoss: '#6d9a54',
  bgGrass: '#4f8047', bgGrass2: '#406e3f', bgRock: '#7e877a', bgRockLit: '#a8b09c',
  groundTop: '#74b24c', groundHi: '#a5d568', groundEdge: '#3b7635',
  groundMid: '#7b5a3b', groundMidLit: '#96724c', groundDeep: '#573d29', groundSpeck: '#a38a66',
  snow: '#f2f7fb', snowShade: '#c6dbe8', snowLit: '#ffffff',
  ice: '#cfe9ee', iceShine: '#ffffff', iceCrack: '#7fa9bd', iceDeep: '#9cc5d6',
  crack: '#3a2a22',
  flowerA: '#ffd75e', flowerB: '#ff8b6a', flowerC: '#f6f2e2',
  waterRamp: ['#2a6f86', '#3b93a6', '#63bfc1', '#abe5d9'],
  lavaRamp: ['#3a1410', '#7a2216', '#b83a1c', '#e8692a', '#ffa640', '#ffe07a'],
};

const AUTUMN = {
  ...COMMON,
  fgSil: '#211a12', fgSil2: '#15110c',
  sky0: '#5c86ac', sky1: '#93afbd', sky2: '#f0c98f', sun: '#fff0c2', sunHalo: '#f7c779', star: '#fff2d0',
  cloud: '#fbf1df', cloudShade: '#dcb995',
  hazeFar: '#cdb795', hazeNear: '#b89b79',
  mtnFar: '#7c8486', mtnFarLit: '#b8ae93', mtnFarShade: '#5f686d',
  mtnMid: '#5c6258', mtnMidLit: '#8b8867', mtnMidShade: '#43473f',
  snowCap: '#fbf4e6', snowCapShade: '#d8c6a8',
  aquaStone: '#9a8a72', aquaShade: '#6f6150', aquaLit: '#c4b291', aquaMoss: '#a2743a',
  forestFar: '#7a5a33', forestFar2: '#614527',
  pine: '#5a5638', pineLit: '#8f894e', pineShade: '#413f2a',
  mist: '#e8cfa6',
  canopyDark: '#66341f', canopyMid: '#a0521e', canopyLit: '#d5822a', canopyHi: '#f3b83f',
  trunk: '#4a3226', trunkLit: '#6e4f3a',
  ruin: '#9b907c', ruinShade: '#716759', ruinLit: '#c7bba0', ruinMoss: '#b07a35',
  bgGrass: '#8b8742', bgGrass2: '#737031', bgRock: '#87806f', bgRockLit: '#b1a88f',
  groundTop: '#c9973c', groundHi: '#e8ba59', groundEdge: '#8a5e25',
  groundMid: '#74502f', groundMidLit: '#8e6540', groundDeep: '#513622', groundSpeck: '#b18f66',
  snow: '#f8f3e8', snowShade: '#d9c9ad', snowLit: '#ffffff',
  ice: '#d6e6ea', iceShine: '#fffaf0', iceCrack: '#8ba9b5', iceDeep: '#a6c4cc',
  crack: '#33231b',
  flowerA: '#ffd05a', flowerB: '#e86a45', flowerC: '#f4e6c8',
  waterRamp: ['#315d70', '#457c88', '#6ba3a0', '#bcd6bd'],
  lavaRamp: ['#3a1410', '#7a2216', '#b83a1c', '#e8692a', '#ffa640', '#ffe07a'],
};

const SNOW = {
  ...COMMON,
  fgSil: '#1a2431', fgSil2: '#111925',
  sky0: '#4d6688', sky1: '#7b92ad', sky2: '#c3d2e0', sun: '#eef3fa', sunHalo: '#c4d5e8', star: '#ffffff',
  cloud: '#e8eef4', cloudShade: '#b4c3d4',
  hazeFar: '#c5d3df', hazeNear: '#a9bccb',
  mtnFar: '#7f95ac', mtnFarLit: '#bccbd9', mtnFarShade: '#627c97',
  mtnMid: '#5b7390', mtnMidLit: '#8fa5bd', mtnMidShade: '#425b77',
  snowCap: '#fbfdff', snowCapShade: '#cbd9e8',
  aquaStone: '#8f9fb3', aquaShade: '#697b91', aquaLit: '#c6d2e0', aquaMoss: '#93a7ac',
  forestFar: '#566e80', forestFar2: '#455c6f',
  pine: '#3d5a6c', pineLit: '#7e9cb0', pineShade: '#2a4557',
  mist: '#d3e0eb',
  canopyDark: '#2c4856', canopyMid: '#426579', canopyLit: '#6b8fa3', canopyHi: '#d3e2ee',
  trunk: '#3a3942', trunkLit: '#5b5a66',
  ruin: '#8e9bad', ruinShade: '#68788d', ruinLit: '#c6d1de', ruinMoss: '#8ea5ae',
  bgGrass: '#a6b8c8', bgGrass2: '#90a5b8', bgRock: '#7e8da0', bgRockLit: '#bcc8d6',
  groundTop: '#eef4fa', groundHi: '#ffffff', groundEdge: '#9db3c8',
  groundMid: '#5b5e6e', groundMidLit: '#707486', groundDeep: '#444755', groundSpeck: '#8e94a6',
  snow: '#f4f8fd', snowShade: '#c6d7e6', snowLit: '#ffffff',
  ice: '#cfe4ef', iceShine: '#ffffff', iceCrack: '#86abc4', iceDeep: '#9cc2d8',
  crack: '#2f3440',
  flowerA: '#dbe6f0', flowerB: '#c3d3e2', flowerC: '#eef3f8',
  waterRamp: ['#2c5474', '#3c6f93', '#5b93b5', '#a3c8de'],
  lavaRamp: ['#3a1410', '#7a2216', '#b83a1c', '#e8692a', '#ffa640', '#ffe07a'],
};

const ICE = {
  ...COMMON,
  fgSil: '#162436', fgSil2: '#0e1928',
  sky0: '#3f79ad', sky1: '#74afd6', sky2: '#c6e7f2', sun: '#ffffff', sunHalo: '#bfe6ff', star: '#ffffff',
  cloud: '#f2f9fd', cloudShade: '#bed9ec',
  hazeFar: '#c2e2ee', hazeNear: '#9fc9df',
  mtnFar: '#76a1c6', mtnFarLit: '#b8daec', mtnFarShade: '#5a85ae',
  mtnMid: '#4c79a5', mtnMidLit: '#86b0d4', mtnMidShade: '#365f8c',
  snowCap: '#ffffff', snowCapShade: '#cfe8f7',
  aquaStone: '#89a9c6', aquaShade: '#6388aa', aquaLit: '#c4def0', aquaMoss: '#a1c6da',
  forestFar: '#487490', forestFar2: '#385e7c',
  pine: '#326280', pineLit: '#80b2cc', pineShade: '#22475b',
  mist: '#d8edf7',
  canopyDark: '#27536b', canopyMid: '#3b7192', canopyLit: '#659fc0', canopyHi: '#d2ecf8',
  trunk: '#393642', trunkLit: '#5a5868',
  ruin: '#8caac5', ruinShade: '#6480a1', ruinLit: '#c8e1f1', ruinMoss: '#a6cade',
  bgGrass: '#b8d6e8', bgGrass2: '#9dc4da', bgRock: '#84a2bd', bgRockLit: '#c8dfee',
  groundTop: '#f3fbff', groundHi: '#ffffff', groundEdge: '#a6cce3',
  groundMid: '#566479', groundMidLit: '#6c7d97', groundDeep: '#3f4a60', groundSpeck: '#93abc2',
  snow: '#f6fbff', snowShade: '#c9def0', snowLit: '#ffffff',
  ice: '#d3effb', iceShine: '#ffffff', iceCrack: '#86bcda', iceDeep: '#a6d3ea',
  crack: '#28364a',
  flowerA: '#e9f5ff', flowerB: '#c8e2f4', flowerC: '#ffffff',
  waterRamp: ['#3c6e99', '#5d93bc', '#8dc0dd', '#cfeefb'],
  lavaRamp: ['#3a1410', '#7a2216', '#b83a1c', '#e8692a', '#ffa640', '#ffe07a'],
};

const LAVA = {
  ...COMMON,
  fgSil: '#170a0c', fgSil2: '#0c0506',
  sky0: '#1e0a12', sky1: '#46131a', sky2: '#8f2c17', sun: '#ff7b2a', sunHalo: '#7a1f14', star: '#ff9a4a',
  cloud: '#3d1f26', cloudShade: '#2a141b',
  hazeFar: '#7a2c22', hazeNear: '#9a3c22',
  mtnFar: '#3f1c22', mtnFarLit: '#8a3524', mtnFarShade: '#2a1218',
  mtnMid: '#2f141a', mtnMidLit: '#64261f', mtnMidShade: '#1e0d12',
  snowCap: '#ffb347', snowCapShade: '#a04a22',
  aquaStone: '#55302e', aquaShade: '#341c1e', aquaLit: '#8c4c37', aquaMoss: '#a04424',
  forestFar: '#3b1d1f', forestFar2: '#2c1518',
  pine: '#33201f', pineLit: '#8a4023', pineShade: '#221214',
  mist: '#6f2a22',
  canopyDark: '#2e1518', canopyMid: '#55231c', canopyLit: '#8f3c1d', canopyHi: '#d27024',
  trunk: '#291918', trunkLit: '#472826',
  ruin: '#5e3b38', ruinShade: '#3a2324', ruinLit: '#95604a', ruinMoss: '#a84826',
  bgGrass: '#4a2420', bgGrass2: '#3a1b1b', bgRock: '#4d3134', bgRockLit: '#7f4c44',
  groundTop: '#86331f', groundHi: '#c25a2a', groundEdge: '#3a1816',
  groundMid: '#30191d', groundMidLit: '#48262a', groundDeep: '#1b0f13', groundSpeck: '#6e3a34',
  snow: '#e08b4a', snowShade: '#8a4526', snowLit: '#ffd28a',
  ice: '#3a2028', iceShine: '#ffb347', iceCrack: '#8a3524', iceDeep: '#2a161c',
  crack: '#150a0c',
  flowerA: '#ff8c3a', flowerB: '#ffbe5c', flowerC: '#c24a22',
  waterRamp: ['#5a1a12', '#8a2416', '#c23a1c', '#f0742a'],
  lavaRamp: ['#4a0f0a', '#8c1a0e', '#d02b12', '#ff5a1c', '#ff9a2e', '#ffe27a'],
};

export const BIOMES = { summer: SUMMER, autumn: AUTUMN, snow: SNOW, ice: ICE, lava: LAVA };

const HEX = new Array(256);
for (let i = 0; i < 256; i++) HEX[i] = (i < 16 ? '0' : '') + i.toString(16);

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function rgbToHex(r, g, b) {
  return '#' + HEX[Math.max(0, Math.min(255, Math.round(r)))] + HEX[Math.max(0, Math.min(255, Math.round(g)))] + HEX[Math.max(0, Math.min(255, Math.round(b)))];
}

export function validatePalettes() {
  const missing = {};
  for (const b of BIOME_KEYS) {
    const def = BIOMES[b];
    const miss = SLOTS.filter((s) => !CYCLIC.has(s) && typeof def[s] !== 'string');
    if (!Array.isArray(def.waterRamp) || def.waterRamp.length !== 4) miss.push('waterRamp');
    if (!Array.isArray(def.lavaRamp) || def.lavaRamp.length !== 6) miss.push('lavaRamp');
    if (miss.length) missing[b] = miss;
  }
  return missing;
}

export class PaletteLUT {
  constructor() {
    this.n = SLOTS.length;
    this.index = Object.create(null);
    SLOTS.forEach((s, i) => { this.index[s] = i; });
    this.staticRgb = {};
    this.waterRgb = {};
    this.lavaRgb = {};
    for (const b of BIOME_KEYS) {
      const def = BIOMES[b];
      const arr = new Float32Array(this.n * 3);
      for (let i = 0; i < this.n; i++) {
        const c = hexToRgb(def[SLOTS[i]] || '#ff00ff');
        arr[i * 3] = c[0]; arr[i * 3 + 1] = c[1]; arr[i * 3 + 2] = c[2];
      }
      this.staticRgb[b] = arr;
      this.waterRgb[b] = def.waterRamp.map(hexToRgb);
      this.lavaRgb[b] = def.lavaRamp.map(hexToRgb);
    }
    this.css = {};
    this.rgb = {};
    for (const s of SLOTS) { this.css[s] = '#000000'; this.rgb[s] = [0, 0, 0]; }
    this.waterShift = 0;
    this.lavaShift = 0;
  }

  // weights: {summer, autumn, snow, ice, lava} (normalised). time: seconds.
  update(W, time) {
    const ws = ((Math.floor(time * 2.5) % 4) + 4) % 4;
    const ls = ((Math.floor(time * 8) % 6) + 6) % 6;
    this.waterShift = ws;
    this.lavaShift = ls;
    const keys = BIOME_KEYS;

    for (let i = 0; i < this.n; i++) {
      const s = SLOTS[i];
      if (CYCLIC.has(s)) continue;
      let r = 0, g = 0, b = 0;
      for (const k of keys) {
        const w = W[k];
        if (w <= 0.0001) continue;
        const a = this.staticRgb[k];
        r += a[i * 3] * w; g += a[i * 3 + 1] * w; b += a[i * 3 + 2] * w;
      }
      this._set(s, r, g, b);
    }
    for (let j = 0; j < 4; j++) {
      let r = 0, g = 0, b = 0;
      for (const k of keys) {
        const w = W[k];
        if (w <= 0.0001) continue;
        const c = this.waterRgb[k][(j + ws) % 4];
        r += c[0] * w; g += c[1] * w; b += c[2] * w;
      }
      this._set(SLOTS[this.index['water' + j]], r, g, b);
    }
    for (let j = 0; j < 6; j++) {
      let r = 0, g = 0, b = 0;
      for (const k of keys) {
        const w = W[k];
        if (w <= 0.0001) continue;
        const c = this.lavaRgb[k][(j + ls) % 6];
        r += c[0] * w; g += c[1] * w; b += c[2] * w;
      }
      this._set(SLOTS[this.index['lava' + j]], r, g, b);
    }
  }

  _set(slot, r, g, b) {
    const R = Math.max(0, Math.min(255, Math.round(r)));
    const G = Math.max(0, Math.min(255, Math.round(g)));
    const B = Math.max(0, Math.min(255, Math.round(b)));
    this.css[slot] = '#' + HEX[R] + HEX[G] + HEX[B];
    const a = this.rgb[slot]; a[0] = R; a[1] = G; a[2] = B;
  }
}
