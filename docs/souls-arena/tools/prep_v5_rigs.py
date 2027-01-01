#!/usr/bin/env python3
"""The Pillar Warden v5.0 — build the CC0 65-bone skinned rig (`assets/models/v5-knight.glb`).

Both the player (THE FALLEN) and the boss (THE PILLAR WARDEN) are real skeletal characters from now on:
a 65-joint Quaternius humanoid skin (SkinnedMesh + THREE.Skeleton) plus Universal Animation Library clips read
by THREE.AnimationMixer. The dark plate armour, helms, capes, shield and weapons are generated at runtime in
`src/v5armor.js` as a second, merged SkinnedMesh bound to the same skeleton.

Inputs (all CC0 1.0, copied into tools/v5-src/ — see CREDITS.md):
  tools/v5-src/ubc/Superhero_Male_FullBody.gltf   Quaternius Universal Base Characters [Standard] -> 65-bone skeleton + IBMs
  tools/v5-src/mco/Male_Ranger.gltf               Quaternius Modular Character Outfits - Fantasy [Standard] -> skinned under-suit
  tools/v5-src/tex/T_Ranger_{BaseColor,Normal,ORM}.png -> desaturated to a dark steel-cloth sheet (JPEG <= 1024)
  tools/v5-src/ual_standard.glb                   Quaternius Universal Animation Library [Standard] -> clips

Clips baked into the GLB (retargeted by bone name):
  Idle_Loop, Sword_Idle, Jog_Fwd_Loop, Sprint_Loop, Roll, Death01, Hit_Chest, Walk_Loop, Jump_Loop,
  Sword_Attack + slices Attack_Windup (0.00-0.40), Attack_Strike (0.40-0.82), Attack_Recover (0.82-1.53)
The combat moves that UAL does not ship (3-hit greatsword combo, sunder slam, lance dash, cinder arc, parry,
riposte, boss telegraphs / slam / sweep / whirl / charge / kneel stagger / roar / death) are authored as
procedural THREE.AnimationClip keyframes on this same 65-bone skeleton in `src/v5anim.js`.

  python3 tools/prep_v5_rigs.py
"""
import io, json, pathlib, struct, sys
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
SRC = HERE / 'v5-src'
OUT = HERE.parent / 'assets' / 'models'

ZERO, FLOAT = 0, 5126


