'use strict';
// Mechanical extraction moved unchanged from build-theorycraft.js.
// Only build-index supplies source text; this module never opens source files.
const fs = require('fs'), path = require('path');
const conditionsOf = require('./item-conditions');
/*
 * What the game calls a thing on screen.
 *
 * The client files an object under a working name and, where that name is not
 * the one players see, gives the real one in DisplayId. Every set item is like
 * that - 3ArcherST3 is the Targeting Monocular, RWMysticST3 is the Bronze
 * Pocketwatch - so a page that showed the id was showing the developer's
 * shorthand to a reader who has only ever seen the other one.
 */
const nameOf = one => {
  const m = /<DisplayId>([^<]*)<\/DisplayId>/.exec(one.body);
  return ((m && m[1]) || one.id).trim();
};

/* A number out of a tag, whether or not the tag carries attributes. */
const num = (body, tag, attr) => {
  const m = attr
    ? new RegExp('<' + tag + '[^>]*' + attr + '="([^"]+)"').exec(body)
    : new RegExp('<' + tag + '[^>]*>([^<]*)</' + tag + '>').exec(body);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : undefined;
};
const text = (body, tag) => {
  const m = new RegExp('<' + tag + '[^>]*>([^<]*)</' + tag + '>').exec(body);
  return m ? m[1].trim() : undefined;
};

/*
 * The shot an item throws.
 *
 * Speed is given in tenths of a tile a second and life in milliseconds, so
 * the range is the two multiplied - which is how a Short Sword comes out at
 * three and a half tiles and an Energy Staff at eight and a half.
 */
function burstOf(body) {
  const many = num(body, 'BurstCount');
  if (!many || many < 2) return undefined;

  const most = num(body, 'BurstDelay');
  const least = num(body, 'BurstMinDelay');

  if (most === undefined && least === undefined) return undefined;

  return {
    many,
    wait: most === undefined ? least : most,
    rush: least === undefined ? most : least
  };
}

/*
 * Tags such as RateOfFire and NumProjectiles may live inside Subattack.
 * Remove those blocks when asking what belongs directly to the item.
 */
function withoutSubattacks(body) {
  return body.replace(/<Subattack\b[^>]*>[\s\S]*?<\/Subattack>/g, '');
}

/*
 * How far a shot gets, in tiles.
 *
 * Speed times lifetime only for a shot that keeps its speed. Speed, the
 * acceleration and the clamp are all in tenths of a tile: a shot slows (or
 * speeds up) from AccelerationDelay on until it reaches SpeedClamp, and
 * keeps that speed after. A shot slowed with no clamp may stop and come back,
 * and then its reach is where it turned. A boomerang turns at half its life.
 * Checked against RealmEye's stated ranges: 486 weapons agree, among them
 * General's Arsenal's 4.25 tiles (15 tiles/s for 0.2 s, then 5 tiles/s),
 * where speed times life said 6.75.
 */
/*
 * And a shot that starts to circle. From CircleTurnDelay on it flies at
 * CircleTurnAngle to the line back to where it was fired: at 90 degrees it
 * orbits there at the distance it had reached, at less it spirals outward.
 * So only the part of its speed that still points away counts. RealmEye
 * agrees: the Fury Flail's anvil reaches 4.6 tiles (23 tiles/s for 0.2 s,
 * where speed times life said 23), Earthen Ward 6, Kaiken 4.48.
 */
function reachOf(inner) {
  const circle = num(inner, 'CircleTurnDelay');
  const lives = num(inner, 'LifetimeMS');
  if (circle === undefined || lives === undefined || circle >= lives) return straightReachOf(inner);
  const before = straightReachOf(inner, circle);
  const after = straightReachOf(inner);
  if (before === undefined || after === undefined) return undefined;
  const outward = Math.max(0, Math.cos((num(inner, 'CircleTurnAngle') || 0) * Math.PI / 180));
  return Math.round((before + outward * Math.max(0, after - before)) * 10 + 1e-9) / 10;
}

function straightReachOf(inner, untilMs) {
  const speed = num(inner, 'Speed');
  const lived = num(inner, 'LifetimeMS');
  if (speed === undefined || lived === undefined) return undefined;
  const lives = untilMs === undefined ? lived : Math.min(lived, untilMs);
  const v0 = speed / 10, life = lives / 1000;
  const acc = num(inner, 'Acceleration');
  const boomerang = /<Boomerang\s*\/>/.test(inner);
  // Worked in tenths of a tile, as the client states it, so 18 tiles/s for
  // 0.475 s stays 8.6 rather than becoming 8.549999.
  if (!acc) return Math.round(speed * lives / 1000 / (boomerang ? 2 : 1)) / 10;
  let far;
  {
    const a = acc / 10;
    const delay = Math.min(life, (num(inner, 'AccelerationDelay') || 0) / 1000);
    const clamp = num(inner, 'SpeedClamp');
    const limit = clamp === undefined ? undefined : clamp / 10;
    const rest = life - delay;
    // When the speed reaches its clamp, or nought for a slowing shot that has none.
    const until = limit !== undefined ? (limit - v0) / a : a < 0 ? -v0 / a : Infinity;
    const free = until >= 0 ? Math.min(rest, until) : rest;
    far = v0 * delay + v0 * free + a * free * free / 2;
    if (rest > free && limit !== undefined) far += limit * (rest - free);
  }
  if (boomerang) far /= 2;
  return Math.round(far * 10 + 1e-9) / 10;
}

/*
 * The patterns of a Subattack, in the order it fires them.
 *
 * Most Subattacks fire the same volley every time. A few list several
 * ProjectilePatterns instead, and those are a cycle: each attack fires the
 * next one. The Phantom Sickle swings one, then three, then five; the
 * Razorthorn Branch alternates one and two and makes every seventh a burst
 * of five, then waits out a pattern that fires nothing - which RealmEye
 * reads the same way ("Shots 1 / 3 / 5", "every 7th shot is a 5 shot
 * burst"). Reading only the first NumProjectiles counted one shot an attack
 * where the Sickle averages three.
 */
function patternsOf(inner, fallback) {
  const out = [];
  for (const m of inner.matchAll(/<ProjectilePattern\b([^>]*)>([\s\S]*?)<\/ProjectilePattern>/g)) {
    const ref = /\bprojectileId="([^"]+)"/.exec(m[1]);
    out.push({ projectile: ref ? ref[1] : fallback, many: num(m[2], 'NumProjectiles') ?? 1 });
  }
  return out;
}

