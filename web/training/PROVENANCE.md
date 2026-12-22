# Training Ground — provenance

The supplied web port is based on [Mxple's TPGsim](https://github.com/Mxple/TPGsim).
Upstream tree inspected: `1990c10012be02694ca945d5f86f1baee97fc566` (2026-10-19).
No licence file was found in that tree and the upstream README gives no reuse licence.

## What is reused

- `engine.js`: the archive's `webgame.js`, wrapped as a pure factory with strict
  JSDoc types. Mechanics and 60 Hz simulation are retained. English messages
  replace French messages; no damage, collision or enemy rules were redesigned.
- `ui_*.js`: the archive's equipment rules, pause, results, best-run path and
  animated backdrop, adapted to English and the host. The lobby (`ui.html`,
  `shell.css`) and the look of every screen (`ui.css`) are Realm Tools' own and
  replace the archive's five-step wizard.
- `renderer.js`, `loop.js`: rendering and loop code from the supplied template's
  renderer, with the UI assembly split into source files. No generated standalone
  HTML or assembled `web.tpl.html` is a build input. Python is not required.
- `room.json`, `assets/sprites.json`, all twelve PNGs and the Inter WOFF2 font:
  copied from the user archive. The archive itself remains untouched.

## Derivation and accuracy

The archive calls the game logic “recoded”. Targeted inspection of upstream
`objects/o_patience/{Create_0,Step_0}.gml`, `o_shade/Step_0.gml`,
`o_spike/Collision_o_player.gml`, `o_arrow/Collision_o_player.gml` and
`o_tendril/Alarm_0.gml` confirms a close translation of algorithms, constants,
ordering and even the unusual additive blue-spike damage formula. This is a
derived JavaScript port supplied in the user archive.

The archive attributes only tendril arrow figures to the client. Shade ring
damage and the 600-frame cycle come from TPGsim / RealmEye and are approximate.
Collision masks, random salvo colour and GameMaker iteration semantics are port
approximations, documented in the supplied REPORT.md. Passing comparison tests
against this port does not establish fidelity to the live game.

The historical engine and its sixteen golden scenarios remain unchanged,
including the archived special-gear scenario. Its hardcoded items are retained
only for that historical comparison; the browser no longer offers them.

## Index connection (Training Ground 2)

`tools/training-catalog.js` projects `data/Index/index.json` at site build time.
Only classes, compatible self-Invulnerable equipment and exclusion explanations
reach `training/catalog.js`. Names, client aliases/types, source XML filenames,
slots, durations, cooldowns and activation attributes retain Index provenance.
`build-training.js` cuts a small icon sheet from `web/assets/index/sheet.png`.
No full Index or client extraction is loaded by Training Ground or its home link.

`index-combat.js` wraps the supplied engine without replacing its simulation.
The three Matrix armour types (and their Neo variants) and Amulet of Restoration
use the user's explicitly approved historical convention: apply the hit first,
then test the surviving player's HP against the strict threshold. The Index does
not establish the live game's threshold ordering. Minimum damage and cooldown
come from its activation attributes. This is playable training, not verified
live-client proc fidelity. Dazed has no consequence without shooting; the amulet's
On Shoot effects never fire because this survival fixture has no player shooting.
Royal Guard's Cuirass needs shooting and In Combat and is excluded, not guessed.
Conqueror's Crown is hidden as unavailable to players; shiny twins are folded.

Seal of Blasphemous Prayer is a Paladin ability: Space, 120 MP, 2.2 seconds
Invulnerable, 5 seconds cooldown (all from the Index). MP starts at the class's
Index cap; regeneration is deliberately not modelled because its formula is not
in these declarations. Since Training Ground 4, only invulnerability is modelled:
Healing, Damaging, Dazed, Armored and every secondary item effect are excluded.
The Index status catalogue establishes that Invulnerable does not block
Bleeding/status damage; that existing engine behaviour is preserved.
HP/DEF/SPD are editable equipped totals: selecting gear does not add worn stats
again. Choosing a class applies its Index caps; one click then gives the
character's Theory Crafting build, those caps, or the simulator's two presets.

## Temporary max-HP consumables (Training Ground 3)

The official client build is `f1f479830bae49808b3d9927e8ad8fa1`, the same GUID
as the committed October 14 Index. XML was re-extracted on October 19 with
`tools/extract-client.js`. The launcher's asset modification date is October 19;
it is not a different build or a claim of a new patch. A complete isolated
rebuild compared all existing Index facts and both sprite sheets: unchanged.
Only `statBoosts` and dedicated `statBoostSource` provenance were added by
`tools/build-index.js --enrich-stat-boosts --sprites`. The original catalogue
date remains October 14; the enrichment records its actual October 19 source
date and XML SHA-256 hashes. No October 6 client cache or archive consumable
values are used.

`tools/item-stat-boosts.js` preserves every StatBoostSelf / StatBoostAura,
its trigger, raw attributes and the presence of other activation verbs.
The Training projection accepts only one unconditional, fixed, positive MAXHP
StatBoostSelf on Activate, in the `statConsumables` channel, with an exact
60 Hz duration, no additional activations/statuses and no hidden/unreleased flag.
Names, types, icons and values are projected from the Index, never an item list.

The accepted declarations are in `Objects.135.xml` (SHA-256
`f212c7bbbf4ec9435705c8005d967a94147989f874cdec8c5433604395f093e2`):

| Client declaration | MAXHP amount | Duration (seconds) |
| --- | ---: | ---: |
| Tincture of Life (`0xb0d`) | 100 | 30 |
| Minor Teal Nildrop (`0xb569`) | 66 | 300 |
| Mistletoe (`0x2047`) | 150 | 900 |

These are fixed MAXHP amounts, not current-HP healing or VIT. A single selected
dose is applied at construction; current HP is unchanged. Duration runs in
combat ticks only (not countdown or pause). Expiry restores the original maximum
and caps current HP. Restart constructs a fresh dose from the saved selection;
there is no mid-run consumable API. The existing adapter's lifecycle is reused.

Effusion of Life, Teal Nildrop, Blood Nildrop, Teal Treat and Royal Jelly declare
auras; the XML does not explicitly establish caster inclusion, so they are
excluded rather than treating the party target as proof. Blood Nildrop also
declares VIT; Royal Jelly adds Healing. Bahama Sunrise / Blue Paradise add
Drunk and other stats, and Cerveza has multiple stats and a different channel:
their complete effects are not modelled. Food / Tofu declarations retain their
existing Index hidden reasons. Pure healing, permanent potions and non-MAXHP
boosts are excluded. The catalogue carries each exclusion reason.

Local acceptance tests reread the real XML and compare all 324 extracted item
declarations against the generated Index. CI uses the committed projection and
clearly synthetic parser counterexamples, with full real-item duration tests.

## Prepared invulnerability swaps (Training Ground 4)

Character requires an explicit valid Index class (19 choices), with no fallback.
A valid saved class is retained. Equipment offers only compatible client Ability,
Armor and Ring slots, with one optional swap per slot; empty slots are hidden.
No currently worn equipment, equip-time rule, item stat adjustment or in-combat
equipment transition is simulated. Preparing a swap never activates protection.
The frozen engine's archive equipment code remains only for its sixteen historical
comparison scenarios; the live adapter disables those transition/proc entry points.

The existing eight Index items retain their invulnerability declarations:

| Item | Trigger | Invulnerable | Cooldown |
| --- | --- | ---: | ---: |
| Seal of Blasphemous Prayer | Paladin ability, Space, 120 MP | 2.2 s | 5 s |
| Fitted / Magic / Heavy Protective Matrix, each with its Neo variant | Surviving hit of at least 2 damage, HP strictly below 50% after damage | 1.4 s | 180 s |
| Amulet of Restoration | Surviving hit of at least 2 damage, HP strictly below 20% after damage | 2 s | 1800 s |

The six matrices use their corresponding client Armor slot. The amulet fits all
classes. The seal fits Paladin only. Its MP reserve is the Index cap (300), with
no regeneration: two activations at most per attempt. No Healing is required to
model its independently declared self-Invulnerable activation, so Healing is
explicitly omitted. This is a deliberate simplification from TG2/TG3, not a claim
that the live item has lost that effect.

Ability input is evaluated before the combat tick. A protected attack is blocked
and cannot trigger hit effects. An unprotected surviving hit evaluates Armor then
Ring from the same post-damage HP, even if Armor just started protection. Each item
has its own cooldown. Overlap uses the latest expiry, never summed durations;
this deterministic convention is not proof of live-client concurrent proc order.
Thresholds use the temporary max HP while a consumable is active. Countdown and
pause consume no duration/cooldown; restarts rebuild all state from saved choices.

Settings v3 reads v2/v1 without changing their storage keys. Canonical compatible
choices become prepared swaps; invalid class/slot/item choices are ignored with
a visible notice. Numeric totals and the selected TG3 consumable are retained.
Records still use the v2 namespace, with `index-v3-swaps-postHit`, class, canonical
Ability/Armor/Ring swaps, consumable, seed, build and existing scenario parameters.
The rules discriminator separates TG4 results because Healing has been removed.
The previous v1 and TG2/TG3 v2 keys remain unchanged and readable in Legacy records;
no old record is overwritten or destructively migrated.

## Artwork

The supplier attributes sprites to DECA / Realm of the Mad God. This includes
shade, tendril, arrows, spikes, player strips, fog and composed floor; no extraction
manifest establishes which bytes were taken directly from a client versus
TPGsim. A targeted decoded-RGBA comparison found identical upstream TPGsim pixels
for all four single-frame arrows/spikes, fog, shade frame 1 and tendril frame 2.
Thus these are copied/repacked artwork, not newly drawn substitutes. The Index
already names the five special items, but their 8×8 catalogue artwork is not
this simulator's animated character/room fixture; no second catalogue is added.

## Fonts

Unmodified Inter and Grenze Gotisch (latin) WOFF2 files are distributed with
their complete copyright notices and SIL Open Font License 1.1 texts:

- [Inter-OFL.txt](fonts/Inter-OFL.txt), retrieved from
  https://github.com/rsms/inter/blob/master/LICENSE.txt
- [GrenzeGotisch-OFL.txt](fonts/GrenzeGotisch-OFL.txt), from the
  `@fontsource-variable/grenze-gotisch` package, as the font itself: the titles
  of the boss trainer use the same one.

The archive did not include Inter's licence text. No RIN picture or ChronoType
font is carried.

## Level and menu layout

The archive's menu let the player set a "Level". It is not an in-game character
setting in this simulator: the engine uses it only to pace the tendril arrow
salvos (the interval between salvos is `31 - 3 x level` ticks plus a random
spread, and a salvo holds up to `10 + level` arrows). The setting was removed
from the menu as too subjective. The engine keeps the archive's default of 5,
and saved settings are forced to it, so every scenario, fixture and best-run key
keeps its previous meaning. Older saves that stored another level are read with
that field ignored; their records stay under their existing keys.

The menu is one screen, a twin of the boss trainer's preparation screen in this
room's colours: the character and its three totals on the left, the fight's
settings and the way in at the centre, the King and the best run on the right.
The prepared swaps, the max-HP boost, the handicap and the controls open lists
of their own. The damage shown under each projectile is the engine's own formula
(`onHit`) for the totals chosen; `tests/training-swaps.test.js` compares the two.
In touch play a tap on the arena is the space bar. These are interface changes
only: no rule, damage, collision or timing value is touched.

The class pictures are the client's, from the Theory Crafting sheet:
`tools/build-training.js` cuts each class standing and its three walking frames
into `training/classes.png`.

## Build

`npm run build` includes `docs/training/` and its entry below the home planet.
The engine is loaded only when the training page opens. The single-file download
retains its self-contained format and does not load the separate HTTP page.
No backend or network service is used by the game. Publication is a separate
operation requiring the user's explicit authorization.

## The King

`assets/s_king.png` is not from the archive: its two frames are the idle frames of the
client object `shtrs The Forgotten King` (atlas `theShattersObjects32x32`), trimmed to the
figure. The King stands at the centre of the room for the whole Patience phase and, as
RealmEye's Forgotten King page says, does not attack and cannot be hurt; he is drawn only.

## Every other boss (Training Ground 3)

`training/bosses/` is [Dodge Hell Training](https://github.com/raphaelbp12/dodge-hell-training)
by Raphael Parreira, the way the Test of Patience is Mxple's TPGsim: his game,
built as Realm Tools hosts it and credited here. Its repository has no licence
file and its README gives no reuse licence, as with TPGsim. Its phase picker,
gear and pet rules are his. The ten fights the hall shows have since been
corrected here against recordings, the client and RealmEye: see "The ten fights
of the hall" below.

`tools/vendor-dodge-hell.js` builds a local clone (default
`../dodge-hell-training/app`) with `VITE_HOST=realm-tools` and a relative base,
and writes the result and its `SOURCE.json` (commit, branch, count of local
changes) to `web/assets/dodge-hell/`. `tools/build-training.js` copies that
folder to `docs/training/bosses/`; without it the Training Ground still builds,
with Patience alone.

Hosted by Realm Tools, only its fights are kept: its own site (title, pages,
Replays, Help, Discord) is left out. Realm Tools' own screens stand in front of
them, written in the clone under `app/src/ui/hall/` and shown only when built
with `VITE_HOST=realm-tools`: a hall of stained-glass windows, one per dungeon
(frames, lead and glow drawn here, not taken from any game), each its boss on
the ground of its room, moving through its client frames, and its portal in the
rose; pointing at one opens its fights or its harder version (the Nest and the
Plagued Nest, which then takes its own name and portal, the client's Advanced
Nest Portal); `#boss/3` opens a phase directly. Oryx's Sanctuary shows Oryx
himself as his room's arrival shows him (back turned, cape in the wind, glass in
hand; pointed at, he throws it and turns), the Crystal Worm stands in the Fungal
Cavern, where it lives (GC Gigantic Cave Portal, GC Grass), whole: head, body
and tail. Then a preparation screen dressed in that room's colours, with the
phases in two columns, who fights, and what they carry. In the fight the camera
keeps the game's scale: zoom 1 is the game's own view, 15 tiles tall, on any
screen. The fight screen is Realm Tools' own: the arena fills the screen, the
boss's crest at the top (its window, its name, its life notched at every phase,
the phase and its clock), the phase track on the right (a click practises that
phase on repeat), the time and the untouched streak at the top right, the
character's plate at the bottom (portrait, HP and MP in their stat colours,
effects), all in the room's colours; the pause and the end card are themed the
same way. Right click casts the ability, as in the game, besides its key.

