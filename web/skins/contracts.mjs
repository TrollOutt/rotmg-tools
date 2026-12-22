export function resolveExactTarget(target, skins, dyes) {
  if (!target || typeof target !== 'object') return null;
  const kind = String(target.kind || '');
  if (kind === 'skin' || kind === 'set-skin') {
    const matches = skins.filter(skin => skin.id === target.id
      && (target.type == null || skin.type === target.type));
    return matches.length === 1 ? { kind: 'skin', item: matches[0] } : null;
  }
  if (kind === 'dye' && (target.target === 'clothing' || target.target === 'accessory')) {
    const matches = dyes.filter(dye => dye.id === target.id && dye.target === target.target
      && (target.type == null || dye.type === target.type));
    return matches.length === 1
      ? { kind: 'dye', target: target.target, item: matches[0] }
      : null;
  }
  return null;
}

/* ---------------- what the skin list offers ---------------- */

/** The three families no skin carries as a name: what the client says of how it comes. */
export const SET_FAMILY='__set__',SEASONAL_FAMILY='__seasonal__',EVENT_FAMILY='__event__',OTHER_FAMILIES='__other_families__';
/** A family smaller than this is left under "Other families". */
export const FAMILY_LEAST=3;

/** What the client files as a placeholder or a test item is kept out of the list; a link still opens it. */
export function offeredSkins(skins){return skins.filter(skin=>!skin.hidden)}

/** The families with a chip of their own, A to Z. */
export function familiesOf(skins){
  const count=new Map();
  for(const {family} of skins)if(family&&family!=='Other')count.set(family,(count.get(family)||0)+1);
  return [...count].filter(([,many])=>many>=FAMILY_LEAST).map(([name])=>name).sort((a,b)=>a.localeCompare(b));
}

export function inFamily(skin,family,named){
  if(!family)return true;
  if(family===SET_FAMILY)return skin.sets.length>0;
  if(family===SEASONAL_FAMILY)return /^Only appears during/i.test(skin.given||'');
  if(family===EVENT_FAMILY)return /Month of the Mad God|MotMG/i.test(skin.given||'');
  if(family===OTHER_FAMILIES)return !named.includes(skin.family);
  return skin.family===family;
}

const bare=text=>String(text||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'\u2019]/g,'');
/** Every word asked for, in any order, somewhere in the skin's name, class, family, set or the client's line on it. */
export function skinSearch(text){
  const asked=bare(text).split(/\s+/).filter(Boolean);
  return skin=>{
    if(!asked.length)return true;
    const said=bare([skin.id,skin.className,skin.family,...skin.sets,skin.given].join(' '));
    return asked.every(word=>said.includes(word));
  };
}
