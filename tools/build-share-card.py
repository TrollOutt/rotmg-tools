"""The picture a link to the site carries where it is pasted (Discord, reddit).

    python tools/build-share-card.py

The front page in one still: the sign, the realm under it, and heroes out of
the Index's sheet standing round its edge. 1200 by 630, the size those sites
show whole. tools/build-standalone.js names it in the page's head.

    web/assets/share/card.png
"""
import json
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / 'web/assets'
W, H = 1200, 630
SKY, SEA = (6, 9, 16), (62, 102, 178)          # the front page's night, the atlas's sea
CX, CY, R = 600, 812, 500                      # the world, its lower part below the picture
HEROES = ['Rogue', 'Archer', 'Priest', 'Warrior', 'Knight', 'Wizard', 'Paladin', 'Assassin', 'Huntress', 'Sorcerer']

INDEX = json.loads((WEB / 'index/index.json').read_text(encoding='utf8'))
ART = {r['id']: r.get('art') for r in INDEX['records']}
SHEET = Image.open(WEB / 'index/sheet.png').convert('RGBA')


def world():
    """The whole realm at the atlas's level 4: four tiles, laid on the sea in a disc."""
    realm = Image.new('RGBA', (2048, 2048))
    for x in range(2):
        for y in range(2):
            realm.paste(Image.open(WEB / f'atlas/z4/{x}_{y}.png').convert('RGBA'), (x * 1024, y * 1024))
    realm = realm.crop(realm.getbbox())
    side = 2 * R
    k = side * .86 / max(realm.size)
    realm = realm.resize((round(realm.width * k), round(realm.height * k)), Image.LANCZOS)
    face = Image.new('RGBA', (side, side), SEA + (255,))
    face.alpha_composite(realm, ((side - realm.width) // 2, round(side * .055)))
    # Darker towards the rim, as the front page's world is.
    rim = Image.new('L', (side, side), 105)
    ImageDraw.Draw(rim).ellipse((14, 14, side - 14, side - 14), fill=0)
    face.alpha_composite(Image.merge('RGBA', [Image.new('L', (side, side), c) for c in (10, 22, 52)] + [rim.filter(ImageFilter.GaussianBlur(16))]))
    ImageDraw.Draw(face).ellipse((1, 1, side - 2, side - 2), outline=(150, 190, 255, 255), width=3)
    disc = Image.new('L', (side * 2, side * 2))
    ImageDraw.Draw(disc).ellipse((0, 0, side * 2 - 1, side * 2 - 1), fill=255)
    face.putalpha(disc.resize((side, side), Image.LANCZOS))
    return face


def hero(name, zoom):
    x, y, w, h = ART['class:' + name]
    cut = SHEET.crop((x, y, x + w, y + h))
    cut = cut.crop(cut.getbbox())
    # The game draws its heroes at 8 pixels: all are brought to one height, by whole pixels.
    k = max(1, round(8 * zoom / cut.height))
    big = cut.resize((cut.width * k, cut.height * k), Image.NEAREST)
    out = Image.new('RGBA', (big.width + 6, big.height + 6))
    edge = Image.new('RGBA', out.size)
    edge.paste((0, 0, 0, 255), (3, 3), big.getchannel('A'))
    for dx in range(-2, 3):
        for dy in range(-2, 3):
            out.alpha_composite(edge, (max(0, dx), max(0, dy)), (max(0, -dx), max(0, -dy)))
    out.alpha_composite(big, (3, 3))
    return out


def draw():
    card = Image.new('RGBA', (W, H), SKY + (255,))
    pen, sky = ImageDraw.Draw(card), random.Random(8)
    for _ in range(150):
        x, y, s, v = sky.randrange(W), sky.randrange(H), sky.choice((1, 1, 2, 2, 3)), sky.randrange(70, 210)
        pen.rectangle((x, y, x + s - 1, y + s - 1), fill=(v, v, min(255, v + 25), 255))
    halo = Image.new('L', (W, H))
    ImageDraw.Draw(halo).ellipse((CX - R - 14, CY - R - 14, CX + R + 14, CY + R + 14), fill=120)
    card.paste((58, 104, 176), (0, 0), halo.filter(ImageFilter.GaussianBlur(20)))
    face = world()
    card.alpha_composite(face.crop((0, 0, 2 * R, H - (CY - R))), (CX - R, CY - R))
    for i, name in enumerate(HEROES):
        x = 600 + (i - (len(HEROES) - 1) / 2) * 84
        ground = CY - math.sqrt(R * R - (x - CX) ** 2)
        who = hero(name, 8)
        card.alpha_composite(who, (round(x - who.width / 2), round(ground - who.height + 9)))
    sign = Image.open(WEB / 'ring/realm-tools.png').convert('RGBA')
    sign = sign.resize((780, round(sign.height * 780 / sign.width)), Image.LANCZOS)
    card.alpha_composite(sign, ((W - sign.width) // 2, 12))
    return card.convert('RGB')


if __name__ == '__main__':
    target = WEB / 'share/card.png'
    target.parent.mkdir(exist_ok=True)
    draw().quantize(256, dither=Image.Dither.NONE).save(target, optimize=True)
    print(f'{target.relative_to(ROOT)}: {W} by {H}, {target.stat().st_size // 1024} KB')
