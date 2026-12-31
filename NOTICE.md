# What the GPL-3.0 covers here, and what it does not

**Realm of the Mad God art and data © DECA Games. Unaffiliated fan project.**

The [GPL-3.0](LICENSE) of this repository covers its **code** only: the site's pages, scripts and styles, the tools and the tests.

## DECA Games' assets are excluded

Everything that comes from Realm of the Mad God belongs to DECA Games and is **not** under the GPL-3.0. Nothing in this repository gives anyone the right to copy, change or share it under that license. This holds for every version of this repository, past ones included.

It covers, wherever they are stored:

- the game's pictures: sprites, sprite sheets, icons, portraits, animations, ground tiles and maps, and the pictures assembled from them;
- the game's data and texts: names, descriptions, statistics, enchantments, drops and other values read from the game client, and the files generated from them, test data included.

Most of it sits in `data/`, `web/assets/`, `web/training/assets/` and the data files of `tests/`. A file that mixes code with DECA's art or data is under the GPL-3.0 for its code only. The same goes for the built site and its single-file download.

## Other people's work

These are not under this repository's GPL-3.0 either, and stay under their authors' own terms:

- **RealmEye** and its community: the wiki information and pictures, mostly in the `wiki` and `realmeye` files of `data/`, `web/` and `web/assets/index/`.
- **TPGsim** by Mxple, which the Patience fight in `web/training/` is based on, and **Dodge Hell Training** by Raphael Parreira, in `web/assets/dodge-hell/`. See [web/training/PROVENANCE.md](web/training/PROVENANCE.md).
- **ChronoType** by Caveras, in `data/GUI Files/chronotype/`: Creative Commons BY-NC-SA 3.0.
- **Inter**, **Grenze Gotisch** and **Barlow Semi Condensed**: SIL Open Font License 1.1.

The original program, [rotmg-enchant-calculator](https://github.com/brendanbrubacher/rotmg-enchant-calculator) by brendanbrubacher, is under the GPL-3.0, and so is the code built on it here.