/*
 * The Abilities of an item that each name the Subattack they throw.
 *
 * A Druid's sigil has two: its "Normal Ability" (attackIndex 0) and the one
 * of the animal it turns into (attackIndex 1). One cast throws one of them,
 * never both, and reading every Subattack at once gave the Sigil of the Rhino
 * two shots where it throws one. The first Ability is what the item does in
 * the hand, whichever Subattack it names: the Trick Star's names the second.
 *
 * One entry per Ability: its name, the place of its Subattack among the
 * item's, and the item with that Subattack alone.
 * Nothing where no Ability names one, or where one names what is not there.
 */
function formsOf(body) {
  const attr = (attrs, name) => (new RegExp('\\b' + name + '="([^"]*)"').exec(attrs) || [])[1];
  const thrown = [...body.matchAll(/<Subattack\b([^>]*)>[\s\S]*?<\/Subattack>/g)]
    .map(([whole, attrs], place) => ({ whole, place, at: Number(attr(attrs, 'index') ?? place) }));
  const forms = [...body.matchAll(/<Ability\b([^>]*)>/g)].map(([, attrs]) => ({ name: attr(attrs, 'name'), at: attr(attrs, 'attackIndex') }))
    .filter(one => one.at !== undefined)
    .map(({ name, at }) => ({ name, own: thrown.find(one => one.at === Number(at)) }));
  if (!forms.length || forms.some(one => !one.own)) return undefined;
  return forms.map(({ name, own }) => ({ name, place: own.place, body: withoutSubattacks(body) + own.whole }));
}

/* What the item throws in the hand; and what it throws in each of its other forms, by the name of the form. */
function shotOf(body) {
  const forms = formsOf(body);
  return forms ? readShots(forms[0].body, true) : readShots(body);
}
function otherForms(body) {
  const forms = (formsOf(body) || []).slice(1)
    .map(one => ({ name: one.name, fires: readShots(one.body, true) })).filter(one => one.name && one.fires);
  return forms.length ? forms : undefined;
}

/*
 * Read projectiles and preserve the relation between every Subattack and
 * the projectileId it actually fires. `fanned`: each keeps its own arc gap,
 * the one an ability's bolts leave at (a weapon's channels are aimed down one
 * line, and the item's own ArcGap is on the item).
 */
function readShots(body, fanned) {
  const direct = withoutSubattacks(body);
  const baseRate = num(direct, 'RateOfFire');
  const baseMany = num(direct, 'NumProjectiles');
  const baseBurst = burstOf(direct);

  const projectiles = new Map();
  let unnamed = 0;

  for (const m of body.matchAll(
    /<Projectile\b([^>]*)>([\s\S]*?)<\/Projectile>/g
  )) {
    const attrs = m[1];
    const inner = m[2];

    const idMatch = /\bid="([^"]+)"/.exec(attrs);
    const id = idMatch ? idMatch[1] : String(unnamed++);

    const low = num(inner, 'MinDamage');
    const high = num(inner, 'MaxDamage');
    const flat = num(inner, 'Damage');
    const fast = num(inner, 'Speed');
    const lives = num(inner, 'LifetimeMS');

    if (
      low === undefined &&
      high === undefined &&
      flat === undefined
    ) continue;

    projectiles.set(id, {
      low: low === undefined
        ? (high === undefined ? flat : high)
        : low,

      high: high === undefined
        ? (low === undefined ? flat : low)
        : high,

      fast: fast === undefined
        ? undefined
        : fast / 10,

      reach: reachOf(inner),

      pierce: /<ArmorPiercing\s*\/>/.test(inner) || undefined,
      through: /<MultiHit\s*\/>/.test(inner) || undefined,

      amp: num(inner, 'Amplitude'),
      freq: num(inner, 'Frequency'),

      moves: (() => {
        const how = [];

        if (/<Parametric\s*\/>/.test(inner)) {
          how.push('parametric');
        }

        if (/<Boomerang\s*\/>/.test(inner)) {
          how.push('boomerang');
        }

        if (/<Wavy\s*\/>/.test(inner)) {
          how.push('wavy');
        }

        if (
          /<Amplitude>/.test(inner) &&
          /<Frequency>/.test(inner)
        ) {
          how.push('weaving');
        }

        if (/<Acceleration>/.test(inner)) {
          how.push('speeding up');
        }

        return how.length
          ? how.join(', ')
          : undefined;
      })()
    });
  }

  const subattacks = [];

  for (const m of body.matchAll(
    /<Subattack\b([^>]*)>([\s\S]*?)<\/Subattack>/g
  )) {
    const attrs = m[1];
    const inner = m[2];

    const ref = /\bprojectileId="([^"]+)"/.exec(attrs);
    if (!ref) continue;

    const patterns = patternsOf(inner, ref[1]);
    if (patterns.length) {
      /*
       * One channel per projectile, firing on average what the cycle fires
       * of it per attack, so the rate and the damage stay those of the
       * client. The cycle itself is kept as said, a nought for a pattern
       * whose shot does no damage (the Razorthorn's wait).
       */
      const harmless = id => {
        const one = projectiles.get(id);
        return !one || (!Number(one.low || 0) && !Number(one.high || 0));
      };
      const volley = patterns.map(one => (harmless(one.projectile) ? 0 : one.many));
      const fired = new Map();
      for (const one of patterns) fired.set(one.projectile, (fired.get(one.projectile) || 0) + one.many);
      for (const [id, many] of fired) {
        const projectile = projectiles.get(id);
        if (!projectile) continue;
        subattacks.push({
          ...projectile,
          subattack: true,
          projectile: id,
          many: Math.round(many / patterns.length * 1000) / 1000,
          volley,
          rate: num(inner, 'RateOfFire') ?? baseRate,
          burst: burstOf(inner) || baseBurst
        });
      }
      continue;
    }

    const projectile = projectiles.get(ref[1]);
    if (!projectile) continue;

    subattacks.push({
      ...projectile,
      subattack: true,
      projectile: ref[1],
      many: num(inner, 'NumProjectiles') ?? baseMany ?? 1,
      fan: fanned ? num(inner, 'ArcGap') : undefined,
      rate: num(inner, 'RateOfFire') ?? baseRate,
      burst: burstOf(inner) || baseBurst
    });
  }

  if (subattacks.length) {
    /*
     * Zero-damage projectiles are sometimes invisible machinery attached
     * to the real attack. If real damaging channels exist, combat data uses
     * those rather than presenting the machinery as an attack.
     */
    const damaging = subattacks.filter(one =>
      Number(one.low || 0) !== 0 ||
      Number(one.high || 0) !== 0
    );

    return damaging.length
      ? damaging
      : subattacks;
  }

  const out = [...projectiles.values()];
  return out.length
    ? out
    : undefined;
}

