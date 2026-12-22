"""Lighter copies of the heaviest pictures the served site asks for.

    python tools/pack-pictures.py

Each picture below is written a second time as WebP under web/assets, and
web/assets/home/lighter.json says which file each copy was made from, by a
digest of that file. tools/build-standalone.js serves the copy while the
digest still matches and the original once it does not, so a picture that
changes is never shown as it used to look: run this again to serve it light.

The Index's sheet is sprites, cut up and scaled by whole steps: its copy is
lossless. The paintings of the front page are drawn far smaller than they
are, and lose nothing anybody can see.
"""

import hashlib
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = ROOT / 'web/assets/home/lighter.json'

PICTURES = [
    ('web/assets/ring/realm-tools.png', 'assets/ring/realm-tools.webp', {'quality': 90, 'alpha_quality': 100}),
    ('data/GUI Files/Page Art/Enchanting.png', 'assets/home/enchanting.webp', {'quality': 90, 'alpha_quality': 100}),
    ('data/GUI Files/Page Art/Index.png', 'assets/home/index.webp', {'quality': 90, 'alpha_quality': 100}),
    ('web/assets/index/sheet.png', 'assets/index/sheet.webp', {'lossless': True, 'quality': 100}),
]


def main():
    said = {}
    for source, out, options in PICTURES:
        raw = (ROOT / source).read_bytes()
        target = ROOT / 'web' / out
        target.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(ROOT / source) as picture:
            picture.convert('RGBA').save(target, 'WEBP', method=6, **options)
        if options.get('lossless'):
            with Image.open(ROOT / source) as a, Image.open(target) as b:
                a, b = a.convert('RGBA'), b.convert('RGBA')
                ground = Image.new('RGBA', a.size, (0, 0, 0, 255))
                if (a.getchannel('A').tobytes() != b.getchannel('A').tobytes()
                        or Image.alpha_composite(ground, a).tobytes() != Image.alpha_composite(ground, b).tobytes()):
                    raise SystemExit(f'{out} is not the same picture as {source}')
        said[source] = {'file': out, 'of': hashlib.sha256(raw).hexdigest()[:10]}
        print(f'  {out}  {len(raw) // 1024} -> {target.stat().st_size // 1024} KB')
    MANIFEST.write_text(json.dumps(said, indent=1) + '\n', encoding='utf-8', newline='\n')


if __name__ == '__main__':
    main()