class Gltf:
    def __init__(self):
        self.j = {'asset': {'version': '2.0', 'generator': 'souls-arena prep_v5_rigs.py'},
                  'scene': 0, 'scenes': [{'name': 'Scene', 'nodes': []}],
                  'nodes': [], 'meshes': [], 'materials': [], 'textures': [], 'images': [],
                  'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
                  'skins': [], 'animations': [], 'accessors': [], 'bufferViews': [], 'buffers': []}
        self.bin = bytearray()

    def view(self, data: bytes, stride=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        off = len(self.bin); self.bin += data
        bv = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if stride:
            bv['byteStride'] = stride
        self.j['bufferViews'].append(bv)
        return len(self.j['bufferViews']) - 1

    def accessor(self, bv, ctype, count, typ, comp=None, **kw):
        a = {'bufferView': bv, 'componentType': ctype, 'count': count, 'type': typ}
        if comp is not None:
            a['componentType'] = comp
        a.update(kw)
        self.j['accessors'].append(a)
        return len(self.j['accessors']) - 1


def read_gltf(path):
    p = pathlib.Path(path)
    return json.loads(p.read_text(encoding='utf-8')), p.with_suffix('.bin').read_bytes()


def read_glb(path):
    data = pathlib.Path(path).read_bytes()
    clen, _ = struct.unpack_from('<II', data, 12)
    j = json.loads(data[20:20 + clen].decode('utf-8'))
    return j, data[20 + clen + 8:]


def jpeg_from_png(path, size, q=82):
    im = Image.open(path).convert('RGB')
    if max(im.size) > size:
        r = size / max(im.size)
        im = im.resize((max(1, round(im.width * r)), max(1, round(im.height * r))), Image.LANCZOS)
    buf = io.BytesIO(); im.save(buf, 'JPEG', quality=q, optimize=True)
    return buf.getvalue()


def steel_base_jpeg(path, size, q=84):
    """The Ranger albedo is a green/brown cloth-and-leather sheet. Desaturate + darken it to a neutral
    charcoal-grey under-suit so the JS side can tint it blackened iron (boss) / cold dark steel (player)."""
    im = Image.open(path).convert('RGB')
    if max(im.size) > size:
        r = size / max(im.size)
        im = im.resize((max(1, round(im.width * r)), max(1, round(im.height * r))), Image.LANCZOS)
    lum = im.convert('L')
    lut = [min(255, int(18 + (v ** 1.02) * 0.92)) for v in range(256)]
    lum = lum.point(lut)
    out = Image.merge('RGB', (lum, lum, lum))
    buf = io.BytesIO(); out.save(buf, 'JPEG', quality=q, optimize=True)
    return buf.getvalue()


NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def read_vals(U, Ubin, ai):
    a = U['accessors'][ai]
    bv = U['bufferViews'][a['bufferView']]
    nc = NCOMP[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    vals = struct.unpack_from('<%df' % (a['count'] * nc), Ubin, off)
    return [vals[i * nc:(i + 1) * nc] for i in range(a['count'])]


def interp(path, a, b, f):
    if path == 'rotation':
        d = sum(a[i] * b[i] for i in range(4))
        if d < 0:
            b = tuple(-v for v in b)
        out = tuple(a[i] * (1 - f) + b[i] * f for i in range(4))
        l = sum(v * v for v in out) ** 0.5 or 1.0
        return tuple(v / l for v in out)
    return tuple(a[i] * (1 - f) + b[i] * f for i in range(len(a)))


def slice_keys(path, times, outs, t0, t1):
    def at(t):
        if t <= times[0]:
            return outs[0]
        if t >= times[-1]:
            return outs[-1]
        k = 0
        for i in range(len(times) - 1):
            if times[i] <= t <= times[i + 1]:
                k = i; break
        span = times[k + 1] - times[k]
        f = 0.0 if span <= 1e-9 else (t - times[k]) / span
        return interp(path, outs[k], outs[k + 1], f)
    nt, no = [], []
    for i, t in enumerate(times):
        if t0 < t < t1:
            nt.append(t - t0); no.append(outs[i])
    res_t, res_o = [], []
    if not nt or nt[0] > 1e-6:
        res_t.append(0.0); res_o.append(at(t0))
    res_t += nt; res_o += no
    if not res_t or res_t[-1] < (t1 - t0) - 1e-6:
        res_t.append(t1 - t0); res_o.append(at(t1))
    return res_t, res_o


def add_anim(g, J, name2idx, U, Ubin, cname, src_clip, t0=None, t1=None):
    out_anim = {'name': cname, 'channels': [], 'samplers': []}
    for ch in src_clip['channels']:
        path = ch['target']['path']
        nname = U['nodes'][ch['target']['node']].get('name')
        if nname not in name2idx:
            continue
        s = src_clip['samplers'][ch['sampler']]
        times = [t[0] for t in read_vals(U, Ubin, s['input'])]
        outs = read_vals(U, Ubin, s['output'])
        nc = len(outs[0])
        src_interp = s.get('interpolation', 'LINEAR')
        if t0 is not None:
            times, outs = slice_keys(path, times, outs, t0, t1)
        const = all(max(abs(v[k] - outs[0][k]) for k in range(nc)) < 1e-4 for v in outs)
        if path in ('scale', 'translation') and const:
            continue
        if const:
            times = [times[0], times[-1]]; outs = [outs[0], outs[0]]
        ib = struct.pack('<%df' % len(times), *times)
        ob = struct.pack('<%df' % (len(outs) * nc), *[x for o in outs for x in o])
        bv_i = g.view(ib); bv_o = g.view(ob)
        a_i = g.accessor(bv_i, FLOAT, len(times), 'SCALAR', min=[min(times)], max=[max(times)])
        a_o = g.accessor(bv_o, FLOAT, len(outs), {3: 'VEC3', 4: 'VEC4'}[nc])
        out_anim['samplers'].append({'input': a_i, 'output': a_o, 'interpolation': src_interp})
        out_anim['channels'].append({'sampler': len(out_anim['samplers']) - 1, 'target': {'node': name2idx[nname], 'path': path}})
    J['animations'].append(out_anim)
    return out_anim


WANT_CLIPS = ['Idle_Loop', 'Sword_Idle', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Roll', 'Death01', 'Hit_Chest',
              'Walk_Loop', 'Jump_Loop', 'Sword_Attack']
SLICES = [
    ('Attack_Windup', 'Sword_Attack', 0.0, 0.40),
    ('Attack_Strike', 'Sword_Attack', 0.40, 0.82),
    ('Attack_Recover', 'Sword_Attack', 0.82, 1.5334),
]


def main():
    A, Abin = read_gltf(SRC / 'ubc' / 'Superhero_Male_FullBody.gltf')
    B, Bbin = read_gltf(SRC / 'mco' / 'Male_Ranger.gltf')
    U, Ubin = read_glb(SRC / 'ual_standard.glb')

    g = Gltf(); J = g.j

    # 1) buffer: UBC inverse-bind-matrix block + the outfit's skinned blocks
    ibm_src_acc = A['accessors'][A['skins'][0]['inverseBindMatrices']]
    ibm_bv = A['bufferViews'][ibm_src_acc['bufferView']]
    ibm_off = ibm_bv.get('byteOffset', 0) + ibm_src_acc.get('byteOffset', 0)
    ibm_bytes = Abin[ibm_off:ibm_off + (ibm_src_acc['count'] * 64)]
    ibm_bv_new = g.view(ibm_bytes)
    ibm_acc_new = g.accessor(ibm_bv_new, 5126, ibm_src_acc['count'], 'MAT4')
    ibm_acc_dict = J['accessors'][ibm_acc_new]

    used_acc = set()
    for m in B['meshes']:
        for p in m['primitives']:
            for k, v in p['attributes'].items():
                if k not in ('COLOR_1',):
                    used_acc.add(v)
            if 'indices' in p:
                used_acc.add(p['indices'])
    bv_map = {}
    for i in sorted(used_acc):
        a = B['accessors'][i]
        bi = a.get('bufferView')
        if bi is None or bi in bv_map:
            continue
        bv = B['bufferViews'][bi]
        off = bv.get('byteOffset', 0); ln = bv['byteLength']
        while len(g.bin) % 4:
            g.bin.append(0)
        nbv = {'buffer': 0, 'byteOffset': len(g.bin), 'byteLength': ln}
        if 'byteStride' in bv:
            nbv['byteStride'] = bv['byteStride']
        g.bin += Bbin[off:off + ln]
        J['bufferViews'].append(nbv)
        bv_map[bi] = len(J['bufferViews']) - 1

    J['accessors'] = [ibm_acc_dict]
    b_acc = {}
    for i in sorted(used_acc):
        a = B['accessors'][i]
        na = dict(a)
        if 'bufferView' in a:
            na['bufferView'] = bv_map[a['bufferView']]
        b_acc[i] = len(J['accessors']); J['accessors'].append(na)

    # 2) nodes: the UBC hierarchy verbatim (mesh nodes kept as empty leaves so every joint index is unchanged)
    J['nodes'] = []
    for n in A['nodes']:
        nn = dict(n)
        nn.pop('mesh', None); nn.pop('skin', None)
        J['nodes'].append(nn)
    J['scenes'][0]['nodes'] = list(A['scenes'][A.get('scene', 0)]['nodes'])
    arm_idx = next(i for i, n in enumerate(J['nodes']) if n.get('name') == 'Armature')

    # 3) skin: UBC's 65-joint skin pointing at the copied IBM block
    skin = dict(A['skins'][0]); skin['inverseBindMatrices'] = ibm_acc_new
    J['skins'] = [skin]

    # 4) outfit meshes (9 skinned pieces: pauldron, arms, bracer, body, belt, boots ×2, hood, legs)
    for m in B['meshes']:
        nm = {'name': m.get('name'), 'primitives': []}
        for p in m['primitives']:
            attrs = {k: b_acc[v] for k, v in p['attributes'].items() if k not in ('COLOR_1',)}
            np_ = {'attributes': attrs, 'material': 0}
            if 'indices' in p:
                np_['indices'] = b_acc[p['indices']]
            if 'mode' in p:
                np_['mode'] = p['mode']
            nm['primitives'].append(np_)
        J['meshes'].append(nm)
    for n in B['nodes']:
        if 'mesh' not in n:
            continue
        J['nodes'].append({'mesh': n['mesh'], 'name': n['name'], 'skin': 0})
        J['nodes'][arm_idx].setdefault('children', []).append(len(J['nodes']) - 1)

    # 5) one dark under-suit material (1024 px JPEG maps)
    tex_idx = {}
    for i, (nm, path, size, q, dark) in enumerate([
        ('suit_base', SRC / 'tex' / 'T_Ranger_BaseColor.png', 1024, 84, True),
        ('suit_normal', SRC / 'tex' / 'T_Ranger_Normal.png', 1024, 82, False),
        ('suit_orm', SRC / 'tex' / 'T_Ranger_ORM.png', 1024, 80, False),
    ]):
        data = steel_base_jpeg(path, size, q) if dark else jpeg_from_png(path, size, q)
        bv = g.view(data)
        J['images'].append({'name': nm, 'mimeType': 'image/jpeg', 'bufferView': bv})
        J['textures'].append({'sampler': 0, 'source': i})
        tex_idx[nm] = i
    J['materials'] = [{
        'name': 'UnderSuit', 'doubleSided': True,
        'normalTexture': {'index': tex_idx['suit_normal']},
        'pbrMetallicRoughness': {
            'baseColorTexture': {'index': tex_idx['suit_base']},
            'metallicRoughnessTexture': {'index': tex_idx['suit_orm']},
            'roughnessFactor': 1.0, 'metallicFactor': 1.0,
        },
    }]

    # 6) clips retargeted by bone name
    name2idx = {}
    for i, n in enumerate(J['nodes']):
        name2idx.setdefault(n.get('name'), i)
    clips = {a['name']: a for a in U['animations']}
    for cname in WANT_CLIPS:
        add_anim(g, J, name2idx, U, Ubin, cname, clips[cname])
    for out_name, src_name, t0, t1 in SLICES:
        add_anim(g, J, name2idx, U, Ubin, out_name, clips[src_name], t0, t1)

    while len(g.bin) % 4:
        g.bin.append(0)
    J['buffers'] = [{'byteLength': len(g.bin)}]
    js = json.dumps(J, separators=(',', ':')).encode('utf-8')
    while len(js) % 4:
        js += b' '
    glb = (struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(g.bin))
           + struct.pack('<II', len(js), 0x4E4F534A) + js
           + struct.pack('<II', len(g.bin), 0x004E4942) + bytes(g.bin))
    out = OUT / 'v5-knight.glb'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(glb)
    print('wrote', out, f'{len(glb) / 1e6:.2f} MB')
    print('joints:', len(skin['joints']), 'clips:', [a['name'] for a in J['animations']])
    tris = 0
    for m in J['meshes']:
        for p in m['primitives']:
            tris += J['accessors'][p['indices']]['count'] // 3
    print('outfit meshes:', len(J['meshes']), 'triangles:', tris)


if __name__ == '__main__':
    main()