/*
 * A statistic given as a share of another one.
 *
 * The Wretched Rags do not add life; they say IncrementStatRelative minus
 * fifty per cent of MAXHP and plus a hundred per cent of MAXMP, which on a
 * wizard with nine hundred mana is eight hundred and fifty life. Thirty-nine
 * things in the game are built this way, and read as flat bonuses they read
 * as nothing at all - which is why a build made of them came out lighter on
 * the page than it is in the game.
 */
function shareOf(body) {
  const out = [];
  for (const m of body.matchAll(
    /<ActivateOnEquip\s+([^>]*)>\s*IncrementStatRelative\s*</g)) {
    const attrs = m[1];
    const stat = /stat="([^"]+)"/.exec(attrs);
    const of = /statRelativeTo="([^"]+)"/.exec(attrs);
    const amount = /amount="([^"]+)"/.exec(attrs);
    const n = amount ? Number(amount[1]) : NaN;
    if (!stat || !of || !Number.isFinite(n)) continue;
    out.push({ stat: stat[1], of: of[1], pct: n });
  }
  return out.length ? out : undefined;
}

/*
 * A share of what the rest of the gear gives.
 *
 * The same mutator the relative enchantments use, and a few items carry it
 * too: the Ring of Cubed Wisdom is a hundred and seventy-five per cent of
 * your bonus wisdom as life, two hundred and fifty as mana, and fifteen of
 * everything else - which is the whole ring. Read as nothing, it was a ring
 * that gave five wisdom.
 */
function bonusOf(body) {
  const out = [];
  for (const m of body.matchAll(
    /<ActivateOnEquip([^>]*)>BonusStatRelative<\/ActivateOnEquip>/g)) {
    const stat = /stat="([^"]+)"/.exec(m[1]);
    const of = /statRelativeTo="([^"]+)"/.exec(m[1]);
    const amount = /amount="([^"]+)"/.exec(m[1]);
    const n = amount ? Number(amount[1]) : NaN;
    if (!stat || !of || !Number.isFinite(n)) continue;
    out.push({ stat: stat[1], of: of[1], pct: n });
  }
  return out.length ? out : undefined;
}

/* What a piece of gear, or an enchantment, is worth for being worn. */
function wornOf(body) {
  const out = {};
  for (const m of body.matchAll(
    /<ActivateOnEquip\s+([^>]*)>\s*IncrementStat\s*</g)) {
    const attrs = m[1];
    const stat = /stat="([^"]+)"/.exec(attrs);
    const amount = /amount="([^"]+)"/.exec(attrs);
    if (!stat || !amount) continue;
    const n = Number(amount[1]);
    if (!Number.isFinite(n)) continue;
    out[stat[1]] = (out[stat[1]] || 0) + n;
  }
  return Object.keys(out).length ? out : undefined;
}

/*
 * What an enchantment makes a weapon fire.
 *
 *   <SetSubAttack subAttackIndex="4" subAttackObject="X">0</SetSubAttack>
 *
 * The attribute is where X files the sub-attack, the number in the middle is
 * the weapon's: X's sub-attack 4 takes the place of the weapon's sub-attack 0.
 * That is how the twenty-four Paths share a few objects, and how Spellsword
 * Mastery touches the Rapier's lunge (its sub-attack 1) and not its slash.
 * <AddSubAttack> fires beside everything the weapon has, so it takes no place.
 *
 * One entry per tag, with the shots of that one sub-attack: how many, at what
 * rate, in what bursts. Reading every shot of the object and the object's own
 * rate gave Consuming Void's 700-800 shot the pace of the two small ones.
 *
 * A combo (Bar Brawler) is a cycle of patterns: `many` is what one attack
 * fires on average and `volley` the cycle, a nought where it fires nothing.
 * Two projectiles alike in everything (the Stone Guardian's left and right
 * slashes) are one shot.
 *
 * `ahead` is how many tiles in front of the fighter it starts, where the
 * client puts it there (PosOffset is "sideways,forward"): Fractured Blade's
 * splinters leave from three tiles ahead, and `reach` is counted from there.
 * `conditions` is what the shot itself puts on whom it hits, as the client
 * says it of a weapon's: Bone Claws bleeds for 30 a second.
 */
function enchantShots(mutators, byName) {
  const attr = (attrs, name) => (new RegExp('\\b' + name + '="([^"]+)"').exec(attrs) || [])[1];
  const out = [];
  for (const [, tag, attrs, at] of mutators.matchAll(/<(Add|Set)SubAttack\b([^>]*)>([^<]*)<\/\1SubAttack>/g)) {
    const from = byName.get(attr(attrs, 'subAttackObject'));
    if (!from) continue;
    const wanted = Number(attr(attrs, 'subAttackIndex') || 0);
    const one = [...from.body.matchAll(/<Subattack\b([^>]*)>[\s\S]*?<\/Subattack>/g)]
      .find(([, said], i) => Number(attr(said, 'index') ?? i) === wanted);
    if (!one) continue;
    let unnamed = 0;
    const flies = new Map([...from.body.matchAll(/<Projectile\b([^>]*)>[\s\S]*?<\/Projectile>/g)]
      .map(([body, said]) => [attr(said, 'id') ?? String(unnamed++), body]));
    const ahead = Number((/<PosOffset>[^<,]*,([^<]*)</.exec(one[0].replace(/<ProjectilePattern\b[\s\S]*?<\/ProjectilePattern>/g, '')) || [])[1]);
    const shots = [];
    for (const { subattack, projectile, volley, ...shot } of readShots(withoutSubattacks(from.body) + one[0]) || []) {
      // The exact share of the cycle, where a weapon's record keeps three decimals of it.
      if (volley) shot.many = Math.round(shot.many * volley.length) / volley.length;
      if (shot.rate === undefined) shot.rate = 1;
      if (ahead) shot.ahead = ahead;
      const puts = conditionsOf(flies.get(projectile) || '').map(({ projectile: its, ...one }) => one);
      if (puts.length) shot.conditions = puts;
      const same = other => JSON.stringify({ ...other, many: 0, volley: 0 }) === JSON.stringify({ ...shot, many: 0, volley: 0 });
      const twin = shots.find(same);
      if (twin) twin.many += shot.many;
      else shots.push(volley ? { ...shot, volley } : shot);
    }
    // One kind of shot, as many every time: not a cycle after all.
    if (shots.length === 1 && shots[0].volley && shots[0].volley.every(n => n === shots[0].many)) delete shots[0].volley;
    if (shots.length) out.push({ how: tag === 'Set' ? 'set' : 'add', at: tag === 'Set' ? Number(at) || 0 : undefined, shots });
  }
  return out.length ? out : undefined;
}