None of the fights imported from exalted-sanctum
(github.com/raymondbweaver/exalted-sanctum, AGPL-3.0) is published here. The
clone keeps them for local play (its Archive), but its build for Realm Tools
leaves them out (`withoutSanctumPlugin` in the clone's `app/vite.config.ts`):
their enemy files are not bundled, their encounters and difficulties are dropped,
and the hall shows only the dungeons whose fights are the trainer's own or come
from Fight Lab recordings. Projectile values and pictures in the bundle are the
client's.
The end-of-fight card keeps Retry and Home only: no replays. The game reads the
characters of the site's own storage (`rotmg-tools/characters/v1`,
`web/roster.js`): class, skin, the worn items its classes can hold, and the pet
with its rarity and abilities. `?character=<id>` chooses one on arrival.

Its pictures are the client's, cut by Realm Tools into the clone's
`app/src/assets/rotmg-sprites/` (excluded from that repository): creatures,
projectiles, class skins, pets, item icons, and the floors of Oryx's Sanctuary
(Miasma and Celestial, from a Fight Lab recording; the unseen walls are filled
with the room's own wall), of the Patience room (this simulator's floor) and of
the Plagued Nest (a Fight Lab recording of 18 December 2026, with its own EH
Plagued Wall). The Nest is the same room: its picture is that recording
repainted with the Nest's tiles, matched by name (EH UnderPartialFloor Venom,
EH UnderBossPartialFloor Venom, EH Floor, EH Static Partial Floor and EH Wall
for their Plague/Plagued twins). The Leucoryx phase, Kitsune Umi and Crystal
Worm have no recorded room yet and play on the game's own ground; their windows
and menus show a mosaic of their dungeon's ground tiles from the client (MV
Courtyard Arena 1 and 2, GC Grass), the Leucoryx one the Sanctuary's floor
washed pale.

