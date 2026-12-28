#!/usr/bin/env python3
"""v4.0 asset pipeline: turn downloaded CC0 GLBs into web-weight assets.

  python3 tools/prep_models.py <src_dir> <dst_dir>

What it does (no external binaries needed — pure Python + Pillow + numpy):
  * re-encodes every embedded texture to JPEG (quality 82) and caps it at --tex px
    (the Stuffin3D 512/1k GLBs embed 3 PNG maps each, ~2.2 MB -> ~0.5 MB),
  * optionally trims a pedestal disc from a character mesh (--trim-base y/r),
  * rebuilds the BIN chunk with 4-byte aligned bufferViews and updates the JSON.
"""
import io, json, os, struct, sys, argparse
import numpy as np
from PIL import Image

CTYPE = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read_glb(path):
    raw = open(path, 'rb').read()
    magic, ver, length = struct.unpack('<4sII', raw[:12])
    assert magic == b'glTF', path
    off = 12; js = None; binc = b''
    while off < length:
        clen, ctype = struct.unpack('<II', raw[off:off + 8]); off += 8
        chunk = raw[off:off + clen]; off += clen
        if ctype == 0x4E4F534A: js = json.loads(chunk)
        elif ctype == 0x004E4942: binc = chunk
    return js, binc


def write_glb(path, js, binc):
    while len(binc) % 4: binc += b'\0'
    jsb = json.dumps(js, separators=(',', ':')).encode('utf-8')
    while len(jsb) % 4: jsb += b' '
    js['buffers'] = [{'byteLength': len(binc)}]
    js['buffers'][0]['byteLength'] = len(binc)
    # re-dump now that buffer length is exact
    jsb = json.dumps(js, separators=(',', ':')).encode('utf-8')
    while len(jsb) % 4: jsb += b' '
    total = 12 + 8 + len(jsb) + 8 + len(binc)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<II', len(jsb), 0x4E4F534A)); f.write(jsb)
        f.write(struct.pack('<II', len(binc), 0x004E4942)); f.write(binc)


def accessor_array(js, binc, ai):
    a = js['accessors'][ai]; bv = js['bufferViews'][a['bufferView']]
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    n = NCOMP[a['type']]
    dt = np.dtype(CTYPE[a['componentType']])
    stride = bv.get('byteStride', 0) or (n * dt.itemsize)
    if stride == n * dt.itemsize:
        arr = np.frombuffer(binc, dtype=dt, count=a['count'] * n, offset=start).reshape(a['count'], n).copy()
    else:
        rows = []
        for i in range(a['count']):
            rows.append(np.frombuffer(binc, dtype=dt, count=n, offset=start + i * stride))
        arr = np.stack(rows)
    return arr