module.exports = function extractMechanics({root, byType, byName, documents}) {
/* ---------------- the six classes ---------------- */
const GROWN = {
  MaxHitPoints: 'hp', MaxMagicPoints: 'mp', Attack: 'att', Defense: 'def',
  Speed: 'spd', Dexterity: 'dex', HpRegen: 'vit', MpRegen: 'wis'
};
const classes = [];
for (const [, one] of byType) {
  if (!/<Player\s*\/>/.test(one.body)) continue;
  const grow = {};
  for (const m of one.body.matchAll(
    /<LevelIncrease\s+min="(-?\d+)"\s+max="(-?\d+)"\s*>(\w+)<\/LevelIncrease>/g)) {
    const key = GROWN[m[3]];
    if (key) grow[key] = (Number(m[1]) + Number(m[2])) / 2;
  }
  const gear = text(one.body, 'Equipment') || '';
  const slots = (text(one.body, 'SlotTypes') || '').split(',')
    .map(x => Number(x.trim())).filter(n => n > 0);
  classes.push({
    name: one.id,
    about: text(one.body, 'Description'),
    hp: num(one.body, 'MaxHitPoints'), hpTop: num(one.body, 'MaxHitPoints', 'max'),
    mp: num(one.body, 'MaxMagicPoints'), mpTop: num(one.body, 'MaxMagicPoints', 'max'),
    att: num(one.body, 'Attack'), attTop: num(one.body, 'Attack', 'max'),
    def: num(one.body, 'Defense'), defTop: num(one.body, 'Defense', 'max'),
    spd: num(one.body, 'Speed'), spdTop: num(one.body, 'Speed', 'max'),
    dex: num(one.body, 'Dexterity'), dexTop: num(one.body, 'Dexterity', 'max'),
    vit: num(one.body, 'HpRegen'), vitTop: num(one.body, 'HpRegen', 'max'),
    wis: num(one.body, 'MpRegen'), wisTop: num(one.body, 'MpRegen', 'max'),
    grow,
    slots: slots.slice(0, 4),
    /*
     * The starting kit, by position rather than by what happens to be there.
     * The list is weapon, ability, armour, ring, and then the pack - and a
     * class with no starting ring writes minus one in that place. Dropping
     * the empties first slid the health potion out of the pack and onto the
     * ring finger.
     */
    kit: gear.split(',').slice(0, 4).map(x => {
      const t = Number.parseInt(x.trim(), 16);
      const got = Number.isFinite(t) && t > 0 && byType.get(t);
      return got ? nameOf(got) : null;
    })
  });
}
classes.sort((a, b) => a.name.localeCompare(b.name));

/*
 * Which of the four hands a slot number belongs to.
 *
 * The client numbers slots rather than naming them, and the numbering is by
 * kind of item - a staff is seventeen, a wand is eight - so the four groups
 * are read off the classes themselves: whatever slot a class's first hand
 * takes is a weapon slot, its second an ability, and so on. That way a new
 * kind of weapon in a future update lands in the right place without this
 * file being edited.
 */
const HANDS = ['weapon', 'ability', 'armor', 'ring'];
const handOf = new Map();
for (const one of classes) {
  one.slots.forEach((slot, i) => { if (HANDS[i]) handOf.set(slot, HANDS[i]); });
}

function itemOf(one, hand, slot, labels) {
  const direct = withoutSubattacks(one.body);
  return {
    name: nameOf(one),
    // The client's own name for it, which is what its picture is filed under.
    id: one.id,
    hand,
    slot,
    /*
     * Soulbound, and kept anyway.
     *
     * Two thirds of the catalogue is soulbound, and a list of things nobody
     * can trade for is a poor place to start planning - so the page hides
     * them by default. It does not throw them away, because the build a
     * player actually has is very often made of them, and a bench that
     * cannot be shown that build cannot answer a question about it.
     */
    sb: /<Soulbound\s*\/>/.test(one.body) ? 1 : undefined,
    shown: nameOf(one),
    tier: num(one.body, 'Tier'),
    bag: num(one.body, 'BagType'),
    mp: num(one.body, 'MpCost'),
    rate: num(direct, 'RateOfFire'),
    many: num(direct, 'NumProjectiles'),
    fan: num(direct, 'ArcGap'),
    worn: wornOf(one.body),
    share: shareOf(one.body),
    rel: bonusOf(one.body),
    /*
     * Weapons that fire in bursts.
     *
     * Fifty-one of them do: a run of shots at the usual rate and then a pause
     * before the next run, which is the whole character of a longbow or the
     * S.T.A.F.F. The client gives the length of the run and the two ends of
     * the pause - longest at no dexterity, shortest at the cap - and a page
     * that reads none of it has the weapon firing without pause, which both
     * looks wrong and counts the damage of about two weapons.
     */
    burst: burstOf(direct),
    shots: shotOf(one.body),
    // What the ability actually does, when it is not simply a projectile.
    does: text(one.body, 'Activate'),
    /*
     * How an ability really fires.
     *
     * A spell does not declare NumProjectiles the way a weapon does; it
     * declares an Activate, and that is where the count lives - a Fire Spray
     * says numShots sixteen. Reading only NumProjectiles counted one bolt
     * where the game throws sixteen, which understated every nova on the
     * page by a factor of sixteen.
     *
     * An Activate also says how a stat improves it: above a stated floor,
     * each point adds a fraction of a shot and a fraction of the damage. The
     * stat is the client's too - wisdom for most, but the Mad Javelin grows
     * with attack, the Tablet of the King's Avatar with dexterity. And it is
     * not always the first Activate that says so: the Javelin's first is its
     * boost to attack, its second the throw that scales. So the shots come
     * from the first, as they always have, and the scaling from the one that
     * scales a hit.
     */
    cast: (() => {
      const all = [...one.body.matchAll(/<Activate\s+([^>]*)>/g)].map(m => m[1]);
      if (!all.length) return undefined;
      const attr = (raw, name) => {
        const got = new RegExp('\\b' + name + '="([^"]+)"').exec(raw);
        const n = got ? Number(got[1]) : undefined;
        return Number.isFinite(n) ? n : undefined;
      };
      const grows = all.find(a => /\bstatModScalingMin=/.test(a) && /\bstatMod(Damage|NumShots)=/.test(a))
        || all.find(a => /\bstatModScalingMin=/.test(a));
      const shots = attr(all[0], 'numShots');
      const from = grows && attr(grows, 'statModScalingMin');
      if (shots === undefined && from === undefined) return undefined;
      const out = {};
      if (shots !== undefined) out.shots = shots;
      if (from !== undefined) {
        out.from = from;
        const dmg = attr(grows, 'statModDamage');
        const more = attr(grows, 'statModNumShots');
        if (dmg !== undefined) out.dmg = dmg;
        if (more !== undefined) out.more = more;
        const stat = /\bscalingStat="([^"]+)"/.exec(grows);
        // One item spells it MAHMP; it means MAXMP.
        if (stat && stat[1] !== 'WIS') out.stat = stat[1] === 'MAHMP' ? 'MAXMP' : stat[1];
      }
      return out;
    })(),
    set: text(one.body, 'SetName'),
    /*
     * How long the game makes you wait before using it again.
     *
     * The page worked an ability's rate out of its mana cost alone - how long
     * until you can afford it again - which is only half the rule. Eighty-two
     * items carry the client's COOLDOWN label and not one of them carried the
     * number, because nothing here ever read it. An ability that is cheap and
     * slow was therefore counted as firing as fast as the mana came back, and
     * every figure downstream of that was too high.
     *
     * Undefined where the client does not say, and the page falls back to the
     * mana rule alone, which is what it always did. So this is worth nothing
     * until the generator is next run against a client, and costs nothing
     * before then.
     */
    cool: (() => {
      const n = Number(text(one.body, 'Cooldown'));
      return Number.isFinite(n) && n > 0 ? n : undefined;
    })(),
    labels: labels || undefined
  };
}