In both Nests the liquid is now the room's own tiles, cell by cell from the
recording (the outer ring and the centre pond, client speed 0.75): standing in
it hurts and slows as his honey did, and the circle and diamond he drew over it
are no longer drawn, the room's picture showing it.

The Plagued Nest is added here, in the clone, as a variant of his Nest: the same
Queen (client `EH King Bee`) and the same eight phases, changed where the 18
December recording shows the plagued fight doing otherwise. The recording holds
the whole fight, from full life to the kill (121.8 s to 190.8 s), and gives,
with the client's values for every shot: the green colour of phase 2 (aimed
spreads of four EH Queen Green Stingers, rings of 18 large ones); the EH Green
Ball spiral of phase 3; in phase 4 the green glaive ring and the four-colour
hive spiral his Nest left out (green, spiral, range and plain Hive Shots, 4-arm
rings every 0.81 s turning 20 degrees); in phase 6 a three-arm machine gun (1, 3,
5 then 6 Small Red Stingers an arm, every 0.2 s, turning 8 degrees) instead of
the Nest's two arms; the green sub-phase of phase 7 (rings of 8 large green
stingers, a spiral of Hive Green Shots, a fast spiral of slow Green Balls); and
the rings of 10 Small Yellow Stingers and 10 Blue Glaives of phase 8. Phase 5's
red and yellow and phase 7's red, blue and yellow went by too fast to show and
keep the Nest's. The private server
`exalted-sanctum` (AGPL-3.0) was read only to compare: its Nest thresholds
match these phases, it has no plagued fight, and none of its code or data is
used.

