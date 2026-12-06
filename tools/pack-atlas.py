#!/usr/bin/env python3
"""Make the published Atlas lighter to fetch without changing a pixel of it.

    python tools/pack-atlas.py            # npm run atlas:pack
    python tools/pack-atlas.py --check    # say what is out of date, write nothing

Run after anything that rewrites the ground under web/assets/atlas
(tools/realm-atlas-build.js --publish, tools/rebuild-levels.js). It does three
things, and tests/atlas-pack.test.js fails until it has:

1. Far levels. The pyramid stopped at one pixel for two tiles, which is four
   megapixel pictures for the whole realm - and that was the least the page
   could ask for, even to draw the planet two hundred pixels across on the way
   in. Levels are added above it, each the one below halved exactly the way
   the build halves (four pixels into one, weighted by their alpha), until the
   realm is no wider than FAR_ENOUGH pixels. They are kilobytes rather than
   megabytes, and a far view drawn from a picture already reduced is sharper
   than one the browser reduces eight times over in a single draw.

2. Lossless WebP beside every chunk, and beside the large pictures the page
   fetches whole (PICTURES). The PNG stays: it is what the tools read
   and write. The WebP is what the page asks for, and each one is decoded
   again here and compared with its PNG before it is kept, so "not a pixel"
   is checked rather than hoped. Lossy WebP was tried and refused: it halves
   the colour resolution, and the sparks in the ground go dull.

3. The manifest. atlas.json is told about the new levels and that the chunks
   are WebP, tiles.json records which PNG each WebP was made from, and the
   page is rebuilt from its template (realm-atlas-build.js --page-only).
"""
import hashlib
import io
import json
import multiprocessing
import os
import subprocess
import sys

import numpy as np
from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
ATLAS = os.path.join(ROOT, 'web', 'assets', 'atlas')
FAR_ENOUGH = 128          # pixels across the realm at the furthest level
# The large pictures beside the pyramid that the page fetches whole.
PICTURES = ['oryx', 'sky', 'things', 'water', 'mask', 'roads']


def sha1(path):
    with open(path, 'rb') as handle:
        return hashlib.sha1(handle.read()).hexdigest()


def read(path):
    return np.array(Image.open(path).convert('RGBA'), dtype=np.uint8)