/* ---------------- everything wearable ---------------- */
const items = [];
for (const [, one] of byType) {
  if (!/<Item\s*\/>/.test(one.body)) continue;
  const slot = num(one.body, 'SlotType');
  const hand = handOf.get(slot);
  if (!hand) continue;                       // a potion, a key, an egg
  const labels = text(one.body, 'Labels') || '';
  /*
   * Real gear only. The client keeps a developer's toolbox in the same files
   * - an Admin Staff that hits for two thousand, a Test Ring worth ninety-nine
   * thousand life - and it marks the difference: everything a player can
   * actually hold carries the EQUIPMENT label and the toolbox carries none of
   * it. Left in, the calculator's answer to every question was the toolbox.
   */
  if (!labels.split(',').includes('EQUIPMENT')) continue;
  /*
   * And nothing kept for the people who run the game. The Crown gives seven
   * hundred wisdom and says so plainly - AdminOnly - which is the client's own
   * word for a thing no player will ever hold. Anything wearing that tag is
   * the best item in the game for every question anybody could ask, and the
   * answer would be worthless.
   */
  if (/<AdminOnly\s*\/>/.test(one.body)) continue;
  /*
   * And nothing the client says outright is not for players. The Shatters
   * A2000 - Conqueror's Crown on screen - is twenty-five per cent of every
   * statistic and carries "Item is not available to players." in its own
   * tooltip; the answer to every question would have been that ring.
   */
  if (/description="Item is not available to players/.test(one.body)) continue;
  /*
   * Nor the workbench. A dozen things in the file are named for what they
   * were used to try - Testiken, Short Test Sword, Test Trap ATT - and they
   * were only ever out of sight because the wiki had no picture of them.
   */
  if (/(^|\s)(test|tester|testing|testiken)/i.test(one.id)) continue;
  /*
   * And not the machinery behind an item either. A hundred and twenty objects
   * whose names end in Proc are what a proc actually fires - a cloak's
   * invisibility, a quiver's second volley - filed as equipment because that
   * is how the client carries them, and worn by nobody.
   */
  if (/\bProc\b/i.test(one.id)) continue;
  /*
   * And not the shiny copies. The client marks them itself - two hundred and
   * fifty-seven carry a SHINY label - and a shiny is the same item with a
   * sparkle on it, so every picker had each of them twice with nothing to
   * choose between the two. A couple say it only in their name.
   */
  if (labels.split(',').includes('SHINY') || / Shiny$/.test(one.id)) continue;
  /*
   * Nor the machinery. Sixty-one things are filed as equipment and labelled
   * EFFECT: they are the invisible carriers a proc fires through - "AoO
   * Shield Proc" - and nobody equips one.
   */
  if (labels.split(',').includes('EFFECT')) continue;
  /*
   * Nor what a sigil or an ability shoots. Nineteen Sigil projectiles are
   * labelled PROC - the client's own word, which the name test above misses
   * because none of them says Proc in its id - and the SpecPen shots and the
   * Wedding Dress Explosion are what the Overwhelming Axehead, the Sinister
   * Syringes and the Wedding Dress fire, filed as a ring and a quiver. The
   * item that fires one names it by type in a BulletCreate, and the bench
   * reads its own shots rather than following that, so no build's damage
   * ever came from these records - they were only ever on offer in the
   * pickers, as rings and armour that do nothing. What gives them
   * away is that the client never wrote a tooltip for them: every piece of
   * gear a player can hold carries a Description, and these carry none.
   */
  if (labels.split(',').includes('PROC')) continue;
  if (!/<Description>/.test(one.body)) continue;
  /*
   * Nor anything soulbound. It cannot be traded for or handed over, so it is
   * not a thing a build can be planned around by somebody who does not
   * already have it, and it is two thirds of the catalogue.
   */
  items.push(itemOf(one, hand, slot, labels));
}
/*
 * One of each thing.
 *
 * The client keeps retro copies of a good many items - Retro Doom Bow beside
 * Doom Bow, Retro Demon Blade beside Demon Blade - which are the same weapon
 * drawn the old way and handed out soulbound. They carry the same name on
 * screen, so a list holding both offers the same choice twice and the search
 * picks between two identical things. Where a name exists in a form that can
 * be traded, the soulbound twin goes.
 */
{
  const free = new Set();
  for (const one of items) if (!one.sb) free.add(one.shown);
  let went = 0;
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].sb && free.has(items[i].shown)) { items.splice(i, 1); went++; }
  }
  if (went) console.log('  ' + went + ' soulbound twins of a tradeable thing dropped');

  /*
   * And one entry per name, whatever is left.
   *
   * A dozen things are in the client several times over under one name - the
   * Beehemoth Armor four times, the Scorchium Stone five - one copy per
   * dungeon or per season that hands it out. They are the same item to a
   * player, and a list offering the same choice five times is a list nobody
   * trusts. The one with the most on it stays, since a copy stripped of its
   * projectile or its bonuses is the placeholder of the set.
   */
  // Except where the copies are different items under one name: the Beehemoth
  // Armor's four colours each give their own bonus (tools/item-variants.js).
  const { variantsOf, variantName } = require('./item-variants');
  const variants = variantsOf(items.map(one => {
    const source = byName.get(one.id);
    return { id: one.id, name: one.name, body: source ? source.body : '',
      shiny: /\bSHINY\b/.test((one.labels || '')) };
  }));
  for (const one of items) {
    const variant = variants.get(one.id);
    if (variant) { one.variant = variant; one.base = one.name; one.name = variantName(one.name, variant); }
  }
  const worth = one => (one.worn ? Object.keys(one.worn).length : 0)
    + (one.shots ? one.shots.length * 2 : 0) + (one.rel ? one.rel.length : 0)
    + (one.share ? one.share.length : 0) + (one.does ? 1 : 0);
  const best = new Map();
  for (const one of items) {
    const had = best.get(one.name);
    if (!had || worth(one) > worth(had)) best.set(one.name, one);
  }
  let twice = 0;
  for (let i = items.length - 1; i >= 0; i--) {
    if (best.get(items[i].name) !== items[i]) { items.splice(i, 1); twice++; }
  }
  if (twice) console.log('  ' + twice + ' further copies of a name dropped');
}
for (const one of items) delete one.shown;