## The ten fights of the hall

On 22 December 2026 each fight the hall shows was compared, phase by phase, with
its best source, and corrected in the clone: where everything stands and moves,
the rhythm, turn, speed and life of every shot, and what ends each phase. Where
a recording exists the corrected fight was played along the recorded path and
its volleys matched with the recorded ones. A phase in which the boss cannot be
hurt now ends as in the game, when its guards are dead, and not on a clock; the
recorded length is only the longest it can last. The life of guards and minions
is reduced for one player.

| Fight | Where it comes from now |
| --- | --- |
| Plagued Nest | A recording of the whole fight, checked against the client; RealmEye for what that run did not show. |
| The Nest | The hives, bees and Beehemoths of the Plagued recording, which it shares; the rest from the author's video study and RealmEye. Which corner has no hive is not known: the three colours keep their recorded corners. |
| Moonlight Village | A recording of the whole fight: places, walks, beats, turns and curved shots of all eleven phases, the yellow and red signs that announce a shot, and the bosses' five trials, which end when the active one's life runs out. |
| Kitsune Umi | Not recorded. Shots from the client and RealmEye; room, lantern and clock from the recorded bosses of the same dungeon; positions and rhythms from a fan simulator used with its author's permission. Her Damage phases and True Umi are missing: nothing describes them well enough. |
| Oryx: Celestial | A recording that holds the attack twice; the silence from RealmEye. |
| Oryx: Miasma | Not recorded. The red portals follow the same objects recorded in another phase of the same boss, the shots the client; the rhythms stay the author's. |
| Archbishop Leucoryx | Not recorded. RealmEye's description and the client's shots; the time between bursts, the spacing of the rays and the order of the gaps are approximate. |
| The Forgotten King: Patience | Not recorded. RealmEye's length, chases and conditions and the client's shots; the number of tendrils and their rate stay the author's. |
| Crystal Worm Mother | A recording of the whole fight: thirteen phases, one body that follows her head, the Father, the Child, the bombs and the rising water; two bomb damages from RealmEye. |
| Crystal Cavern | A recording of the whole fight; the Cyclops' third stand from RealmEye. |

What the game draws at random (the order of attacks, the side of a rain) is
played in the recorded order or drawn by the fight's own seed. Rules versions:
killer-bee-queen-nest-paladin-v28, plagued-nest-v3, moonlight-triad-v2,
kitsune-umi-paladin-v7, celestial-paladin-v5, miasma-paladin-v4,
leucoryx-paladin-v10, patience-paladin-v5, crystal-worm-mother-v3,
crystal-cavern-v2.