def optimize_glb(src, dst, max_tex=512, quality=82, trim_base=None, log=print):
    js, binc = read_glb(src)
    orig = os.path.getsize(src)

    # ---- 1. trim a pedestal disc (triangles whose 3 verts all sit inside the disc envelope)
    trimmed = 0
    if trim_base:
        y_cut, r_cut = trim_base
        for mesh in js.get('meshes', []):
            for prim in mesh.get('primitives', []):
                pos = accessor_array(js, binc, prim['attributes']['POSITION'])
                idx = accessor_array(js, binc, prim['indices']).reshape(-1, 3)
                tri = pos[idx]                                   # (T,3,3)
                rad = np.hypot(tri[:, :, 0], tri[:, :, 2])
                in_disc = (tri[:, :, 1] < y_cut).all(axis=1) & ((rad > r_cut).all(axis=1) if r_cut > 0 else True)
                trimmed += int(in_disc.sum())
                keep = idx[~in_disc].reshape(-1).astype(idx.dtype)
                # append a fresh bufferView for the filtered index buffer
                data = keep.tobytes()
                binc2 = bytearray(binc)
                while len(binc2) % 4: binc2.append(0)
                bv = {'buffer': 0, 'byteOffset': len(binc2), 'byteLength': len(data)}
                binc2 += data
                js['bufferViews'].append(bv)
                ia = js['accessors'][prim['indices']]
                ia['bufferView'] = len(js['bufferViews']) - 1
                ia['byteOffset'] = 0
                ia['count'] = int(keep.size)
                binc = bytes(binc2)
                prim['indices'] = prim['indices']

    # ---- 2. re-encode images (PNG -> JPEG, cap size)
    new_views = {}
    for im_idx, im in enumerate(js.get('images', [])):
        if 'bufferView' not in im:
            continue
        bv = js['bufferViews'][im['bufferView']]
        raw = binc[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
        pil = Image.open(io.BytesIO(raw))
        w, h = pil.size
        if max(w, h) > max_tex:
            k = max_tex / max(w, h)
            pil = pil.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
        if pil.mode in ('RGBA', 'LA', 'P'):
            pil = pil.convert('RGBA')
            bg = Image.new('RGB', pil.size, (0, 0, 0))
            bg.paste(pil, mask=pil.split()[-1])
            pil = bg
        elif pil.mode != 'RGB':
            pil = pil.convert('RGB')
        out = io.BytesIO()
        pil.save(out, format='JPEG', quality=quality, optimize=True)
        new_views[im['bufferView']] = out.getvalue()
        im['mimeType'] = 'image/jpeg'
        if im.get('name') and not im['name'].lower().endswith(('.jpg', '.jpeg')):
            im['name'] = im['name'] + '.jpg'

    # ---- 3. rebuild the BIN chunk in bufferView order
    out_bin = bytearray()
    for i, bv in enumerate(js['bufferViews']):
        data = new_views.get(i)
        if data is None:
            o = bv.get('byteOffset', 0); data = binc[o:o + bv['byteLength']]
        while len(out_bin) % 4: out_bin.append(0)
        bv['byteOffset'] = len(out_bin); bv['byteLength'] = len(data)
        out_bin += data
    write_glb(dst, js, bytes(out_bin))
    new = os.path.getsize(dst)
    log(f"{os.path.basename(src):34s} {orig/1e6:5.2f}MB -> {new/1e6:5.2f}MB"
        + (f"  (trimmed {trimmed} base tris)" if trim_base else ""))
    return new


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('mode', choices=['props', 'chars'])
    ap.add_argument('--src', required=True)
    ap.add_argument('--dst', required=True)
    a = ap.parse_args()
    os.makedirs(a.dst, exist_ok=True)
    if a.mode == 'props':
        mapping = {
            'gothic-stained-window.glb': ('gothic-window.glb', 768),
            'medieval-wall-torch.glb': ('wall-brazier.glb', 512),
            'petrified-knight-statue.glb': ('knight-statue.glb', 512),
            'tomb-lord-sword.glb': ('tomb-greatsword.glb', 512),
            'knight-banner-lion.glb': ('lion-banner.glb', 512),
            'cursed-bone-throne.glb': ('bone-throne.glb', 512),
        }
        for s, (d, px) in mapping.items():
            optimize_glb(os.path.join(a.src, s), os.path.join(a.dst, d), max_tex=px)
    else:
        # characters: textures already JPEG (1k) — keep them, just trim the boss pedestal disc
        optimize_glb(os.path.join(a.src, 'mint-armored-skeleton-knight.glb'), os.path.join(a.dst, 'player-knight.glb'), max_tex=1024, quality=90)
        optimize_glb(os.path.join(a.src, 'mint-black-armored-knight.glb'), os.path.join(a.dst, 'boss-warden.glb'), max_tex=1024, quality=90, trim_base=(-0.845, -1))
        optimize_glb(os.path.join(a.src, 'mint-low-poly-dark-fantasy-knight.glb'), os.path.join(a.dst, 'knight-echo.glb'), max_tex=1024, quality=90)


if __name__ == '__main__':
    main()