items.sort((a, b) => a.hand.localeCompare(b.hand)
  || (a.tier === undefined ? 99 : a.tier) - (b.tier === undefined ? 99 : b.tier)
  || a.name.localeCompare(b.name));

/* ---------------- the enchantments ---------------- */
const enchantText = documents.get('Enchantments.xml');
const enchants = [];
for (const m of enchantText.matchAll(
  /<Enchantment id="([^"]+)"[^>]*>([\s\S]*?)<\/Enchantment>/g)) {
  const body = m[2];
  const mut = /<Mutators>([\s\S]*?)<\/Mutators>/.exec(body);
  const inner = mut ? mut[1] : '';
  const fits = text(body, 'CompatibleWithItemLabels');
  const notFits = text(body, 'IncompatibleWithItemLabels');
  const notWith = text(body, 'IncompatibleWithEnchantmentLabels');
  const notOn = text(body, 'IncompatibleWithItemIds');
  enchants.push({
    id: m[1],
    name: text(body, 'DisplayId') || m[1],
    says: text(body, 'Description'),
    labels: text(body, 'EnchantmentLabels') || undefined,
    fits: fits || undefined,
    notFits: notFits || undefined,
    notWith: notWith || undefined,
    notOn: notOn || undefined,
    weight: num(body, 'Weight'),
    worn: wornOf(inner),
    /*
     * What it multiplies rather than adds.
     *
     * A Damage Bonus does not give you attack; it says
     * MultiplyMinDamage 1.02, which is two per cent on the weapon itself.
     * Thirty-one enchantments scale damage that way, twenty-three the rate of
     * fire, seventeen how long a shot lives and sixteen how fast it flies.
     * Left unread they looked like enchantments that do nothing, so the
     * search skipped them and left slots empty rather than take one.
     */
    mul: (() => {
      const one = (tag) => {
        const m = new RegExp('<' + tag + '[^>]*>([^<]*)</' + tag + '>').exec(inner);
        const n = m ? Number(m[1]) : undefined;
        return Number.isFinite(n) ? n : undefined;
      };
      const low = one('MultiplyMinDamage'), high = one('MultiplyMaxDamage');
      const out = {};
      if (low !== undefined || high !== undefined) {
        out.dmg = ((low === undefined ? 1 : low) + (high === undefined ? 1 : high)) / 2;
      }
      const rate = one('MultiplyRateOfFire');
      if (rate !== undefined) out.rate = rate;
      const lives = one('MultiplyLifetimeMS');
      if (lives !== undefined) out.life = lives;
      const fast = one('MultiplySpeed');
      if (fast !== undefined) out.fast = fast;
      return Object.keys(out).length ? out : undefined;
    })(),
    /*
     * What it heals back, and what it keeps off you.
     *
     * The three things the game gives a player for staying alive that are not
     * statistics: a flat number of life a second, a share of maximum life a
     * second, and a plain reduction of everything incoming. The client states
     * all three outright - FlatRegen ten of HP, PercentageRegen half a per
     * cent of it, DamageMultSelf nought point nine eight - and until they
     * were read the page believed the last two slots of a piece of armour
     * could hold nothing worth having, because the game's own rules leave
     * only these in the pool once two statistics are on it.
     */
    /*
     * A share of what the gear already gives.
     *
     * Two hundred and seventy-one of them are built this way - the whole
     * "Relative Attack Bonus IV" family and everything like it - and the
     * client is precise about what the share is of: "Increases Attack by 16%
     * of Bonus Attack", which is the attack your equipment gives, not the
     * attack you have. So they are worth nothing on a bare character and a
     * great deal on a good one, which is exactly why every build guide reaches
     * for them and why a page that could not read them was giving the wrong
     * answer to anybody near the top of the game.
     *
     * A different tag from the one items use: an item says IncrementStatRelative
     * and takes its share of the whole statistic, an enchantment says
     * BonusStatRelative and takes its share of the bonus. Two rules, two
     * names, and the client keeps them apart.
     */
    // The ones that change what the weapon fires.
    sub: enchantShots(inner, byName),
    rel: (() => {
      const out = [];
      for (const one of inner.matchAll(
        /<ActivateOnEquip([^>]*)>BonusStatRelative<\/ActivateOnEquip>/g)) {
        const stat = /stat="([^"]+)"/.exec(one[1]);
        const of = /statRelativeTo="([^"]+)"/.exec(one[1]);
        const amount = /amount="([^"]+)"/.exec(one[1]);
        const n = amount ? Number(amount[1]) : NaN;
        if (!stat || !of || !Number.isFinite(n)) continue;
        out.push({ stat: stat[1], of: of[1], pct: n });
      }
      return out.length ? out : undefined;
    })(),
    heal: (() => {
      const out = {};
      for (const one of inner.matchAll(
        /<ActivateOnEquip([^>]*)>(FlatRegen|PercentageRegen)<\/ActivateOnEquip>/g)) {
        const amount = /amount="([^"]+)"/.exec(one[1]);
        const stat = /stat="([^"]+)"/.exec(one[1]);
        const n = amount ? Number(amount[1]) : NaN;
        if (!Number.isFinite(n) || !stat) continue;
        const which = stat[1] === 'HP' ? 'hp' : stat[1] === 'MP' ? 'mp' : null;
        if (!which) continue;
        out[(one[2] === 'FlatRegen' ? 'flat' : 'part') + which.toUpperCase()] = n;
      }
      const soak = /<ActivateOnEquip[^>]*mult="([^"]+)"[^>]*>DamageMultSelf</.exec(inner);
      if (soak && Number.isFinite(Number(soak[1]))) out.soak = Number(soak[1]);
      return Object.keys(out).length ? out : undefined;
    })(),
    /*
     * Some of them do not raise a statistic at all: they change the shot, or
     * hang something off a hit. Those are carried as the raw name of what
     * they do, so the page can show them and say plainly that it is not
     * counting them rather than counting them wrongly.
     */
    alters: [...new Set([...inner.matchAll(/<(\w+)[\s>]/g)]
      .map(one => one[1]).filter(one => one !== 'ActivateOnEquip'))]
      .join(',') || undefined
  });
}
enchants.sort((a, b) => a.name.localeCompare(b.name));

