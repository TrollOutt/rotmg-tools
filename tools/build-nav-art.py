"""The menu's pictures (web/site-nav.js), on one strip.

    python tools/build-nav-art.py

One 48-pixel cell per tool, in the order site-nav.js lists them: the picture
that tool has on the front page where it still reads at this size, a sprite off
the Index's sheet where it does not. Small ones are enlarged by whole pixels,
drawings averaged down. The page inlines the strip with its stylesheet, so it stays small.

    web/assets/ui/nav.png
"""
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
GUI = ROOT / 'data' / 'GUI Files'
SIDE = 48

INDEX = json.loads((ROOT / 'web/assets/index/index.json').read_text(encoding='utf8'))
ART = {r['id']: r.get('art') for r in INDEX['records']}
NAME = {r['id']: r['name'] for r in INDEX['records']}
SHEET = Image.open(ROOT / 'web/assets/index/sheet.png').convert('RGBA')


def sprite(key):
    x, y, w, h = ART[key]
    return SHEET.crop((x, y, x + w, y + h))


def book():
    strip = Image.open(GUI / 'Page Art/Index.png').convert('RGBA')
    return strip.crop((0, 0, strip.height, strip.height))


def drawing(name):
    return Image.open(GUI / name).convert('RGBA')


# The order of TOOLS in web/site-nav.js (tests/site-nav.test.js holds the two together).
CELLS = [
    ('index', book),
    ('realm', lambda: drawing('App Icon/planet.png')),
    ('characters', lambda: sprite('class:Wizard')),
    ('theory', lambda: sprite('item:Sword of Acclaim')),
    ('enchant', lambda: sprite(next(k for k in ART if k.startswith('enchant:') and NAME[k] == 'Attack Bonus III'))),
    ('training', lambda: drawing('Dungeon Icons/The Shatters.png')),
    ('fame', lambda: drawing("Dungeon Icons/Oryx's Sanctuary.gif")),
    ('pets', lambda: drawing('Page Art/Pet Fame.png')),
    ('skins', lambda: sprite('skin:Lunatic Bunny Trickster')),
    ('news', lambda: sprite('item:Motivational Megaphone')),
]


def cell(picture):
    picture = picture.crop(picture.getbbox())
    big = max(picture.size)
    if big * 2 <= SIDE:
        k = SIDE // big
        picture = picture.resize((picture.width * k, picture.height * k), Image.NEAREST)
    elif big > SIDE:
        k = SIDE / big
        picture = picture.resize((max(1, round(picture.width * k)), max(1, round(picture.height * k))), Image.BOX)
    out = Image.new('RGBA', (SIDE, SIDE))
    out.paste(picture, ((SIDE - picture.width) // 2, (SIDE - picture.height) // 2))
    return out


if __name__ == '__main__':
    strip = Image.new('RGBA', (SIDE * len(CELLS), SIDE))
    for i, (_, draw) in enumerate(CELLS):
        strip.paste(cell(draw()), (i * SIDE, 0))
    target = ROOT / 'web/assets/ui/nav.png'
    strip.save(target, optimize=True)
    print(f'{target.relative_to(ROOT)}: {len(CELLS)} pictures, {target.stat().st_size // 1024} KB')