def halve(pixels):
    """tools/realm-atlas-build.js halve(), to the bit."""
    p = pixels.astype(np.uint32)
    alpha = p[..., 3]

    def quad(a):
        return a[0::2, 0::2] + a[0::2, 1::2] + a[1::2, 0::2] + a[1::2, 1::2]

    total = quad(alpha)
    out = np.zeros((pixels.shape[0] // 2, pixels.shape[1] // 2, 4), dtype=np.uint8)
    safe = np.maximum(total, 1)
    for channel in range(3):
        out[..., channel] = np.where(total > 0, quad(p[..., channel] * alpha) // safe, 0)
    out[..., 3] = total >> 2
    return out


def far_levels(atlas, check):
    """Add levels above the last until the realm is FAR_ENOUGH pixels wide."""
    levels = atlas['levels']
    bounds = atlas['bounds']
    across = max(bounds['maxX'] - bounds['minX'], bounds['maxY'] - bounds['minY']) + 1
    made = 0
    while across * atlas['px'] / (1 << levels[-1]['z']) > FAR_ENOUGH:
        below = levels[-1]
        z, side = below['z'] + 1, below['side']
        groups = {}
        for name in below['chunks']:
            c, r = (int(n) for n in name.split('_'))
            groups.setdefault((c // 2, r // 2), []).append((c, r, name))
        if not check:
            os.makedirs(os.path.join(ATLAS, 'z%d' % z), exist_ok=True)
            for (gc, gr), members in groups.items():
                canvas = np.zeros((side, side, 4), dtype=np.uint8)
                for c, r, name in members:
                    small = halve(read(os.path.join(ATLAS, 'z%d' % below['z'], name + '.png')))
                    ox, oy = (c - gc * 2) * (side >> 1), (r - gr * 2) * (side >> 1)
                    canvas[oy:oy + small.shape[0], ox:ox + small.shape[1]] = small
                Image.fromarray(canvas, 'RGBA').save(
                    os.path.join(ATLAS, 'z%d' % z, '%d_%d.png' % (gc, gr)), 'PNG', optimize=True)
        levels.append({'z': z, 'chunks': ['%d_%d' % key for key in groups], 'side': side,
                       'tilesPerChunk': atlas['chunk'] * (1 << z)})
        made += 1
    return made


def pack(job):
    """One PNG to one WebP, kept only if it decodes to the same pixels."""
    source, target = job
    image = Image.open(source).convert('RGBA')
    held = io.BytesIO()
    image.save(held, 'WEBP', lossless=True, quality=100, method=6, exact=True)
    back = np.array(Image.open(io.BytesIO(held.getvalue())).convert('RGBA'))
    if not np.array_equal(back, np.array(image)):
        raise SystemExit('lossless WebP did not give back the same pixels: ' + source)
    with open(target, 'wb') as handle:
        handle.write(held.getvalue())
    return os.path.getsize(source), len(held.getvalue())


def main():
    check = '--check' in sys.argv
    manifest_path = os.path.join(ATLAS, 'atlas.json')
    with open(manifest_path, encoding='utf-8') as handle:
        atlas = json.load(handle)
    # A build that has just run knows nothing of the far levels: they are added
    # again from whatever it left as its last level.
    first = [level for level in atlas['levels'] if os.path.isdir(os.path.join(ATLAS, 'z%d' % level['z']))
             and all(os.path.exists(os.path.join(ATLAS, 'z%d' % level['z'], name + '.png')) for name in level['chunks'])]
    atlas['levels'] = first
    added = far_levels(atlas, check)

    tiles_path = os.path.join(ATLAS, 'tiles.json')
    known = {}
    if os.path.exists(tiles_path):
        with open(tiles_path, encoding='utf-8') as handle:
            known = json.load(handle).get('from', {})
    made_from, jobs = {}, []
    for level in atlas['levels']:
        for name in level['chunks']:
            key = 'z%d/%s' % (level['z'], name)
            source = os.path.join(ATLAS, key + '.png')
            target = os.path.join(ATLAS, key + '.webp')
            if not os.path.exists(source):
                continue                  # --check, and a far level not written yet
            made_from[key] = sha1(source)
            if known.get(key) != made_from[key] or not os.path.exists(target):
                jobs.append((source, target))
    packed = []
    for name in PICTURES:
        source = os.path.join(ATLAS, name + '.png')
        target = os.path.join(ATLAS, name + '.webp')
        if not os.path.exists(source):
            continue
        packed.append(name)
        made_from[name] = sha1(source)
        if known.get(name) != made_from[name] or not os.path.exists(target):
            jobs.append((source, target))
    stale = atlas.get('tiles') != 'webp' or atlas.get('packed') != packed or added or jobs
    if check:
        print('%d levels to add, %d pictures to pack' % (added, len(jobs)))
        sys.exit(1 if stale else 0)

    before = after = 0
    if jobs:
        with multiprocessing.Pool(max(1, min(8, (os.cpu_count() or 2) - 1))) as pool:
            for done, (was, now) in enumerate(pool.imap_unordered(pack, jobs), 1):
                before += was
                after += now
                if done % 40 == 0 or done == len(jobs):
                    print('  %d / %d pictures packed' % (done, len(jobs)), flush=True)
    # A WebP whose PNG has gone is a picture of nothing.
    wanted = set(made_from)
    for level in range(0, 16):
        folder = os.path.join(ATLAS, 'z%d' % level)
        if not os.path.isdir(folder):
            continue
        for name in os.listdir(folder):
            if name.endswith('.webp') and 'z%d/%s' % (level, name[:-5]) not in wanted:
                os.remove(os.path.join(folder, name))

    # Written by Node, the way the build writes it, so that nothing else in a
    # megabyte and a half of manifest is spelt differently afterwards.
    patch = ('const fs = require("fs"); const [file, levels] = process.argv.slice(1);'
             'const atlas = JSON.parse(fs.readFileSync(file, "utf8"));'
             'atlas.levels = JSON.parse(levels); atlas.tiles = "webp"; atlas.packed = JSON.parse(process.argv[3]);'
             'fs.writeFileSync(file, JSON.stringify(atlas, null, 1) + "\\n");')
    subprocess.run(['node', '-e', patch, manifest_path, json.dumps(atlas['levels']), json.dumps(packed)], check=True)
    with open(tiles_path, 'w', encoding='utf-8', newline='\n') as handle:
        handle.write(json.dumps({'format': 'webp', 'from': dict(sorted(made_from.items()))}, indent=1) + '\n')
    if jobs:
        print('  %.1f MB of PNG is %.1f MB of WebP' % (before / 1048576, after / 1048576))
    print('  %d levels, %d of them added here' % (len(atlas['levels']), added))
    subprocess.run(['node', os.path.join(ROOT, 'tools', 'realm-atlas-build.js'), '--page-only', '--publish'],
                   check=True)


if __name__ == '__main__':
    main()