/* ---------------- the sets ---------------- */
/*
 * A set is four named pieces and a run of bonuses that come in as you wear
 * more of them. The client gives the bonuses per threshold - two pieces,
 * three, all four - each as the same IncrementStat mutator everything else
 * uses, so they cost nothing extra to understand.
 */
const sets = [];
{
  const raw = documents.get('EquipmentSets.xml');
  if (raw) {
    for (const m of raw.matchAll(
      /<EquipmentSet\s+type="[^"]*"\s+id="([^"]+)">([\s\S]*?)<\/EquipmentSet>/g)) {
      const body = m[2];
      const pieces = [...body.matchAll(/<Setpiece\s+slot="(\d+)"\s+itemtype="([^"]+)"/g)]
        .map(one => {
          const got = byType.get(Number.parseInt(one[2], 16));
          return got ? nameOf(got) : null;
        })
        .filter(Boolean);
      if (!pieces.length) continue;
      const steps = {};
      for (const [tag, howMany] of [['ActivateOnEquip2', 2], ['ActivateOnEquip3', 3],
        ['ActivateOnEquipAll', 4]]) {
        /*
         * Each threshold on its own. Splitting the body at a tag and keeping
         * everything after it swept the later thresholds into the earlier
         * ones, so two pieces claimed the bonus for four.
         */
        const found = [...body.matchAll(
          new RegExp('<' + tag + '\\s+([^>]*)>\\s*IncrementStat\\s*<', 'g'))];
        const worn = {};
        for (const one of found) {
          const stat = /stat="([^"]+)"/.exec(one[1]);
          const amount = /amount="([^"]+)"/.exec(one[1]);
          if (!stat || !amount) continue;
          const n = Number(amount[1]);
          if (Number.isFinite(n)) worn[stat[1]] = (worn[stat[1]] || 0) + n;
        }
        if (Object.keys(worn).length) steps[howMany] = worn;
      }
      if (!Object.keys(steps).length) continue;
      sets.push({ name: m[1], pieces: [...new Set(pieces)], steps });
    }
  }
}

/*
 * And which set each thing belongs to, if any.
 *
 * The bonus itself is read off the set, but a piece that does not say it is a
 * piece is a bonus nobody will ever assemble on purpose: it is the one fact
 * about the item that changes what the other three slots should hold.
 */
{
  const of = new Map();
  for (const kit of sets) for (const piece of kit.pieces) of.set(piece, kit.name);
  let marked = 0;
  for (const one of items) {
    const name = of.get(one.name);
    if (name) { one.set = name; marked++; }
  }
  console.log('  ' + marked + ' of them belong to a set');
}

/* ---------------- something to hit ---------------- */
/*
 * The realm's own cast, as the atlas lists it: its Heroes of Oryx and its
 * encounters, by the name the game shows. A Hero of Oryx is a role the realm
 * gives a creature, not a label the client writes on it - half of them carry
 * no labels at all - so this list is the only thing that can say which they
 * are. It picks which client creatures are offered and says which group each
 * falls in; everything fought (life, armour, picture) is still the client's.
 */
const castKey = name => String(name || '').toLowerCase().replace(/[‘’`]/g, "'")
  .replace(/\s+/g, ' ').trim();
const realmHeroes = new Set(), realmEncounters = new Set();
try {
  const realm = JSON.parse(fs.readFileSync(path.join(root, 'web', 'realmeye-data.json'), 'utf8'));
  for (const biome of Object.values(realm.biomes || {})) {
    const groups = biome.groups || {};
    for (const one of groups.heroes || []) realmHeroes.add(castKey(one.name));
    for (const one of groups.encounters || []) realmEncounters.add(castKey(one.name));
  }
} catch (error) { /* no realm list: the client's own labels still decide */ }
const bosses = [];
for (const [, one] of byType) {
  if (!/<Enemy\s*\/>/.test(one.body)) continue;
  const hp = num(one.body, 'MaxHitPoints');
  const listedAs = (() => {
    const key = castKey(text(one.body, 'DisplayId') || one.id);
    return realmHeroes.has(key) ? 'hero' : realmEncounters.has(key) ? 'encounter' : '';
  })();
  // The realm's cast is offered whatever its size; anything else has to be
  // worth building against.
  if (!hp || (hp < 1000 && !listedAs)) continue;
  /*
   * Only the two kinds of thing anybody builds against, and the client names
   * them itself rather than leaving it to be inferred: an ENCOUNTER is what
   * turns up in the realm, and a BOSS is what waits at the end of a dungeon.
   * Quest was the wrong question - it marks anything that counts towards one,
   * which is two and a half thousand things including every minion.
   */
  const labels = text(one.body, 'Labels') || '';
  const labelSet = labels.split(',').map(one => one.trim());
  if (!labelSet.includes('ENCOUNTER') && !labelSet.includes('BOSS') && !listedAs) continue;
  /*
   * And not the ones that come round once a year. This is the one filter here
   * the client does not make for me: it labels a snowball chest and a marble
   * colossus identically, so the seasons are recognised by name, which is
   * where the game itself puts the difference. Anything whose name has not
   * been resolved out of the localisation table goes too - a target called
   * "{cave.Golden_Oryx_Effigy}" is not a target anybody picked.
   */
  const shown = text(one.body, 'DisplayId') || one.id;
  if (/^[{]/.test(shown)) continue;
  // Unless the realm lists it: a seasonal encounter the atlas shows in a zone
  // is one somebody meets there, and so one somebody builds against.
  if (!listedAs && /(^|[^a-z])(retro|snowball|present|chicken|bunny|carnival|party|beach bum|cupcake|effigy|lol|easter|santa|turkey|pumpkin|valentine|nostalgi)/i
    .test(shown)) continue;
    /*
   * And not the loot. Nine things in the moonlight village are chests the
   * client files as bosses so that a fight can drop them - MV Fishing Loot 3
   * and its kind - with a working name, no name on screen and a picture of a
   * crate. Nobody has ever fought one.
   */
  if (/\bloot\b/i.test(one.id)) continue;
bosses.push({
    name: shown,
    // The portrait folder is filed under the object's own id, which is often
    // not the name the game shows - "Oryx the Mad God 2" against "Oryx".
    id: one.id,
    hp,
    def: num(one.body, 'Defense') || 0,
    god: /\bGOD\b/.test(labels) || undefined,
    hero: /\bHERO\b/.test(labels) || undefined,
    quest: /<Quest\s*\/>/.test(one.body) || undefined,
    /*
     * Which of the three it is, for the target picker's groups: a Hero of
     * Oryx by the realm's list, an encounter by the client's ENCOUNTER label
     * or the realm's list, and otherwise the boss at the end of a dungeon.
     */
    role: listedAs === 'hero' ? 'hero'
      : (labelSet.includes('ENCOUNTER') || listedAs === 'encounter') ? 'encounter' : 'boss'
  });
}
// One entry a name: a boss appears once per dungeon it is used in.
{
  const seen = new Map();
  for (const one of bosses) {
    const had = seen.get(one.name);
    /*
     * A Hero of Oryx is often two objects under one name: an untouchable
     * shell with a placeholder three hundred thousand life, and the body you
     * actually hit ("Actual Ghost King", five thousand). The one fought is
     * the one with the least life. Everything else keeps the most, as a boss
     * used in several dungeons always has.
     */
    const better = one.role === 'hero' ? one.hp < had?.hp : one.hp > had?.hp;
    if (!had || better) seen.set(one.name, one);
  }
  bosses.length = 0;
  bosses.push(...seen.values());
}
bosses.sort((a, b) => b.hp - a.hp);

/*
 * A picture for each of them, and for the things they will be hitting.
 *
 * Both already exist. The atlas cuts every class out of the client with its
 * whole run of poses - standing, walking and swinging, in each direction it
 * has one for - and the realm catalogue holds a portrait of every boss. So
 * this only has to write down where they are rather than cut anything again.
 */
{
  const atlas = path.join(root, 'web', 'assets', 'atlas', 'atlas.json');
  if (fs.existsSync(atlas)) {
    try {
      const said = JSON.parse(fs.readFileSync(atlas, 'utf8'));
      const art = new Map((said.folk || []).map(one => [one.name, one.sprite]));
      for (const one of classes) {
        const sprite = art.get(one.name);
        if (sprite) one.art = sprite;
      }
    } catch (e) { /* no atlas yet: the page draws a plain figure instead */ }
  }
}
{
  /*
   * A portrait for whatever has one. The site already carries a folder of
   * them, filed under the object's own id rather than the name the game
   * shows, so both are tried - and what has none is drawn as a plain shape
   * and says so in the list, rather than being hidden.
   */
  const index = path.join(root, 'web', 'assets', 'realm-monsters', 'index.json');
  if (fs.existsSync(index)) {
    try {
      const have = JSON.parse(fs.readFileSync(index, 'utf8'));
      /*
       * The atlas is the better source where it has one - it cuts the whole
       * run of poses, so the thing being hit can move - and the portrait
       * folder covers the rest.
       */
      const moving = new Map();
      const atlas = path.join(root, 'web', 'assets', 'atlas', 'atlas.json');
      if (fs.existsSync(atlas)) {
        const said = JSON.parse(fs.readFileSync(atlas, 'utf8'));
        for (const owner of [...(said.zones || []), ...(said.biomes || [])]) {
          for (const alive of owner.lives || []) {
            if (alive.sprite && !moving.has(alive.name)) moving.set(alive.name, alive.sprite);
          }
        }
      }
      for (const one of bosses) {
        const strip = moving.get(one.name) || moving.get(one.id);
        if (strip) { one.strip = strip; continue; }
        if (have[one.name]) one.art = one.name;
        else if (have[one.id]) one.art = one.id;
      }
    } catch (e) { /* no portraits: plain shapes it is */ }
  }
}


return { classes, items, enchants, sets, bosses, itemOf, shotOf, otherForms, wornOf };
};
Object.assign(module.exports, { enchantShots, shotOf, otherForms, formsOf });
