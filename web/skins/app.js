import { Renderer } from './renderer.js';
import { resolveExactTarget,offeredSkins,familiesOf,inFamily,skinSearch,SET_FAMILY,SEASONAL_FAMILY,EVENT_FAMILY,OTHER_FAMILIES } from './contracts.mjs';

export const FRAME_MS=300;
export const ATTACK_PERIOD_MS=600;
/*
 * Where a swing is anchored.
 *
 * A character's attack frame is wider than the character: an eight-pixel body
 * standing still, a sixteen-pixel rectangle when it swings, the body still
 * eight wide at the left of it and the weapon reaching out to the front. The
 * extra width is the weapon, not the person - so centring the rectangle on
 * where the character is standing slides the body half that width backwards
 * every time the swing comes round, and it reads as the character hopping.
 *
 * Moving the position forward by half the extra puts the body back exactly
 * where it stands at rest and lets the weapon reach out in front of it. The
 * vertical anchor is not touched: the feet stay on the ground.
 *
 * The same rule is written out in tools/spritesheet.js, and applied there by
 * the thing that packs these frames into strips for the bench - which lays a
 * run out from its leading edge rather than from its middle, for exactly this
 * reason.
 */
export function attackAnchorX(worldX,frameWidth,bodyWidth,pixelScale,left=false){const extra=Math.max(0,frameWidth-bodyWidth);return worldX+(left?-1:1)*extra*pixelScale/2}
export function rankSequence(q){return[(q.set===0?0:1),(q.action==='idle'?0:q.action==='walk'?1:2),q.direction==='front'?0:q.direction==='side'?1:q.direction==='back'?2:3,q.set,q.actionRaw,q.directionRaw]}
export function initialSequence(sequences){return[...sequences].sort((a,b)=>{const x=rankSequence(a),y=rankSequence(b);for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]-y[i];return 0})[0]}
export function dyeCategory(d){return d?.kind==='remove'?'remove':d?.animation?'animated':d?.kind==='textile'?'textiles':d?.kind==='color'?'colors':'other'}
export function filterDyes(dyes,target,query,category){query=String(query||'').toLowerCase();return dyes.filter(d=>d.target===target&&d.kind!=='remove'&&(!query||d.id.toLowerCase().includes(query))&&(category==='all'||dyeCategory(d)===category))}
/*
 * Which way a character is facing, as the client numbers them: 0 to the side,
 * 2 away from you, 3 towards you.
 *
 * Walking up the screen is walking away, so it shows the back; walking down
 * is walking towards you, so it shows the face. These had it the other way
 * round, from a direction table that called two the front - which also meant
 * every skin opened showing its back.
 */
export const FACE_AWAY=2,FACE_YOU=3,FACE_SIDE=0;
export function directionFromPointer(px,py,x,y){const dx=px-x,dy=py-y;if(Math.abs(dx)>Math.abs(dy))return{raw:FACE_SIDE,left:dx<0};return{raw:dy<0?FACE_AWAY:FACE_YOU,left:false}}

function storageGet(key){try{return localStorage.getItem(key)}catch{return null}}
function storageSet(key,value){try{localStorage.setItem(key,value);return true}catch{return false}}

/*
 * One viewer per container. Every viewer listens to the keyboard of the whole
 * window, so only one of them is awake at a time: mounting or selecting in a
 * container puts the others to sleep.
 */
const viewers=new Map();
let lastMount=null;

function wake(host){
  for(const [other,entry] of viewers){if(other!==host)entry.instance?.setActive(false)}
}

export function mount(container=document.getElementById('skinViewerRoot'),options={}){
  if(!container)return Promise.reject(new Error('Skin Viewer mount container is missing'));
  wake(container);
  const known=viewers.get(container);
  if(known){known.instance?.setActive(true);lastMount=known.promise;return known.promise}
  const entry={instance:null,promise:null};
  entry.promise=createViewer(container,options).then(instance=>{entry.instance=instance;return instance}).catch(error=>{viewers.delete(container);if(lastMount===entry.promise)lastMount=null;/* No empty frame of a viewer behind the word that it failed. */if(container.shadowRoot)container.shadowRoot.innerHTML='';throw error});
  viewers.set(container,entry);
  lastMount=entry.promise;
  return entry.promise;
}
export function unmount(){let any=false;for(const entry of viewers.values()){if(entry.instance){entry.instance.setActive(false);any=true}}return any}
export async function selectTarget(target){const instance=await (lastMount||mount());return instance.select(target)}
export async function getState(){const instance=await (lastMount||mount());return instance.getState()}

async function createViewer(host,options={}){
const root=host.shadowRoot||host.attachShadow({mode:'open'});
const [markup]=await Promise.all([
  fetch(new URL('./view.html',import.meta.url)).then(r=>{if(!r.ok)throw Error(`view.html: ${r.status}`);return r.text()})
]);
host.dataset.integrated=String(Boolean(options.integrated??host.dataset.integrated==='true'));
if(options.stageOnly)host.dataset.stageOnly='true';
root.innerHTML=`<link rel="stylesheet" href="${new URL('./style.css',import.meta.url).href}">${markup}`;
window.RealmI18n?.observe(root);
let active=true;
const $=x=>root.getElementById(x);
/*
 * Two files, joined on the client's own type.
 *
 * What a skin is called, whose class it belongs to, which costume it is part
 * of and what unlocks it are facts about a thing, and they live on its index
 * record like every other fact on this site. Where each of its frames sits on
 * the client's packed sheet is geometry, which the index has no use for, and
 * lives beside it.
 *
 * This viewer used to carry both in one eighteen-megabyte catalogue that
 * nothing in the repository could rebuild, with a bridge back to the index
 * that matched records up by name. Both halves are generated now -
 * tools/generate-skins.js projects the first out of the index and
 * tools/build-skin-looks.js reads the second out of the client - and the
 * bridge is gone, because the index states the joins outright.
 *
 * Everything below this point still sees the shape it always saw.
 */
const [skinCatalogue,dyeCatalogue,classCatalogue,looks,realmAtlas]=await Promise.all([
  'assets/skins/generated/skins.json','assets/skins/generated/dyes.json',
  'assets/skins/generated/classes.json','assets/skins/generated/looks.json',
  'assets/atlas/atlas.json'
].map(x=>fetch(x).then(r=>{if(!r.ok)throw Error(`${x}: ${r.status}`);return r.json()})));

/* A frame row is [set, action, direction, x, y, w, h, maskX, maskY, padding]. */
const SAY_ACTION=looks.actions||[],SAY_DIRECTION=looks.directions||[];
const viewerData=SkinViewerData.createCatalogueData({
  getLooks:()=>looks,getActions:()=>SAY_ACTION,getDirections:()=>SAY_DIRECTION
});
const {undrawn,skins}=viewerData.skinEntries(skinCatalogue);
const dyes=viewerData.dyeEntries(dyeCatalogue);

const classes=viewerData.classEntries(classCatalogue);

const [realmCombat,realmThingIndex,realmThingBuffer]=await Promise.all([
  fetch('assets/atlas/combat.json').then(r=>r.ok?r.json():null).catch(()=>null),
  fetch('assets/atlas/things.json').then(r=>r.ok?r.json():null).catch(()=>null),
  fetch('assets/atlas/things.bin').then(r=>r.ok?r.arrayBuffer():null).catch(()=>null)
]);
const fcProjectiles=await fetch('assets/index/projectiles.json').then(r=>r.ok?r.json():null).catch(()=>null);
const realmThings=realmThingIndex&&realmThingBuffer?{index:realmThingIndex,at:new Uint16Array(realmThingBuffer)}:null;
/* The atlas's pictures that still carry a line of their own (tools/recover-bare.js); every other is given the one line every page lays on a character as it is drawn (web/outline.js). */
const carriesLine=new Set(realmCombat?.carriesLine||[]);
const inked=(ctx,img,sx,sy,sw,sh,dx,dy,dw,dh,art=1)=>window.RealmOutline?window.RealmOutline.draw(ctx,img,sx,sy,sw,sh,dx,dy,dw,dh,art):ctx.drawImage(img,sx,sy,sw,sh,dx,dy,dw,dh);
/*
 * The way through to the index, carried on the record rather than guessed.
 *
 * There was a file of 864 name matches here. The index states 1,431 of the
 * same joins outright - the unlocker names its skin by type, the set names
 * its skin by type - so each skin and each dye simply knows its own index id
 * and the ids of what it is joined to.
 */
const indexBridge=viewerData.indexBridge(skins,dyes);
const canvas=$('canvas'),worldBg=$('worldBg'),fxCanvas=$('fxCanvas'),renderer=new Renderer(canvas),bg=worldBg.getContext('2d'),fx=fxCanvas.getContext('2d'),CLASS_ORDER=['Wizard','Priest','Archer','Rogue','Warrior','Knight','Paladin','Assassin','Necromancer','Huntress','Mystic','Trickster','Sorcerer','Ninja','Samurai','Bard','Summoner','Kensei'];
classes.sort((a,b)=>{const ai=CLASS_ORDER.indexOf(a.name),bi=CLASS_ORDER.indexOf(b.name);return(ai<0?999:ai)-(bi<0?999:bi)||a.name.localeCompare(b.name)});
const S={skin:null,seq:null,index:0,left:false,dyes:{clothing:null,accessory:null},last:0,facingRaw:FACE_YOU,attackUntil:0,shooting:false,attackStart:0,attackSpeed:1,nextShotAt:0,projectiles:[],keys:new Set(),world:{x:canvas.width/2,y:canvas.height/2,scale:4},player:{x:0,y:0},spawn:{x:0,y:0},camera:{scale:realmAtlas.px*4},playArea:null,beachArea:null,studioArea:{x0:-20,y0:-13,x1:20,y1:13},beachBeacon:null,modeState:{beach:null,studio:{player:{x:0,y:0},spawn:{x:0,y:0},scale:realmAtlas.px*4}},mapDirty:true,lastMapDraw:0,pointer:{x:canvas.width/2,y:canvas.height/2},className:'',family:'',dyeTarget:'clothing',dyeCategory:'all'};
S.attackSpeed=Math.max(.25,Math.min(4,Number(storageGet('skinViewerAttackSpeed'))||1));
const playback=SkinViewerAnimation.createSequencePlayback({getAttackPeriod:()=>attackPeriod()});
/* V312_COMBO_FAVORITES: exact local skin + dye combinations, user-named. */
const COMBO_FAVORITES_KEY='skinViewerComboFavoritesV1';
function normalizeComboDyeRef(ref){
  if(!ref)return null;
  if(typeof ref==='object')return ref;
  if(typeof ref!=='string')return null;
  const exact=dyes.filter(dye=>dye.id===ref);
  return exact.length===1?comboDyeRef(exact[0]):null;
}
function normalizeComboFavorite(favorite){
  if(!favorite||typeof favorite!=='object'||Array.isArray(favorite))return null;
  const skinId=typeof favorite.skinId==='string'?favorite.skinId:(typeof favorite.skin==='string'?favorite.skin:'');
  const clothing=normalizeComboDyeRef(favorite.clothing);
  const accessory=normalizeComboDyeRef(favorite.accessory);
  return {...favorite,skinId,clothing,accessory,signature:favorite.signature||comboSignature(skinId,clothing,accessory)};
}
function readComboFavorites(){try{const value=JSON.parse(storageGet(COMBO_FAVORITES_KEY)||'[]');return Array.isArray(value)?value.map(normalizeComboFavorite).filter(Boolean):[]}catch{return[]}}
let comboFavorites=readComboFavorites();

/* V311B_STUDIO_THEME */
S.studioTheme=storageGet('skinViewerStudioTheme')==='light'?'light':'dark';
/* V39_STUDIO_MODE: a neutral inspection background beside the real Beach pocket. */
S.worldMode=storageGet('skinViewerWorldMode')==='studio'?'studio':'beach';
bg.imageSmoothingEnabled=false;fx.imageSmoothingEnabled=false;
const atlasImages=new Map(),atlasWork=new WeakMap();
const THUMB_BATCH=96;

function atlas(sheet){
  if(!sheet)return null;
  if(!atlasImages.has(sheet)){
    const image=new Image();
    const work={jobs:[],ready:null,finish:null};
    work.ready=new Promise(resolve=>{work.finish=resolve});

    const drain=()=>{
      const batch=work.jobs.splice(0,THUMB_BATCH);
      for(const draw of batch)draw();
      if(work.jobs.length){
        requestAnimationFrame(drain);
        return;
      }
      work.finish(true);
    };

    image.addEventListener('load',()=>requestAnimationFrame(drain),{once:true});
    image.addEventListener('error',()=>{
      work.jobs.length=0;
      work.finish(false);
    },{once:true});

    atlasWork.set(image,work);
    atlasImages.set(sheet,image);
    image.src=`assets/skins/textures/${sheet}.png`;
  }
  return atlasImages.get(sheet);
}

function queueAtlasDraw(img,draw){
  if(!img)return false;
  if(img.complete&&img.naturalWidth)return draw();
  const work=atlasWork.get(img);
  if(!work)return false;
  work.jobs.push(draw);
  return true;
}

/* A picture of someone (a skin, a class) is drawn with the one outline every page lays on a character: web/outline.js. */
function fitDraw(ctx,img,rect,size,inked=false){if(!img||!img.complete||!img.naturalWidth||!rect)return false;ctx.imageSmoothingEnabled=false;ctx.clearRect(0,0,size,size);const scale=Math.max(1,Math.floor(Math.min((size-4)/rect.w,(size-4)/rect.h))),w=rect.w*scale,h=rect.h*scale;const dx=Math.floor((size-w)/2),dy=Math.floor((size-h)/2);if(inked&&window.RealmOutline)window.RealmOutline.draw(ctx,img,rect.x,rect.y,rect.w,rect.h,dx,dy,w,h);else ctx.drawImage(img,rect.x,rect.y,rect.w,rect.h,dx,dy,w,h);return true}
function makeThumb(source,size=40,extra='',inked=false){const c=document.createElement('canvas');c.width=c.height=size;c.className=`thumb ${extra}`.trim();const img=atlas(source?.sheet),draw=()=>fitDraw(c.getContext('2d'),img,source?.rect,size,inked);if(!draw()&&img)queueAtlasDraw(img,draw);return c}
function thumbFrame(s){return s.sequences.find(q=>q.set===0&&q.action==='idle'&&q.direction==='front')?.frames.find(f=>f.spriteAvailable)||s.sequences.find(q=>q.set===0&&q.action==='idle'&&q.direction==='side')?.frames.find(f=>f.spriteAvailable)||s.sequences.find(q=>q.set===0&&q.action==='walk'&&q.direction==='front')?.frames.find(f=>f.spriteAvailable)||s.frames.find(f=>f.spriteAvailable)}
function makeSpriteThumb(s,size=40){const f=thumbFrame(s);return makeThumb(f?{sheet:f.atlas,rect:f.rect}:null,size,'',true)}
/* V36_DYE_PREVIEW: color dyes keep their real client item sprite as the main preview, with a color swatch overlay. */
function makeDyeThumb(d,size=38){const wrap=document.createElement('span');wrap.className='dye-preview';let effect;if(d?.kind==='color'&&d?.icon){effect=makeThumb(d.icon,size,'dye-effect dye-item-icon',true)}else if(d?.textile){effect=makeThumb(d.textile,size,'dye-effect')}else if(d?.icon){effect=makeThumb(d.icon,size,'dye-effect dye-item-icon',true)}else{effect=document.createElement('span');effect.className='thumb dye-effect'}wrap.append(effect);if(d?.kind==='color'){const sw=document.createElement('span');sw.className='color-preview-swatch';sw.style.background=d.color||'#3c4352';sw.title=d.color||'Color dye';wrap.append(sw)}else if(d?.icon){const badge=makeThumb(d.icon,18,'dye-icon-badge',true);badge.title='Client dye item sprite';wrap.append(badge)}if(d?.animation){const mark=document.createElement('span');mark.className='anim-mark';mark.textContent='↻';mark.title=d.animation.type;wrap.append(mark)}return wrap}
function makeClassThumb(c,size=34){return makeThumb(c?.icon,size,'class-thumb',true)}
/* V314_SELECTED_INDEX_START */
let v314SelectedIndexQueued=false;

/* One node: its tag, its class and its words. */
function make(tag,className,text){
  const node=document.createElement(tag);
  if(tag==='button')node.type='button';
  if(className)node.className=className;
  if(text!==undefined)node.textContent=text;
  return node;
}
/* Pictures of the Index: every record's is a rectangle of its one sheet. */
let indexSheet=null;
function indexThumb(art,size=36){
  const c=make('canvas','index-thumb');c.width=c.height=size;
  if(!art)return c;
  if(!indexSheet){indexSheet=new Image();indexSheet.src='assets/index/sheet.png'}
  const [x,y,w,h]=art,draw=()=>fitDraw(c.getContext('2d'),indexSheet,{x,y,w,h},size,true);
  if(!draw())indexSheet.addEventListener('load',draw,{once:true});
  return c;
}
function openInIndex(button,id,name){
  button.dataset.indexId=id;
  button.title=`${name}: open in the Index`;
  button.onclick=()=>window.openIndexRecord?.(id);
  return button;
}
/* How big a skin is drawn, by the frame it stands in: most are 8 by 8, and those that are not are worth saying. */
function skinMeta(skin){
  const frame=thumbFrame(skin);
  return [skin.className,skin.family==='Other'?null:skin.family,
    frame&&(frame.rect.w!==8||frame.rect.h!==8)?`${frame.rect.w}×${frame.rect.h}`:null,
    skin.frames.some(f=>f.maskAvailable)?null:'takes no dye'].filter(Boolean).join(' · ');
}
/* "Black Clothing Dye" and "Small Bee Stripe Cloth", where the slot already says which it is. */
function dyeName(dye){return dye.id.replace(/\s+(Clothing|Accessory) Dye$/i,'').replace(/^(Small|Large) (.+) Cloth$/i,'$2')}

/* One of the three things worn: its picture, its name, the way to its record and the way to take it off. */
function v314SelectedCard(kind,label,item){
  const card=make('article','chosen-card'+(item?'':' is-empty'));card.dataset.kind=kind;
  const dye=kind==='clothing'||kind==='accessory';
  /* A dye's slot picks what the dyes on the right are put on. */
  const main=make(dye?'button':'div','chosen-main');
  if(dye){
    main.title=`Pick ${label.toLowerCase()} dyes`;
    main.setAttribute('aria-pressed',String(S.dyeTarget===kind));
    main.onclick=()=>setDyeTarget(kind);
  }
  const art=make('span','chosen-art');
  if(item)art.append(dye?makeDyeThumb(item,40):makeDyedThumb(item,S.dyes,48));
  const copy=make('span','chosen-copy');
  if(dye)copy.append(make('small','chosen-kind',label),make('b','chosen-name',item?dyeName(item):'None'));
  else copy.append(make('b','chosen-name',item?.id||'No skin'),make('small','chosen-sub',item?skinMeta(item):''));
  if(item)copy.title=item.id;
  main.append(art,copy);card.append(main);
  if(!item)return card;

  const actions=make('span','chosen-actions');
  /*
   * Clothing and Accessory can be taken off from here. This changes only the
   * chosen dye; the catalogue itself stays mounted.
   */
  if(dye){
    const remove=make('button','chosen-remove','×');
    remove.title=`Remove ${item.id}`;
    remove.setAttribute('aria-label',remove.title);
    remove.onclick=()=>wearDye(kind,null);
    actions.append(remove);
  }
  if(item.indexId){
    const open=openInIndex(make('button','chosen-open'),item.indexId,item.id);
    open.setAttribute('aria-label',open.title);
    actions.append(open);
  }
  card.append(actions);
  return card;
}
function renderSelectedIndexPanel(){
  const panel=$('selectedIndex');
  if(!panel)return;
  /* Rebuilt whole: whoever was on one of its buttons by the keyboard stays there. */
  const on=root.activeElement,at=panel.contains(on)?[on.closest('.chosen-card')?.dataset.kind,on.classList[0]]:null;
  panel.replaceChildren(
    v314SelectedCard('skin','Skin',S.skin),
    v314SelectedCard('clothing','Clothing',S.dyes.clothing),
    v314SelectedCard('accessory','Accessory',S.dyes.accessory)
  );
  if(at){const card=panel.querySelector(`[data-kind="${at[0]}"]`);(card?.querySelector('.'+at[1])||card?.querySelector('button'))?.focus()}
}
function scheduleSelectedIndexPanel(){
  if(v314SelectedIndexQueued)return;v314SelectedIndexQueued=true;
  queueMicrotask(()=>{v314SelectedIndexQueued=false;renderSelectedIndexPanel()});
}
/* V314_SELECTED_INDEX_END */
/* V315_SANDBOX_CONTROLS_FAVORITES_START */

/* One line of whatever somebody typed. */
function oneLine(value){return String(value==null?'':value).replace(/\s+/g,' ').trim()}
function closeSaveComboDialog(){$('saveComboDialogBackdrop')?.remove()}
function openSaveComboDialog(){
  if(!S.skin)return;
  closeSaveComboDialog();
  const signature=currentComboSignature(),same=comboFavorites.find(f=>f.signature===signature);
  const proposed=same?.name||defaultComboName();
  const backdrop=document.createElement('div');backdrop.id='saveComboDialogBackdrop';backdrop.className='combo-dialog-backdrop';
  const dialog=document.createElement('form');dialog.className='combo-dialog';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','saveComboDialogTitle');
  const title=document.createElement('h2');title.id='saveComboDialogTitle';title.textContent='Save combo';
  const label=document.createElement('label');label.textContent='Combo name';
  const input=document.createElement('input');input.type='text';input.value=proposed;input.autocomplete='off';input.setAttribute('aria-label','Combo name');
  const actions=document.createElement('div');actions.className='combo-dialog-actions';
  const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';
  const save=document.createElement('button');save.type='submit';save.className='combo-dialog-save';save.textContent='Save';
  label.append(input);actions.append(cancel,save);dialog.append(title,label,actions);backdrop.append(dialog);root.append(backdrop);
  const close=()=>closeSaveComboDialog();
  cancel.onclick=close;
  backdrop.addEventListener('pointerdown',event=>{if(event.target===backdrop)close()});
  backdrop.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();close()}});
  dialog.addEventListener('submit',event=>{event.preventDefault();saveCurrentComboFavorite(input.value);close()});
  queueMicrotask(()=>{input.focus();input.select()});
}
/*
 * The sandbox bar, bound to the markup rather than built beside it.
 *
 * This used to be assembled in script, positioned by measuring the canvas's
 * ancestors until one was about the right size, and kept in step by rebuilding
 * itself on every click, change and resize - while hiding the markup it was
 * duplicating by searching every node for the words "wasd" and "attack speed".
 * It is in view.html now, with ids, and this only keeps it current.
 */
function attackSpeedLabel(){
  return RealmI18n.number(
    attackSpeedMultiplier(),
    {
      minimumFractionDigits:2,
      maximumFractionDigits:2
    }
  )+'× · '+RealmI18n.number(
    attackShotsPerSecond(),
    {
      minimumFractionDigits:2,
      maximumFractionDigits:2
    }
  )+'/s';
}
function renderSandboxBar(){
  const slider=$('attackSpeed'),out=$('attackSpeedValue');
  if(slider&&root.activeElement!==slider)slider.value=String(S.attackSpeed);
  if(out)out.textContent=attackSpeedLabel();

  const count=$('comboCount');
  if(count){
    count.textContent=`${comboFavorites.length} saved`;
  }
}
$('attackSpeed').addEventListener('input',event=>{
  S.attackSpeed=Math.max(.25,Math.min(4,Number(event.target.value)||1));
  try{storageSet('skinViewerAttackSpeed',String(S.attackSpeed))}catch{}
  const now=performance.now();
  if(S.shooting){S.attackStart=now;S.nextShotAt=now}
  renderSandboxBar();
});
$('saveCombo').addEventListener('click',openSaveComboDialog);
/* V315_SANDBOX_CONTROLS_FAVORITES_END */
function isMoving(){return['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyW','KeyA','KeyS','KeyD'].some(k=>S.keys.has(k))}
function activityRaw(now=performance.now()){if(S.shooting||(S.attackUntil&&now<S.attackUntil))return 2;return isMoving()?1:0}
function classKit(){return realmAtlas.folk?.find(one=>one.name===S.skin?.className)||null}
/* The weapon of a full set fires as the game fires it: every Subattack, each with its own projectile, count, spread,
   angle and side offset, and a Subattack with ProjectilePatterns fires the next pattern on each attack (the Phantom
   Sickle's 1, 3, 5). A pattern that fires nothing (the Razorthorn Branch's wait) is a pause, not a default shot.
   Only spawnProjectile calls this, so each call is one attack and the cycle moves on here. */
function setWeaponShots(){const id=S.skin?.sets?.[0],set=(Number.isFinite(S.skin?.type)&&fcProjectiles?.skins?.['0x'+S.skin.type.toString(16)])||(id&&fcProjectiles?.sets?.[id]),weapon=set?.weapon&&fcProjectiles.items[set.weapon];if(!weapon?.shots?.length)return[];const byPid=new Map(weapon.shots.map(one=>[one.pid,one])),volleys=weapon.attacks?.length?weapon.attacks:[{pid:weapon.shots[0].pid,many:weapon.many,arc:weapon.arc}];if(S.volleyWeapon!==set.weapon){S.volleyWeapon=set.weapon;S.volleyAt={}}const out=[];volleys.forEach((v,i)=>{let a=v;if(v.patterns?.length){const n=S.volleyAt[i]||0;a=v.patterns[n%v.patterns.length];S.volleyAt[i]=n+1}const shot=byPid.get(a.pid||v.pid)||weapon.shots[0];if(!(shot.speed>0&&shot.life>0))return;const key=set.bullet||shot.pic,pic=fcProjectiles.pics[key];if(!pic)return;const many=a.many||1;out.push({fast:shot.speed,life:shot.life,reach:shot.speed*shot.life,many,fan:a.arc!==undefined?a.arc:(a!==v&&v.arc!==undefined?v.arc:(many>1?11.25:0)),turn:(a.angle!==undefined?a.angle:v.angle)||0,side:(v.offset&&v.offset[0])||0,rate:weapon.rate||1,motion:{size:set.bullet&&!shot.sizeDeclared?set.bulletSize:shot.size},behave:{amp:shot.amp||0,freq:shot.freq||1,wavy:!!shot.wavy,param:!!shot.param,boom:!!shot.boom,mag:shot.mag||3,accel:shot.accel||0,accelDelay:shot.accelDelay||0,speedClamp:shot.speedClamp||0},visual:{sheet:'assets/index/projectiles.png',x:pic.x,y:pic.y,width:pic.w,height:pic.h,frames:pic.frames,fps:pic.fps,cell:pic.cell||8,angle:pic.tilt||0,rotation:pic.spin||0}})});if(!out.length)out.pause=true;return out}
function combatWeaponShots(){const fromSet=setWeaponShots();if(fromSet.length||fromSet.pause)return fromSet;const exact=realmCombat?.folk?.[S.skin?.className]?.weapon;if(Array.isArray(exact)&&exact.length)return exact;const shot=classKit()?.weapon?.shot;return shot?[shot]:[]}
function attackSpeedMultiplier(){
  return Math.max(
    .25,
    Math.min(
      4,
      Number(S.attackSpeed)||1
    )
  );
}

function attackPeriod(){
  /*
   * Sandbox timing is independent from skin/class/set weapon rate.
   *
   * ATTACK_PERIOD_MS = 600:
   *   1x -> 600 ms -> 1.67 shots/s
   *   4x -> 150 ms -> 6.67 shots/s
   */
  return ATTACK_PERIOD_MS/attackSpeedMultiplier();
}

function attackShotsPerSecond(){
  return 1000/attackPeriod();
}
function attackFrame(now){const next=playback.attackFrameIndex(S.seq,S.index,now,S.attackStart);if(next!==S.index)S.index=next}
function sequence(actionRaw=activityRaw(),directionRaw=S.facingRaw,set=S.seq?.set??0){return playback.sequence(S.skin?.sequences||[],actionRaw,directionRaw,set)}
function useSequence(q,reset=true){if(!q)return;if(S.seq!==q){S.seq=q;if(reset){S.index=0;S.last=performance.now()}renderFrameState()}else if(reset){S.index=0;S.last=performance.now();renderFrameState()}}
function syncActivity(now=performance.now(),reset=true){const q=sequence(activityRaw(now),S.facingRaw,S.seq?.set??0);useSequence(q,reset)}
function select(s){if(!s)return;S.skin=s;const q=initialSequence(s.sequences);S.seq=q;S.facingRaw=q?.directionRaw??FACE_YOU;S.left=false;S.index=0;S.attackUntil=0;S.shooting=false;S.attackStart=0;S.nextShotAt=0;S.projectiles.length=0;syncRenderScale();syncActivity(performance.now(),true);renderFrameState();syncSkinCatalogueSelection();lookChanged()}
function current(){return playback.current(S.seq,S.index)}
function visibleSkins(){
  const asked=skinSearch($('search').value);
  return offered.filter(s=>(!S.className||s.className===S.className)&&inFamily(s,S.family,families)&&asked(s));
}
function ensureVisibleSelection(){
  const list=visibleSkins();

  /*
   * Filters/search rebuild the catalogue. Merely selecting a card does not.
   */
  renderCatalogueUI();

  if(
    list.length
    &&(!S.skin||!list.includes(S.skin))
  ){
    select(list[0]);
    return;
  }

  syncSkinCatalogueSelection();
}
/* V38_BEACH_POCKET: one real Beach/shore slice around its recorded beacon. */
const realmLevels=new Map((realmAtlas.levels||[]).map(level=>[level.z,level]));
const realmHave=new Map((realmAtlas.levels||[]).map(level=>[level.z,new Set(level.chunks||[])]));
const realmImages=new Map(),projectileImages=new Map(),MAX_REALM_IMAGES=72,MAX_PROJECTILES=160;
const thingArt=new Image();if(realmThings){thingArt.decoding='async';thingArt.onload=()=>{S.mapDirty=true};thingArt.src='assets/atlas/things.png'}
const BEACH_WIDTH=52,BEACH_HEIGHT=36,BEACH_OFFSET_X=12,BEACH_VIEW_BIAS_X=0;
function beachBiome(){return (realmAtlas.biomes||[]).find(one=>String(one.name||'').toLowerCase()==='beach')||null}
function beachZones(){const biome=beachBiome();return (realmAtlas.zones||[]).filter(zone=>String(zone.name||'').toLowerCase()==='beach'||(biome&&zone.biome===biome.index))}
function beachBeacon(){const all=realmAtlas.beacons||[],zones=beachZones(),ids=new Set(zones.map(zone=>zone.id)),exact=all.filter(beacon=>ids.has(beacon.zone));if(exact.length)return exact.find(beacon=>beacon.state==='captured')||exact[0];const at=beachBiome()?.at;if(!at||!all.length)return all[0]||null;return [...all].sort((a,b)=>Math.hypot(a.x-at[0],a.y-at[1])-Math.hypot(b.x-at[0],b.y-at[1]))[0]}
function beachPocket(){const biome=beachBiome(),beacon=beachBeacon(),fallback=biome?.at||realmAtlas.focus?.slice(0,2)||[0,0],cx=(beacon?.x??fallback[0])+BEACH_OFFSET_X,cy=beacon?.y??fallback[1],bounds=realmAtlas.bounds||{};let x0=cx-BEACH_WIDTH/2,x1=cx+BEACH_WIDTH/2,y0=cy-BEACH_HEIGHT/2,y1=cy+BEACH_HEIGHT/2;const minX=Number.isFinite(bounds.minX)?bounds.minX:x0,minY=Number.isFinite(bounds.minY)?bounds.minY:y0,maxX=Number.isFinite(bounds.maxX)?bounds.maxX:x1,maxY=Number.isFinite(bounds.maxY)?bounds.maxY:y1;if(x0<minX){x1+=minX-x0;x0=minX}if(x1>maxX){x0-=x1-maxX;x1=maxX}if(y0<minY){y1+=minY-y0;y0=minY}if(y1>maxY){y0-=y1-maxY;y1=maxY}return{x0:Math.max(minX,x0),y0:Math.max(minY,y0),x1:Math.min(maxX,x1),y1:Math.min(maxY,y1),beacon,biome}}
function insidePlayArea(x,y,pad=0){const a=S.playArea;return !a||(x>=a.x0-pad&&x<=a.x1+pad&&y>=a.y0-pad&&y<=a.y1+pad)}
function minRealmScale(){if(S.playArea){const w=Math.max(1,S.playArea.x1-S.playArea.x0),h=Math.max(1,S.playArea.y1-S.playArea.y0);return Math.max(realmAtlas.px/2,Math.max(worldBg.width/w,worldBg.height/h)*1.02)}const last=Math.max(0,(realmAtlas.levels?.length||1)-1);return realmAtlas.px/(1<<last)}
function cameraCenter(){const a=S.playArea,bias=S.worldMode==='beach'?BEACH_VIEW_BIAS_X:0,targetX=S.player.x+bias;if(!a)return{x:targetX,y:S.player.y};const hx=worldBg.width/(2*S.camera.scale),hy=worldBg.height/(2*S.camera.scale),midX=(a.x0+a.x1)/2,midY=(a.y0+a.y1)/2,cx=(a.x1-a.x0)<=hx*2?midX:Math.max(a.x0+hx,Math.min(a.x1-hx,targetX)),cy=(a.y1-a.y0)<=hy*2?midY:Math.max(a.y0+hy,Math.min(a.y1-hy,S.player.y));return{x:cx,y:cy}}
function realmLevelFor(scale=S.camera.scale){const wanted=Math.log2(realmAtlas.px/Math.max(scale,1e-6)),last=Math.max(0,(realmAtlas.levels?.length||1)-1);return Math.max(0,Math.min(last,Math.round(wanted)))}
/* The ground's pictures are in the format the atlas says it was packed in, as its own page reads them. */
const REALM_CHUNK_FILE=realmAtlas.tiles==='webp'?'.webp':'.png';
function realmChunkImage(z,name){const key=`${z}/${name}`;let img=realmImages.get(key);if(img){realmImages.delete(key);realmImages.set(key,img);return img}img=new Image();img.decoding='async';img.onload=()=>{S.mapDirty=true};img.src=`assets/atlas/z${z}/${name}${REALM_CHUNK_FILE}`;realmImages.set(key,img);while(realmImages.size>MAX_REALM_IMAGES)realmImages.delete(realmImages.keys().next().value);return img}
function realmToScreen(x,y){const c=cameraCenter();return{x:worldBg.width/2+(x-c.x)*S.camera.scale,y:worldBg.height/2+(y-c.y)*S.camera.scale}}
function syncRenderScale(){const at=realmToScreen(S.player.x,S.player.y);S.world.x=at.x;S.world.y=at.y;S.world.scale=S.camera.scale/realmAtlas.px;S.pointer.x=Math.max(0,Math.min(canvas.width,S.pointer.x));S.pointer.y=Math.max(0,Math.min(canvas.height,S.pointer.y))}
function visibleRealm(margin=0){const c=cameraCenter(),hx=worldBg.width/(2*S.camera.scale)+margin,hy=worldBg.height/(2*S.camera.scale)+margin,a=S.playArea;return{x0:a?Math.max(a.x0-margin,c.x-hx):c.x-hx,x1:a?Math.min(a.x1+margin,c.x+hx):c.x+hx,y0:a?Math.max(a.y0-margin,c.y-hy):c.y-hy,y1:a?Math.min(a.y1+margin,c.y+hy):c.y+hy}}
function drawRealmLevel(z){const level=realmLevels.get(z),have=realmHave.get(z);if(!level||!have)return;const span=realmAtlas.chunk*(1<<z),box=visibleRealm(1),c0=Math.floor(box.x0/span),c1=Math.floor(box.x1/span),r0=Math.floor(box.y0/span),r1=Math.floor(box.y1/span);for(let r=r0;r<=r1;r++)for(let c=c0;c<=c1;c++){const name=`${c}_${r}`;if(!have.has(name))continue;const img=realmChunkImage(z,name);if(!img.complete||!img.naturalWidth)continue;const p=realmToScreen(c*span,r*span),side=span*S.camera.scale;bg.drawImage(img,Math.floor(p.x),Math.floor(p.y),Math.ceil(side)+1,Math.ceil(side)+1)}}
function drawRealmThings(now){if(!realmThings||!thingArt.complete||!thingArt.naturalWidth||realmLevelFor()!==0)return;const a=realmThings.at,index=realmThings.index,pics=index.pics||[],ss=realmAtlas.ss||1,perPixel=S.camera.scale/(realmAtlas.px*ss),box=visibleRealm(14),span=realmAtlas.chunk,c0=Math.floor(box.x0/span)-1,c1=Math.floor(box.x1/span)+1,r0=Math.floor(box.y0/span)-1,r1=Math.floor(box.y1/span)+1,list=[];for(let r=r0;r<=r1;r++)for(let c=c0;c<=c1;c++){const where=index.chunks?.[`${c}_${r}`];if(!where)continue;const[from,count]=where;for(let i=0;i<count;i++){const at=(from+i)*3,tx=a[at+1]/8,ty=a[at+2]/8;if(tx<box.x0||tx>box.x1||ty<box.y0||ty>box.y1||!insidePlayArea(tx,ty,2))continue;const pic=pics[a[at]];if(pic)list.push({tx,ty,pic})}}list.sort((p,q)=>p.ty-q.ty);for(const one of list){const pic=one.pic,size=(pic[4]||100)/100,wide=pic[2]*size*perPixel,tall=pic[3]*size*perPixel;if(wide<.5||tall<.5)continue;const foot=(pic[6]||0)*size*perPixel,p=realmToScreen(one.tx,one.ty+1),frames=pic[7]||1,run=pic[8]||800,sx=pic[0]+(frames>1?(Math.floor(now/(run/frames))%frames)*pic[2]:0),top=p.y-tall+foot-(pic[5]||0)/100*S.camera.scale;if(pic[9])bg.drawImage(thingArt,sx,pic[1],pic[2],pic[3],p.x-wide/2,top,wide,tall);else inked(bg,thingArt,sx,pic[1],pic[2],pic[3],p.x-wide/2,top,wide,tall,ss)}}
function clipBeachPocket(){if(!S.playArea)return;const a=realmToScreen(S.playArea.x0,S.playArea.y0),b=realmToScreen(S.playArea.x1,S.playArea.y1);bg.beginPath();bg.rect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));bg.clip()}
function drawStudioBackground(){
  const W=worldBg.width,H=worldBg.height,a=S.studioArea||S.playArea||{x0:-20,y0:-13,x1:20,y1:13};
  const pal=S.studioTheme==='light'
    ?{outside:'#d8dee8',floor:'#f8fafc',grid:'rgba(22,30,42,.08)',major:'rgba(22,30,42,.16)',fence:'rgba(31,39,52,.55)',axis:'rgba(31,39,52,.2)'}
    :{outside:'#171b21',floor:'#2b313a',grid:'rgba(220,230,244,.06)',major:'rgba(220,230,244,.13)',fence:'rgba(210,220,235,.52)',axis:'rgba(220,230,244,.16)'};
  bg.fillStyle=pal.outside;bg.fillRect(0,0,W,H);
  const tl=realmToScreen(a.x0,a.y0),br=realmToScreen(a.x1,a.y1);
  const left=Math.min(tl.x,br.x),top=Math.min(tl.y,br.y),right=Math.max(tl.x,br.x),bottom=Math.max(tl.y,br.y);
  bg.fillStyle=pal.floor;bg.fillRect(left,top,right-left,bottom-top);
  bg.save();bg.beginPath();bg.rect(left,top,right-left,bottom-top);bg.clip();
  for(let x=Math.floor(a.x0)-1;x<=Math.ceil(a.x1)+1;x++){
    const sx=Math.round(realmToScreen(x,0).x)+.5;
    bg.strokeStyle=x%4===0?pal.major:pal.grid;bg.lineWidth=1;
    bg.beginPath();bg.moveTo(sx,top);bg.lineTo(sx,bottom);bg.stroke();
  }
  for(let y=Math.floor(a.y0)-1;y<=Math.ceil(a.y1)+1;y++){
    const sy=Math.round(realmToScreen(0,y).y)+.5;
    bg.strokeStyle=y%4===0?pal.major:pal.grid;bg.lineWidth=1;
    bg.beginPath();bg.moveTo(left,sy);bg.lineTo(right,sy);bg.stroke();
  }
  const origin=realmToScreen(0,0);bg.strokeStyle=pal.axis;bg.lineWidth=1;
  bg.beginPath();bg.moveTo(origin.x,top);bg.lineTo(origin.x,bottom);bg.stroke();
  bg.beginPath();bg.moveTo(left,origin.y);bg.lineTo(right,origin.y);bg.stroke();
  bg.restore();
  bg.strokeStyle=pal.fence;bg.lineWidth=2;bg.setLineDash([6,4]);
  bg.strokeRect(left+1,top+1,Math.max(0,right-left-2),Math.max(0,bottom-top-2));bg.setLineDash([]);
}

function ensureStudioThemeControls(){
  let box=$('studioThemeControls');
  if(box)return box;
  const modes=root.querySelector('.world-mode');
  if(!modes)return null;
  box=document.createElement('div');box.id='studioThemeControls';box.className='studio-theme-controls';
  const dark=document.createElement('button');dark.type='button';dark.dataset.studioTheme='dark';dark.textContent='Dark';
  const light=document.createElement('button');light.type='button';light.dataset.studioTheme='light';light.textContent='Light';
  dark.onclick=()=>setStudioTheme('dark');light.onclick=()=>setStudioTheme('light');
  box.append(dark,light);modes.insertAdjacentElement('afterend',box);return box;
}
function renderStudioTheme(){
  const box=ensureStudioThemeControls();if(!box)return;
  box.hidden=S.worldMode!=='studio';
  box.querySelectorAll('[data-studio-theme]').forEach(b=>{const on=b.dataset.studioTheme===S.studioTheme;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on))});
}
function setStudioTheme(theme){
  S.studioTheme=theme==='light'?'light':'dark';
  storageSet('skinViewerStudioTheme',S.studioTheme);
  renderStudioTheme();
  if(S.worldMode==='studio'){S.mapDirty=true;drawRealmWorld(performance.now(),true)}
}

function renderWorldMode(){root.querySelectorAll('[data-world-mode]').forEach(button=>{const on=button.dataset.worldMode===S.worldMode;button.classList.toggle('selected',on);button.setAttribute('aria-pressed',String(on))});renderStudioTheme()}
function rememberWorldMode(){const slot=S.modeState[S.worldMode]||{};slot.player={...S.player};slot.scale=S.camera.scale;if(!slot.spawn)slot.spawn={...S.player};S.modeState[S.worldMode]=slot}
function setWorldMode(mode,initial=false){const next=mode==='studio'?'studio':'beach';if(!initial)rememberWorldMode();S.worldMode=next;storageSet('skinViewerWorldMode',S.worldMode);S.playArea=next==='studio'?S.studioArea:S.beachArea;const slot=S.modeState[next];if(slot?.player)S.player={...slot.player};else if(next==='studio')S.player={x:0,y:0};else if(S.beachArea)S.player={x:(S.beachArea.x0+S.beachArea.x1)/2,y:(S.beachArea.y0+S.beachArea.y1)/2};S.spawn={...(slot?.spawn||S.player)};S.camera.scale=Math.max(minRealmScale(),(S.zoomed&&slot?.scale)||defaultScale());S.projectiles.length=0;S.keys.clear();S.attackUntil=0;S.shooting=false;S.mapDirty=true;syncRenderScale();renderWorldMode();drawRealmWorld(performance.now(),true)}
function resetWorldMode(){const slot=S.modeState[S.worldMode],spawn=slot?.spawn||{x:0,y:0};S.player={...spawn};S.zoomed=false;S.camera.scale=defaultScale();S.projectiles.length=0;S.keys.clear();S.attackUntil=0;S.shooting=false;if(slot){slot.player={...S.player};slot.scale=S.camera.scale}S.mapDirty=true;syncRenderScale();drawRealmWorld(performance.now(),true)}
function drawRealmWorld(now,force=false){if(S.worldMode==='studio'){if(!force&&!S.mapDirty)return;bg.clearRect(0,0,worldBg.width,worldBg.height);drawStudioBackground();S.mapDirty=false;S.lastMapDraw=now;return}const z=realmLevelFor();if(!force&&!S.mapDirty&&!(z===0&&now-S.lastMapDraw>=100))return;bg.clearRect(0,0,worldBg.width,worldBg.height);bg.fillStyle='#10151a';bg.fillRect(0,0,worldBg.width,worldBg.height);bg.save();clipBeachPocket();drawRealmLevel(z);if(z===0)drawRealmThings(now);bg.restore();S.mapDirty=false;S.lastMapDraw=now}
function loadBeachArea(){const area=beachPocket();S.beachArea=area;S.playArea=area;S.beachBeacon=area.beacon;const cx=area.beacon?.x??(area.x0+area.x1)/2,cy=area.beacon?.y??(area.y0+area.y1)/2,pad=1.5;S.player.x=Math.max(area.x0+pad,Math.min(area.x1-pad,cx+2));S.player.y=Math.max(area.y0+pad,Math.min(area.y1-pad,cy+3));S.spawn={x:S.player.x,y:S.player.y};S.camera.scale=defaultScale();S.modeState.beach={player:{...S.player},spawn:{...S.spawn},scale:S.camera.scale};S.projectiles.length=0;S.mapDirty=true;syncRenderScale()}
const projectileArt=v=>{const src=v?.sheet||(v?.file?`assets/atlas/combat/${v.file}`:null);if(!src)return null;let img=projectileImages.get(src);if(!img){img=new Image();img.decoding='async';img.src=src;projectileImages.set(src,img)}return img};
function projectileDirection(){let dx=S.pointer.x-S.world.x,dy=S.pointer.y-S.world.y,len=Math.hypot(dx,dy);if(len<1){if(S.facingRaw===FACE_SIDE){dx=S.left?-1:1;dy=0}else{dx=0;dy=S.facingRaw===FACE_AWAY?-1:1}len=1}return{x:dx/len,y:dy/len}}
function spawnProjectile(){const aim=projectileDirection(),base=Math.atan2(aim.y,aim.x),defs=combatWeaponShots();if(defs.pause)return;const usable=defs.length?defs:[{fast:18,reach:8.5,many:1,fan:0,rate:1}];for(const def of usable){const many=Math.max(1,Number(def.many)||1),gap=(Number(def.fan)||0)*Math.PI/180,turn=(Number(def.turn)||0)*Math.PI/180,side=Number(def.side)||0;for(let i=0;i<many;i++){const angle=base+turn+(i-(many-1)/2)*gap,fast=Math.max(.1,Number(def.fast)||18),life=Math.max(.08,Number(def.life)||(Number(def.reach)||8.5)/fast);S.projectiles.push({x:S.player.x+Math.cos(angle)*.35-Math.sin(base)*side,y:S.player.y+Math.sin(angle)*.35+Math.cos(base)*side,vx:Math.cos(angle)*fast,vy:Math.sin(angle)*fast,age:0,life,definition:def,visual:def.visual||null})}}if(S.projectiles.length>MAX_PROJECTILES)S.projectiles.splice(0,S.projectiles.length-MAX_PROJECTILES)}
function behaveAt(b,p){const cos=Math.cos(p.angle),sin=Math.sin(p.angle);if(b.param){const t=p.age/p.total*2*Math.PI,a=Math.sin(t)*(p.n%2?1:-1),c=Math.sin(2*t)*(p.n%4<2?1:-1);return{x:(a*cos-c*sin)*b.mag,y:(a*sin+c*cos)*b.mag}}let dist=p.dist;if(b.boom){const half=p.reach/2;if(dist>half)dist=half-(dist-half)}if(b.wavy){const th=p.angle+Math.PI/64*Math.sin(p.phase+6*Math.PI*p.age);return{x:dist*Math.cos(th),y:dist*Math.sin(th)}}let x=dist*cos,y=dist*sin;if(b.amp){const k=b.amp*Math.sin(p.phase+p.age/p.total*b.freq*2*Math.PI);x+=k*Math.cos(p.angle+Math.PI/2);y+=k*Math.sin(p.angle+Math.PI/2)}return{x,y}}
function updateProjectiles(dt,now){if(S.shooting&&now>=S.nextShotAt){spawnProjectile();S.nextShotAt=now+attackPeriod()}for(const p of S.projectiles){const b=p.definition?.behave;if(b&&(b.amp||b.wavy||b.param||b.boom||b.accel)){if(p.ox===undefined){p.ox=p.x;p.oy=p.y;p.angle=Math.atan2(p.vy,p.vx);p.v=Math.hypot(p.vx,p.vy);p.total=p.age+p.life;p.reach=p.v*p.total;p.dist=0;S.shotN=(S.shotN||0)+1;p.n=S.shotN;p.phase=p.n%2?Math.PI:0}p.age+=dt;p.life-=dt;if(b.accel&&p.age*1000>=b.accelDelay){p.v=Math.max(0,p.v+b.accel/10*dt);if(b.speedClamp)p.v=b.accel>0?Math.min(p.v,b.speedClamp/10):Math.max(p.v,b.speedClamp/10)}p.dist+=p.v*dt;const at=behaveAt(b,p),nx=p.ox+at.x,ny=p.oy+at.y;if(dt>0){p.vx=(nx-p.x)/dt;p.vy=(ny-p.y)/dt}p.x=nx;p.y=ny;continue}p.x+=p.vx*dt;p.y+=p.vy*dt;p.age+=dt;p.life-=dt}S.projectiles=S.projectiles.filter(p=>p.life>0&&insidePlayArea(p.x,p.y,.75))}
function renderProjectiles(){fx.clearRect(0,0,fxCanvas.width,fxCanvas.height);fx.imageSmoothingEnabled=false;for(const p of S.projectiles){const at=realmToScreen(p.x,p.y);if(at.x<-30||at.y<-30||at.x>fxCanvas.width+30||at.y>fxCanvas.height+30)continue;const v=p.visual,img=projectileArt(v);if(v&&img?.complete&&img.naturalWidth){const frames=Math.max(1,v.frames||1),frame=Math.floor(p.age*(v.fps||8))%frames,sw=v.width||img.naturalWidth/frames,sh=v.height||img.naturalHeight,visualScale=((p.definition?.motion?.size)||100)/100,wide=Math.max(3,S.camera.scale*sw*visualScale/(v.cell||8)),tall=wide*sh/sw;fx.save();fx.translate(at.x,at.y);const spin=v.rotation?p.age*1000/v.rotation:0;fx.rotate(Math.atan2(p.vy,p.vx)+(v.angle||0)*Math.PI/4+spin);if(v.file&&carriesLine.has(v.file))fx.drawImage(img,(v.x||0)+frame*sw,v.y||0,sw,sh,-wide/2,-tall/2,wide,tall);else inked(fx,img,(v.x||0)+frame*sw,v.y||0,sw,sh,-wide/2,-tall/2,wide,tall);fx.restore()}else{const tail=realmToScreen(p.x-p.vx*.045,p.y-p.vy*.045);fx.strokeStyle='#ffe078';fx.lineWidth=Math.max(2,S.camera.scale/12);fx.beginPath();fx.moveTo(tail.x,tail.y);fx.lineTo(at.x,at.y);fx.stroke()}}}

/*
 * Resizable Skin / Sandbox / Dye rails.
 *
 * Same interaction as the Atlas panel: the separator itself is the control.
 * Drag it to choose a width; double-click it to return to the default.
 * Both side panels are independent and their chosen widths survive reloads.
 */
const SKIN_PANEL_WIDTH_KEY='skinViewerSkinsPanelWidthV2';
const DYE_PANEL_WIDTH_KEY='skinViewerDyesPanelWidthV2';

const SKIN_PANEL_MIN=210;
const DYE_PANEL_MIN=230;
const STAGE_PANEL_MIN=300;
const SIDE_PANEL_MAX=720;

const viewerMain=root.querySelector('main');
const skinPanel=root.querySelector('.catalogue');
const dyePanel=root.querySelector('.dyes');

function panelWidthKey(kind){
  return kind==='skins'
    ? SKIN_PANEL_WIDTH_KEY
    : DYE_PANEL_WIDTH_KEY;
}

function panelMinWidth(kind){
  return kind==='skins'
    ? SKIN_PANEL_MIN
    : DYE_PANEL_MIN;
}

function panelCssProperty(kind){
  return kind==='skins'
    ? '--skin-browser-width'
    : '--dye-browser-width';
}

function panelElement(kind){
  return kind==='skins'
    ? skinPanel
    : dyePanel;
}

function oppositePanel(kind){
  return kind==='skins'
    ? dyePanel
    : skinPanel;
}

function panelWidthBounds(kind){
  const minimum=panelMinWidth(kind);

  if(!viewerMain||!oppositePanel(kind)){
    return{min:minimum,max:SIDE_PANEL_MAX};
  }

  const mainBox=viewerMain.getBoundingClientRect();
  const otherWidth=oppositePanel(kind).getBoundingClientRect().width;
  const style=getComputedStyle(viewerMain);
  const gap=Number.parseFloat(style.columnGap)||0;

  /*
   * Whatever the side panels do, the character sandbox keeps enough room
   * to remain an actual preview instead of becoming a thin strip.
   */
  const available=
    mainBox.width
    - otherWidth
    - STAGE_PANEL_MIN
    - gap*2;

  return{
    min:minimum,
    max:Math.max(
      minimum,
      Math.min(SIDE_PANEL_MAX,available)
    )
  };
}

let panelResizeActive=false;
let pendingStageSize=null;

function setPanelWidth(kind,value,persist=true,bounds=null){
  if(!viewerMain)return;

  bounds=bounds||panelWidthBounds(kind);
  const wide=Math.round(
    Math.max(bounds.min,Math.min(bounds.max,Number(value)||bounds.min))
  );

  viewerMain.style.setProperty(
    panelCssProperty(kind),
    wide+'px'
  );

  if(persist){
    storageSet(panelWidthKey(kind),String(wide));
  }

  const grip=kind==='skins'
    ? $('skinResizeGrip')
    : $('dyeResizeGrip');

  if(grip){
    grip.setAttribute('aria-valuemin',String(bounds.min));
    grip.setAttribute('aria-valuemax',String(Math.round(bounds.max)));
    grip.setAttribute('aria-valuenow',String(wide));
  }

}

function resetPanelWidth(kind){
  if(!viewerMain)return;

  viewerMain.style.removeProperty(panelCssProperty(kind));

  try{
    localStorage.removeItem(panelWidthKey(kind));
  }catch{}

  const grip=kind==='skins'
    ? $('skinResizeGrip')
    : $('dyeResizeGrip');

  if(grip){
    grip.removeAttribute('aria-valuenow');
  }

  scheduleFitStage?.();
}

function bindPanelResize(grip,kind,direction){
  if(!grip)return;

  let from=null;
  let resizeFrame=0;
  let pendingWidth=null;

  const applyPendingWidth=()=>{
    resizeFrame=0;
    if(pendingWidth===null)return;
    setPanelWidth(
      kind,
      pendingWidth,
      true,
      from?.bounds||null
    );
    pendingWidth=null;
  };

  const queueWidth=wide=>{
    pendingWidth=wide;
    if(resizeFrame)return;
    resizeFrame=requestAnimationFrame(applyPendingWidth);
  };

  const finish=event=>{
    if(!from)return;

    if(resizeFrame){
      cancelAnimationFrame(resizeFrame);
      resizeFrame=0;
    }

    applyPendingWidth();

    panelResizeActive=false;
    scheduleFitStage();
    requestAnimationFrame(refreshCatalogueWindows);

    if(
      event?.pointerId!==undefined
      && grip.hasPointerCapture?.(event.pointerId)
    ){
      grip.releasePointerCapture?.(event.pointerId);
    }

    from=null;
    grip.classList.remove('is-sizing');
  };

  grip.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;

    event.preventDefault();
    event.stopPropagation();

    const bounds=panelWidthBounds(kind);

    from={
      x:event.clientX,
      wide:panelElement(kind).getBoundingClientRect().width,
      bounds
    };

    panelResizeActive=true;

    grip.setPointerCapture(event.pointerId);
    grip.classList.add('is-sizing');
  });

  grip.addEventListener('pointermove',event=>{
    if(!from)return;

    const dx=(event.clientX-from.x)*direction;
    queueWidth(from.wide+dx);
  });

  grip.addEventListener('pointerup',finish);
  grip.addEventListener('pointercancel',finish);

  grip.addEventListener('dblclick',event=>{
    event.preventDefault();
    event.stopPropagation();
    resetPanelWidth(kind);
  });

  /*
   * Keyboard equivalent for the separator:
   * left/right move the physical boundary by 20 pixels.
   */
  grip.addEventListener('keydown',event=>{
    if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;

    event.preventDefault();

    const current=panelElement(kind).getBoundingClientRect().width;
    const physicalDelta=event.key==='ArrowRight'?20:-20;

    setPanelWidth(
      kind,
      current+physicalDelta*direction
    );
  });
}

/*
 * Left rail grows when its right edge moves right.
 * Right rail grows when its left edge moves left.
 */
bindPanelResize($('skinResizeGrip'),'skins',1);
bindPanelResize($('dyeResizeGrip'),'dyes',-1);

/* Restore the user's previous widths after the first layout exists. */
requestAnimationFrame(()=>{
  const skinWidth=Number(storageGet(SKIN_PANEL_WIDTH_KEY));
  const dyeWidth=Number(storageGet(DYE_PANEL_WIDTH_KEY));

  if(Number.isFinite(skinWidth)&&skinWidth>0){
    setPanelWidth('skins',skinWidth,false);
  }

  if(Number.isFinite(dyeWidth)&&dyeWidth>0){
    setPanelWidth('dyes',dyeWidth,false);
  }
});

/*
 * Class and family narrow the same list: a Knight in Oryxmas is one of each.
 * Choosing again what is chosen takes it off.
 */
const offered=offeredSkins(skins);
const families=familiesOf(offered);
function setSkinFilter(patch){
  Object.assign(S,patch);
  renderClassPicker();renderFamilies();ensureVisibleSelection();
}

/* One stop for Tab, and the arrows inside: a row of choices is one control. */
function oneStop(box){
  const all=[...box.querySelectorAll('button')],on=all.find(b=>b.getAttribute('aria-pressed')==='true')||all[0];
  for(const b of all)b.tabIndex=b===on?0:-1;
}
/* The button a key moves to from this one: the next, or the nearest on the line above or below. */
function neighbour(all,from,key){
  const at=all.indexOf(from);
  if(key==='ArrowRight')return all[at+1];
  if(key==='ArrowLeft')return all[at-1];
  if(key==='Home')return all[0];
  if(key==='End')return all[all.length-1];
  if(key!=='ArrowUp'&&key!=='ArrowDown')return null;
  const here=from.getBoundingClientRect(),middle=here.left+here.width/2,down=key==='ArrowDown';
  let best=null,near=Infinity;
  for(const one of all){
    const r=one.getBoundingClientRect(),drop=down?r.top-here.top:here.top-r.top;
    if(drop<4)continue;
    const far=drop*1000+Math.abs(r.left+r.width/2-middle);
    if(far<near){near=far;best=one}
  }
  return best;
}
function rove(box){
  box.addEventListener('keydown',event=>{
    const from=event.target.closest('button');
    if(!from||!event.key.startsWith('Arrow')&&event.key!=='Home'&&event.key!=='End')return;
    /* An arrow pressed here moves along the choices, not the character on the stage. */
    event.preventDefault();event.stopPropagation();
    const to=neighbour([...box.querySelectorAll('button')],from,event.key);
    if(!to)return;
    from.tabIndex=-1;to.tabIndex=0;to.focus();
  });
}
/* Choices are drawn again when one is taken: the keyboard stays on the one it chose. */
function redraw(box,nodes){
  const kept=box.contains(root.activeElement)?root.activeElement.dataset.pick:null;
  box.replaceChildren(...nodes);
  oneStop(box);
  if(kept!=null)[...box.querySelectorAll('button')].find(b=>b.dataset.pick===kept)?.focus();
}
function renderClassPicker(){
  const box=$('classes'),pool=S.family?offered.filter(s=>inFamily(s,S.family,families)):null;
  const tile=(name,art,label)=>{
    const on=S.className===name,none=Boolean(name&&pool&&!pool.some(s=>s.className===name));
    const b=make('button','class-pick'+(on?' chosen':'')+(none?' is-none':'')+(name?'':' all-pick'));
    b.dataset.pick=name;b.title=label;b.setAttribute('aria-pressed',String(on));
    b.append(art,make('span','class-name',label));
    b.onclick=()=>setSkinFilter({className:on?'':name});
    return b;
  };
  /* Every class: four of them on one tile. */
  const every=make('span','all-glyph');
  for(const c of classes.slice(0,4))every.append(makeClassThumb(c,20));
  redraw(box,[tile('',every,'All'),...classes.map(c=>tile(c.name,makeClassThumb(c,28),c.name))]);
}
function familyDisplayName(name){
  if(name===SET_FAMILY)return'Set';
  if(name===SEASONAL_FAMILY)return'Seasonal';
  if(name===EVENT_FAMILY)return'Event';
  if(name===OTHER_FAMILIES)return'Other families';
  return name||'All families';
}
/* The families of the class being looked at: what it has none of is not offered, unless it is the one chosen. */
function familyRows(){
  const pool=offered.filter(s=>!S.className||s.className===S.className);
  return[SET_FAMILY,SEASONAL_FAMILY,EVENT_FAMILY,...families,OTHER_FAMILIES]
    .map(name=>[name,pool.filter(s=>inFamily(s,name,families)).length])
    .filter(([name,count])=>count||name===S.family);
}
function renderFamilies(){
  const box=$('families'),top=box.scrollTop;
  const chip=(name,count)=>{
    const on=S.family===name,b=make('button','filter-chip'+(on?' chosen':''),name?familyDisplayName(name):'All');
    b.dataset.pick=name;b.setAttribute('aria-pressed',String(on));
    if(count!==1)b.append(make('small','',String(count)));
    b.onclick=()=>setSkinFilter({family:on?'':name});
    return b;
  };
  redraw(box,[
    chip('',offered.filter(s=>!S.className||s.className===S.className).length),
    ...familyRows().map(([name,count])=>chip(name,count))
  ]);
  box.scrollTop=top;
}
rove($('classes'));rove($('families'));rove($('dyeCategories'));

function saveComboFavorites(){storageSet(COMBO_FAVORITES_KEY,JSON.stringify(comboFavorites))}
function comboDyeRef(dye){return dye?{id:dye.id??null,type:dye.type??null}:null}
function resolveComboDye(ref){if(!ref)return null;return dyes.find(d=>(ref.id!=null&&d.id===ref.id)||(ref.type!=null&&d.type===ref.type))||null}
function comboSignature(skinId,clothing,accessory){return JSON.stringify([skinId,clothing?.id??clothing?.type??null,accessory?.id??accessory?.type??null])}
function currentComboSignature(){return comboSignature(S.skin?.id,S.dyes.clothing,S.dyes.accessory)}
function defaultComboName(){
  if(!S.skin)return'Favorite combo';
  const parts=[S.skin.id];
  if(S.dyes.clothing)parts.push(S.dyes.clothing.id||'Clothing dye');
  if(S.dyes.accessory)parts.push(S.dyes.accessory.id||'Accessory dye');
  return parts.join(' + ');
}
function saveCurrentComboFavorite(name){
  if(!S.skin)return;
  const signature=currentComboSignature(),same=comboFavorites.find(f=>f.signature===signature);
  const proposed=same?.name||defaultComboName(),clean=oneLine(name)||proposed,entry={
    id:same?.id||`fav-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
    name:clean,
    signature,
    skinId:S.skin.id,
    clothing:comboDyeRef(S.dyes.clothing),
    accessory:comboDyeRef(S.dyes.accessory),
    createdAt:same?.createdAt||new Date().toISOString(),
    updatedAt:new Date().toISOString()
  };
  if(same)Object.assign(same,entry);else comboFavorites.unshift(entry);
  saveComboFavorites();
  renderSandboxBar();
  renderComboShelf();
}
function removeComboFavorite(id){
  comboFavorites=comboFavorites.filter(f=>f.id!==id);
  saveComboFavorites();
  renderSandboxBar();
  renderComboShelf();
}
function applyComboFavorite(fav){
  const skin=skins.find(s=>s.id===fav.skinId);if(!skin)return;
  wearLook({skin,clothing:resolveComboDye(fav.clothing),accessory:resolveComboDye(fav.accessory)});
}
/*
 * A skin wearing its dyes, standing and facing you. The dyes are laid on by
 * the renderer the stage uses, off screen, and the picture copied from it; a
 * skin with none is the plain picture the catalogue shows.
 */
let thumbRenderer=null;
function makeDyedThumb(s,dyes,size=44){
  const c=document.createElement('canvas');c.width=c.height=size;c.className='thumb favorite-skin-thumb';
  const frame=s&&(thumbFrame(s)||s.frames?.find(f=>f.spriteAvailable&&f.rect));
  if(!frame)return c;
  if(!frame.maskAvailable||!(dyes?.clothing||dyes?.accessory)){
    const img=atlas(frame.atlas),draw=()=>fitDraw(c.getContext('2d'),img,frame.rect,size,true);
    if(!draw()&&img)queueAtlasDraw(img,draw);
    return c;
  }
  if(!thumbRenderer)thumbRenderer=new Renderer(document.createElement('canvas'));
  const worn={clothing:dyes.clothing||null,accessory:dyes.accessory||null},from=thumbRenderer.g.canvas,sheet=thumbRenderer.images[frame.atlas];
  const draw=()=>{
    const {w,h}=frame.rect,scale=Math.max(1,Math.floor(Math.min((size-4)/w,(size-4)/h)));
    from.width=from.height=size;
    /* Copied in the same breath: the drawing is not kept past it. */
    if(thumbRenderer.draw(frame,worn,0,false,{x:size/2,y:Math.floor((size+h*scale)/2),scale}))c.getContext('2d').drawImage(from,0,0);
  };
  if(sheet.complete&&sheet.naturalWidth)draw();else sheet.addEventListener('load',draw,{once:true});
  return c;
}
function renderComboShelf(){
  const shelf=$('comboShelf');
  if(!shelf)return;

  /* Nothing saved, nothing shown: the room is the stage's. */
  shelf.parentElement.hidden=!comboFavorites.length;
  const currentSignature=currentComboSignature();

  shelf.replaceChildren(...comboFavorites.map(fav=>{
    const skin=skins.find(s=>s.id===fav.skinId);
    const active=fav.signature===currentSignature;

    /* One tile: the look as it was saved, and a quiet cross in its corner. */
    const card=make('article','combo-saved-card'+(active?' current':''));

    const select=make('button','combo-saved-select');
    select.setAttribute('aria-pressed',String(active));
    select.setAttribute('aria-label',`Wear ${fav.name}`);
    select.title=fav.name;
    select.append(makeDyedThumb(skin,{clothing:resolveComboDye(fav.clothing),accessory:resolveComboDye(fav.accessory)},44));
    select.onclick=()=>applyComboFavorite(fav);

    const remove=make('button','combo-delete','×');
    remove.title=`Delete ${fav.name}`;
    remove.setAttribute('aria-label',remove.title);
    remove.onclick=()=>removeComboFavorite(fav.id);

    card.append(select,remove);
    return card;
  }));
}
/* ---------------- the look: kept, and in the address ---------------- */

/* Only the Skin Viewer's own page keeps its look; a stage borrowed by another page does not write over it. */
const ownPage=!options.stageOnly;
const LOOK_KEY='skinViewerLookV1';
function dyeNamed(target,name){return name?dyes.find(d=>d.target===target&&d.id===name)||null:null}
function activeCharacter(){try{return window.Roster?.store().active()||null}catch{return null}}
/* Which character the kept look was made beside, and what it wore: another one, or a new skin on it, starts the page afresh. */
function characterMark(){const one=activeCharacter();return one?[one.id,one.klass,one.skin].join('|'):''}
let wornBeside='';
function lookNamed(names){
  const look={skin:skins.find(s=>s.id===names.skin)||null,clothing:dyeNamed('clothing',names.clothing),accessory:dyeNamed('accessory',names.accessory)};
  return look.skin||look.clothing||look.accessory?look:null;
}
function lookFromAddress(){
  const hash=location.hash.replace(/^#\/?/,''),at=hash.indexOf('?');
  return ownPage&&at>0&&hash.slice(0,at)==='skins'?lookNamed(Object.fromEntries(new URLSearchParams(hash.slice(at+1)))):null;
}
function lookOfCharacter(){
  const one=activeCharacter(),mine=one?.klass?offered.filter(s=>s.className===one.klass):[];
  const skin=mine.find(s=>s.id===one.skin)||mine.find(s=>s.id===`Classic ${one.klass}`)||mine[0];
  return skin?{skin,clothing:null,accessory:null}:null;
}
function startingLook(){
  let kept=null;
  if(ownPage)try{kept=JSON.parse(storageGet(LOOK_KEY)||'null')}catch{}
  const look=kept&&typeof kept==='object'?lookNamed(kept):null;
  const beside=look&&kept.who===characterMark()?look:null,asked=[lookFromAddress(),beside,ownPage&&lookOfCharacter(),look].filter(Boolean);
  /* An address can name a dye alone, and a kept skin can be gone: somebody still has to wear it. */
  const skin=asked.find(one=>one.skin)?.skin||offered.find(s=>s.id==='Classic Wizard')||offered[0];
  return{clothing:null,accessory:null,...asked[0],skin};
}
function wearLook(look,show=true){
  S.dyes.clothing=look.clothing;S.dyes.accessory=look.accessory;
  select(look.skin||S.skin);
  renderDyePanel();
  if(show)showInList();
}
function isWorn(look){return(look.skin||S.skin)===S.skin&&look.clothing===S.dyes.clothing&&look.accessory===S.dyes.accessory}
function remember(){
  if(!ownPage||!S.skin)return;
  const names=Object.entries({skin:S.skin.id,clothing:S.dyes.clothing?.id,accessory:S.dyes.accessory?.id}).filter(([,name])=>name);
  wornBeside=characterMark();
  storageSet(LOOK_KEY,JSON.stringify({...Object.fromEntries(names),who:wornBeside}));
  const hash=`#skins?${new URLSearchParams(names)}`;
  if(document.body.dataset.page==='skins'&&location.hash!==hash)history.replaceState(history.state,'',hash);
}
/* Everything that says what is worn, after any part of it changed. */
function lookChanged(){
  scheduleSelectedIndexPanel();
  renderWays();
  renderComboShelf();
  /* The tick was for the look before this one. */
  gaveTo='';renderCharacterButton();
  remember();
}

/* Brings the chosen skin into view in the list, when the list holds it. */
function showInList(){
  const box=$('skins'),state=catalogueWindows.get(box),at=state?.items.indexOf(S.skin)??-1;
  if(at<0||!state.ready)return;
  const top=Math.floor(at/state.columns)*state.rowStep;
  if(top<box.scrollTop||top+state.rowStep>box.scrollTop+state.viewportHeight)box.scrollTop=Math.max(0,top-state.rowStep);
  state.at=at;
  renderCatalogueWindowNow(box,state);
}

/* On a phone one of the two lists is on show at a time. */
function showList(which){
  viewerMain.dataset.list=which;
  for(const b of root.querySelectorAll('[data-list-tab]')){
    const on=b.dataset.listTab===which;
    b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));
  }
}
for(const b of root.querySelectorAll('[data-list-tab]'))b.onclick=()=>showList(b.dataset.listTab);
showList('skins');

/* ---------------- where the skin comes from ---------------- */
/*
 * Read once the page stands: the set whose four pieces dress you as the skin,
 * the client's own line on it, and what RealmEye lists for the item that
 * unlocks it (tools/generate-skins.js). Until it is here, or if it never
 * comes, the row still leads to the unlock item and the set.
 */
let skinWays=null;
if(ownPage)fetch('assets/skins/generated/ways.json').then(r=>r.ok?r.json():null).then(read=>{skinWays=read;if(read)renderWays()}).catch(()=>{});
const recordName=id=>String(id).replace(/^[a-z-]+:/,'').replace(/#.*$/,'');
function wayChip(said,art,id,name){
  const chip=make(id?'button':'span','way');
  if(art)chip.append(indexThumb(art));
  chip.append(make('span','way-said',said));
  if(id)openInIndex(chip,id,name||recordName(id));
  /* Two lines hold about this much; the rest is read by pointing at it. */
  if(said.length>60)chip.title=chip.title?`${said}\n${chip.title}`:said;
  return chip;
}
function renderWays(){
  const box=$('skinWays'),skin=S.skin;
  if(!box||!skin||!ownPage)return;
  const had=skinWays?.skins[skin.indexId],chips=[];
  for(const id of skin.sets){
    const set=make('span','way way-set'),pieces=skinWays?.sets[id]||[];
    for(const [piece,art] of pieces.slice(0,4)){
      const b=openInIndex(make('button','way-piece'),piece,recordName(piece));
      b.setAttribute('aria-label',b.title);b.append(indexThumb(art));set.append(b);
    }
    const name=openInIndex(make('button','way-said'),id,recordName(id));
    name.append(make('b','',recordName(id)),make('small','',pieces.length>4?`${pieces.length} pieces to wear it with`:pieces.length>1?'wear the full set':'worn by this piece'));
    set.append(name);chips.push(set);
  }
  for(const at of had?.ways||[]){const [said,,id,art]=skinWays.ways[at];chips.push(wayChip(said,art,id))}
  if(had?.trades)chips.push(make('span','way way-trades','Tradable'));
  for(const id of skin.unlockers.slice(0,1)){
    const chip=wayChip(chips.length?'Unlock item':recordName(id),null,id);
    chip.prepend(makeSpriteThumb(skin,36));
    if(!chips.length)chip.append(make('small','','unlock item'));
    chips.push(chip);
  }
  if((had?.ways||[]).some(at=>!skinWays.ways[at][1])&&skin.className){
    const from=make('a','way way-from',skinWays.community);
    from.href=`https://www.realmeye.com/wiki/${skin.className.toLowerCase()}-skins`;from.target='_blank';from.rel='noopener noreferrer';
    chips.push(from);
  }
  if(!chips.length)chips.push(make('span','way-none','No source known'));
  box.replaceChildren(make('span','ways-head','From'),...chips);
  box.scrollLeft=0;
}

/* A row longer than its place goes sideways under a plain wheel too. */
for(const id of['skinWays','comboShelf'])$(id).addEventListener('wheel',event=>{
  const box=event.currentTarget;
  if(!event.deltaY||box.scrollWidth<=box.clientWidth)return;
  event.preventDefault();box.scrollLeft+=event.deltaY;
},{passive:false});

/* ---------------- a character in this skin ---------------- */

const characterButton=make('button','give-look');
characterButton.setAttribute('aria-haspopup','menu');
if(ownPage&&window.Roster){
  root.querySelector('.look-actions').append(characterButton);
  characterButton.onclick=()=>$('giveMenu')?closeGiveMenu():openGiveMenu();
  window.Roster.store().subscribe(()=>renderCharacterButton());
}
let gaveTo='',gaveTimer=0;
function renderCharacterButton(){
  if(!ownPage||!window.Roster)return;
  closeGiveMenu();
  const wearers=S.skin?.className?window.Roster.store().list().filter(one=>one.klass===S.skin.className&&one.skin===S.skin.id):[];
  characterButton.disabled=!S.skin?.className||Boolean(S.skin.hidden);
  characterButton.title=characterButton.disabled?'No class wears this one':gaveTo&&`${gaveTo} wears it now`;
  characterButton.classList.toggle('is-given',Boolean(gaveTo));
  if(!gaveTo)characterButton.style.width='';
  characterButton.replaceChildren(make('span','',gaveTo?`✓ ${gaveTo}`:'Give to a character'));
  if(wearers.length&&!gaveTo)characterButton.append(make('small','',`worn by ${wearers.length}`));
}
function giveLook(act){
  /* The tick and a name of any length take the room the button already has. */
  const wide=characterButton.offsetWidth,one=act();
  if(!one)return;
  /* The Characters page draws the picture it goes by everywhere else. */
  window.CharactersPage?.fillArt?.().catch(()=>{});
  clearTimeout(gaveTimer);
  gaveTo=one.name;gaveTimer=setTimeout(()=>{gaveTo='';renderCharacterButton()},2600);
  renderCharacterButton();remember();
  characterButton.style.width=`${wide}px`;
  characterButton.focus();
}
function closeGiveMenu(){$('giveMenu')?.remove();characterButton.setAttribute('aria-expanded','false')}
function openGiveMenu(){
  clearTimeout(gaveTimer);gaveTo='';renderCharacterButton();
  const store=window.Roster.store(),skin=S.skin,mine=store.list().filter(one=>one.klass===skin.className);
  const menu=make('div','give-menu');menu.id='giveMenu';menu.setAttribute('role','menu');
  const row=(art,name,said,act)=>{
    const b=make('button','give-row');b.setAttribute('role','menuitem');
    const copy=make('span','give-copy');copy.append(make('b','',name),make('small','',said));
    b.append(art,copy);
    if(act)b.onclick=()=>giveLook(act);else b.setAttribute('aria-disabled','true');
    return b;
  };
  for(const one of mine){
    const wears=one.skin===skin.id,look=skins.find(s=>s.id===one.skin&&s.className===one.klass);
    const face=make('span','give-face');
    face.append(look?makeSpriteThumb(look,36):makeClassThumb(classes.find(c=>c.name===one.klass),36));
    menu.append(row(face,one.name,wears?'wears it':one.skin||'its class’s own look',wears?null:()=>store.update(one.id,{skin:skin.id,art:{hero:null,pet:one.art?.pet||null}})));
  }
  const face=make('span','give-face');face.append(makeSpriteThumb(skin,36));
  menu.append(row(face,`New ${skin.className}`,'in this skin',()=>store.add({klass:skin.className,skin:skin.id})));
  characterButton.after(menu);characterButton.setAttribute('aria-expanded','true');
  menu.querySelector('.give-row').focus();
  menu.addEventListener('keydown',event=>{
    if(event.key==='Escape'||event.key==='Tab'){event.stopPropagation();closeGiveMenu();characterButton.focus();return}
    if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;
    event.preventDefault();event.stopPropagation();
    const all=[...menu.querySelectorAll('.give-row')],at=all.indexOf(root.activeElement);
    all[(at+(event.key==='ArrowDown'?1:-1)+all.length)%all.length].focus();
  });
}
/* Pressed anywhere else, the menu is done. */
window.addEventListener('pointerdown',event=>{if($('giveMenu')&&!event.composedPath().some(one=>one===characterButton||one.id==='giveMenu'))closeGiveMenu()});

/*
 * PERF_V4_WINDOWED_CATALOGUES
 *
 * Keep only the rows around the scroll viewport mounted.
 *
 * Unlike the previous progressive renderer, scrolling through all 1,475
 * skins does not eventually leave all 1,475 cards in the DOM. The scrollbar
 * keeps representing the whole catalogue through two lightweight grid
 * spacers while only visible rows plus an overscan remain real cards.
 *
 * Selection stays completely outside this system: mounted cards remain normal
 * buttons, and makeSkinCatalogueCard / makeDyeCatalogueCard continue to read
 * the current selected state when a row comes back into the window.
 */
const CATALOGUE_WINDOW_SAMPLE=96;
const CATALOGUE_WINDOW_OVERSCAN_ROWS=8;

const catalogueWindows=new WeakMap();
const catalogueWindowBoxes=new Set();

function catalogueWindowSpacer(rows,state){
  if(rows<=0)return null;

  const spacer=document.createElement('div');

  spacer.className='catalogue-window-spacer';
  spacer.setAttribute('aria-hidden','true');

  spacer.style.gridColumn='1 / -1';

  /*
   * A grid has no row-gap after its final row. Because this spacer represents
   * N omitted real rows, remove one gap from its own height; the grid supplies
   * the remaining gap between the spacer and the first/last mounted row.
   */
  spacer.style.height=
    Math.max(
      0,
      rows*state.rowStep-state.rowGap
    )+'px';

  spacer.style.pointerEvents='none';

  return spacer;
}

function measureCatalogueWindow(box,state){
  const cards=[
    ...box.children
  ].filter(node=>node.classList?.contains('card'));

  if(!cards.length){
    state.columns=1;
    state.rowGap=0;
    state.rowStep=72;
    return;
  }

  const style=getComputedStyle(box);
  const rowGap=Math.max(
    0,
    Number.parseFloat(style.rowGap)
      ||Number.parseFloat(style.gap)
      ||0
  );

  /*
   * Count the cards in the first real grid row. offsetTop reads layout here,
   * but this measurement happens with at most a small window mounted rather
   * than with the complete 1,475-card catalogue.
   */
  const firstTop=cards[0].offsetTop;

  let columns=1;

  while(
    columns<cards.length
    &&Math.abs(cards[columns].offsetTop-firstTop)<1
  ){
    columns++;
  }

  let rowStep=0;

  if(cards.length>columns){
    rowStep=
      cards[columns].offsetTop
      -firstTop;
  }

  if(!(rowStep>0)){
    rowStep=
      cards[0].offsetHeight
      +rowGap;
  }

  state.columns=Math.max(1,columns);
  state.rowGap=rowGap;
  state.rowStep=Math.max(1,rowStep);
}

function renderCatalogueWindowNow(box,state,force=false){
  if(
    !state.ready
    ||!state.items.length
  )return;

  const totalRows=Math.ceil(
    state.items.length/state.columns
  );

  const viewportHeight=Math.max(
    1,
    state.viewportHeight
      ||box.clientHeight
      ||1
  );

  const firstVisibleRow=Math.max(
    0,
    Math.min(
      totalRows-1,
      Math.floor(box.scrollTop/state.rowStep)
    )
  );

  const lastVisibleRow=Math.min(
    totalRows,
    Math.ceil(
      (box.scrollTop+viewportHeight)
      /state.rowStep
    )
  );

  /*
   * Do not rebuild the window for every single row of scrolling.
   * As long as the visible area remains comfortably inside the mounted
   * overscan, all existing DOM nodes stay exactly where they are.
   */
  const safe=Math.max(
    2,
    Math.floor(CATALOGUE_WINDOW_OVERSCAN_ROWS/2)
  );

  if(
    !force
    &&state.startRow>=0
    &&firstVisibleRow>=state.startRow+safe
    &&lastVisibleRow<=state.endRow-safe
  ){
    return;
  }

  const startRow=Math.max(
    0,
    firstVisibleRow-CATALOGUE_WINDOW_OVERSCAN_ROWS
  );

  const endRow=Math.min(
    totalRows,
    lastVisibleRow+CATALOGUE_WINDOW_OVERSCAN_ROWS
  );

  const startIndex=
    startRow*state.columns;

  const endIndex=Math.min(
    state.items.length,
    endRow*state.columns
  );

  if(
    !force
    &&startRow===state.startRow
    &&endRow===state.endRow
  )return;

  const oldScroll=box.scrollTop;
  const frag=document.createDocumentFragment();

  const before=catalogueWindowSpacer(
    startRow,
    state
  );

  if(before)frag.append(before);

  /* One card is the list's Tab stop: the one the keyboard is on, or the first in view. */
  const stop=state.at>=startIndex&&state.at<endIndex
    ?state.at
    :Math.min(endIndex-1,firstVisibleRow*state.columns);

  for(let i=startIndex;i<endIndex;i++){
    const card=state.makeCard(state.items[i],i);
    card.dataset.at=i;
    card.tabIndex=i===stop?0:-1;
    frag.append(card);
  }

  const after=catalogueWindowSpacer(
    totalRows-endRow,
    state
  );

  if(after)frag.append(after);

  box.replaceChildren(frag);

  /*
   * Browser scroll anchoring would otherwise try to compensate for us
   * replacing omitted rows with the exact-height spacer.
   */
  box.scrollTop=oldScroll;

  state.startRow=startRow;
  state.endRow=endRow;

  box.dataset.rendered=
    `${startIndex}-${endIndex}`;

  box.dataset.total=
    String(state.items.length);
}

function scheduleCatalogueWindow(box){
  const state=catalogueWindows.get(box);

  if(
    !state
    ||!state.ready
    ||state.scrollFrame
  )return;

  state.scrollFrame=requestAnimationFrame(()=>{
    state.scrollFrame=0;
    renderCatalogueWindowNow(box,state);
  });
}

function refreshCatalogueWindow(box){
  const state=catalogueWindows.get(box);

  if(
    !state
    ||!state.ready
    ||!state.items.length
  )return;

  const oldColumns=Math.max(1,state.columns);
  const oldStep=Math.max(1,state.rowStep);

  /*
   * Preserve roughly the same first visible item if a draggable side panel
   * changes the number of grid columns.
   */
  const anchorIndex=
    Math.floor(box.scrollTop/oldStep)
    *oldColumns;

  const insideRow=
    box.scrollTop%oldStep;

  measureCatalogueWindow(box,state);

  box.scrollTop=
    Math.floor(anchorIndex/state.columns)
    *state.rowStep
    +Math.min(
      insideRow,
      Math.max(0,state.rowStep-1)
    );

  state.startRow=-1;
  state.endRow=-1;
  state.needsMeasure=false;

  renderCatalogueWindowNow(
    box,
    state,
    true
  );
}

function scheduleCatalogueRefresh(box){
  const state=catalogueWindows.get(box);

  if(
    !state
    ||!state.ready
    ||state.measureFrame
  )return;

  state.measureFrame=requestAnimationFrame(()=>{
    state.measureFrame=0;

    if(panelResizeActive){
      state.needsMeasure=true;
      return;
    }

    refreshCatalogueWindow(box);
  });
}

function catalogueWindowState(box){
  let state=catalogueWindows.get(box);

  if(state)return state;

  state={
    items:[],
    makeCard:null,

    columns:1,
    rowGap:0,
    rowStep:72,

    viewportHeight:0,
    lastWidth:0,

    startRow:-1,
    endRow:-1,

    scrollFrame:0,
    measureFrame:0,

    ready:false,
    needsMeasure:false,

    at:-1
  };

  catalogueWindows.set(box,state);
  catalogueWindowBoxes.add(box);

  box.style.overflowAnchor='none';

  box.addEventListener('focusin',event=>{
    const card=event.target.closest('.card');
    if(card)state.at=Number(card.dataset.at);
  });
  box.addEventListener('keydown',event=>{
    const card=event.target.closest('.card');
    if(!card)return;
    const at=Number(card.dataset.at),page=Math.max(1,Math.floor(state.viewportHeight/state.rowStep))*state.columns;
    const to={
      ArrowLeft:at-1,ArrowRight:at+1,ArrowUp:at-state.columns,ArrowDown:at+state.columns,
      PageUp:at-page,PageDown:at+page,Home:0,End:state.items.length-1
    }[event.key];
    if(to===undefined)return;
    /* An arrow pressed here moves along the list, not the character on the stage. */
    event.preventDefault();event.stopPropagation();
    if(to>=0&&to<state.items.length||event.key.startsWith('Page'))focusCatalogueCard(box,state,to);
  });

  box.addEventListener(
    'scroll',
    ()=>{
      scheduleCatalogueWindow(box);
    },
    {passive:true}
  );

  if(typeof ResizeObserver==='function'){
    new ResizeObserver(entries=>{
      const rect=entries?.[0]?.contentRect;

      /* An empty box is the page being hidden, not a new size: measuring then counts every card as a row. */
      if(!rect||!rect.width||!rect.height)return;

      state.viewportHeight=rect.height;

      const changedWidth=
        !state.lastWidth
        ||Math.abs(rect.width-state.lastWidth)>=1;

      state.lastWidth=rect.width;

      if(!changedWidth)return;

      if(panelResizeActive){
        state.needsMeasure=true;
        return;
      }

      scheduleCatalogueRefresh(box);
    }).observe(box);
  }

  return state;
}

/* Brings a card into view, mounted, and puts the keyboard on it. */
function focusCatalogueCard(box,state,to){
  state.at=Math.max(0,Math.min(state.items.length-1,to));
  const top=Math.floor(state.at/state.columns)*state.rowStep,bottom=top+state.rowStep;
  if(top<box.scrollTop)box.scrollTop=top;
  else if(bottom>box.scrollTop+state.viewportHeight)box.scrollTop=bottom-state.viewportHeight;
  renderCatalogueWindowNow(box,state);
  for(const card of box.querySelectorAll('.card[tabindex="0"]'))card.tabIndex=-1;
  const card=box.querySelector(`.card[data-at="${state.at}"]`);
  if(card){card.tabIndex=0;card.focus({preventScroll:true})}
}

function refreshCatalogueWindows(){
  for(const box of catalogueWindowBoxes){
    const state=catalogueWindows.get(box);

    if(!state?.ready)continue;

    scheduleCatalogueRefresh(box);
  }
}

function renderCatalogueWindow(box,items,makeCard){
  const state=catalogueWindowState(box);

  state.items=items;
  state.makeCard=makeCard;
  state.at=-1;

  state.ready=false;
  state.startRow=-1;
  state.endRow=-1;

  if(state.scrollFrame){
    cancelAnimationFrame(state.scrollFrame);
    state.scrollFrame=0;
  }

  box.scrollTop=0;
  box.replaceChildren();

  if(!items.length){
    state.ready=true;
    box.dataset.rendered='0-0';
    box.dataset.total='0';
    return;
  }

  /*
   * Mount a small sample first solely to measure the real CSS grid geometry.
   * No guessed card dimensions are used.
   */
  const sampleEnd=Math.min(
    items.length,
    CATALOGUE_WINDOW_SAMPLE
  );

  const sample=document.createDocumentFragment();

  for(let i=0;i<sampleEnd;i++){
    sample.append(
      makeCard(items[i],i)
    );
  }

  box.append(sample);

  state.viewportHeight=
    state.viewportHeight
    ||box.clientHeight;

  measureCatalogueWindow(box,state);

  state.ready=true;

  renderCatalogueWindowNow(
    box,
    state,
    true
  );
}

function makeSkinCatalogueCard(s){
  const b=document.createElement('button');
  b.type='button';
  b.className='skin card'+(s===S.skin?' chosen':'');
  b.dataset.skinId=s.id;
  b.title=s.id;
  b.setAttribute('aria-pressed',String(s===S.skin));

  b.append(makeSpriteThumb(s,52));

  const text=document.createElement('span');
  text.className='card-copy';

  const name=document.createElement('b');
  name.textContent=s.id;

  const meta=document.createElement('small');
  meta.textContent=[s.className||'No class',s.family==='Other'?null:s.family].filter(Boolean).join(' · ');

  text.append(name,meta);
  b.append(text);

  b.onclick=()=>select(s);

  return b;
}

function syncSkinCatalogueSelection(){
  const selected=S.skin?.id||'';

  for(const card of root.querySelectorAll('#skins .skin.card')){
    const on=card.dataset.skinId===selected;
    card.classList.toggle('chosen',on);
    card.setAttribute('aria-pressed',String(on));
  }
}

/* A list with nothing in it says so, with the way back. */
function emptyList(said,way,back){
  const note=make('p','list-empty',said),button=make('button','',way);
  button.onclick=back;
  note.append(button);
  return note;
}

function renderBrowseCatalogueUI(){
  const list=visibleSkins();

  $('count').textContent=
    `${list.length} ${S.className?S.className+' ':''}skin${list.length===1?'':'s'}`;

  renderCatalogueWindow(
    $('skins'),
    list,
    makeSkinCatalogueCard
  );

  /* What was typed may be under another class or family: that is one press away. */
  const elsewhere=list.length?0:offered.filter(skinSearch($('search').value)).length;
  if(!list.length)$('skins').append(emptyList(elsewhere?'Not in this class and family.':'No skin by that name.',elsewhere?`Show ${elsewhere} elsewhere`:'Show every skin',()=>{
    if(!elsewhere)$('search').value='';
    setSkinFilter({className:'',family:''});
    $('search').focus();
  }));
}

function renderCatalogueUI(){
  return renderBrowseCatalogueUI();
}

function setDyeTarget(target){
  if(S.dyeTarget!==target){
    S.dyeTarget=target;
    S.dyeCategory='all';
    renderDyePanel();
    scheduleSelectedIndexPanel();
  }
  showList('dyes');
}
function selectedDyeSlot(target){
  const d=S.dyes[target],on=S.dyeTarget===target,b=document.createElement('button');
  b.type='button';
  b.className='dye-target-tab'+(on?' active':'');
  b.dataset.target=target;
  b.setAttribute('aria-pressed',String(on));

  const title=document.createElement('strong');
  title.textContent=target==='clothing'?'Clothing':'Accessory';

  const name=document.createElement('small');
  name.textContent=d?dyeName(d):'None';

  b.append(title,name);
  b.onclick=()=>setDyeTarget(target);
  return b;
}
/* Puts a dye on, or takes one off: the one way the two slots change. */
function wearDye(target,dye){
  S.dyes[target]=dye;
  renderDyeSlots();
  if(S.dyeTarget===target)syncDyeCatalogueSelection(target);
  lookChanged();
}
function categoryRows(){
  const target=S.dyeTarget;

  return[
    ['all','All',filterDyes(dyes,target,'','all').length],
    ['colors','Colors',filterDyes(dyes,target,'','colors').length],
    ['textiles','Textiles',filterDyes(dyes,target,'','textiles').length],
    ['animated','Animated',filterDyes(dyes,target,'','animated').length]
  ];
}

function renderDyeCategories(){
  redraw($('dyeCategories'),categoryRows().map(([key,label,count])=>{
    const on=S.dyeCategory===key,button=make('button','filter-chip'+(on?' chosen':''),label);
    button.dataset.pick=key;
    button.setAttribute('aria-pressed',String(on));
    button.append(make('small','',String(count)));
    button.onclick=()=>{
      S.dyeCategory=on?'all':key;
      renderDyePanel();
    };
    return button;
  }));
}
function syncDyeCatalogueSelection(target=S.dyeTarget){
  const selected=S.dyes[target]?.id||'';

  for(const card of root.querySelectorAll('#dyeList .dye.card')){
    const on=card.dataset.dyeId===selected;
    card.classList.toggle('chosen',on);
    card.setAttribute('aria-pressed',String(on));
  }
}

function renderDyeSlots(){
  const slots=$('dyeSlots');

  const on=slots.contains(root.activeElement)?root.activeElement.dataset.target:null;
  slots.replaceChildren(
    selectedDyeSlot('clothing'),
    selectedDyeSlot('accessory')
  );
  if(on)slots.querySelector(`[data-target="${on}"]`).focus();

  /* There is something to clear whenever the slot these dyes go on holds one. */
  $('clearDye').disabled=!S.dyes[S.dyeTarget];
}

function makeDyeCatalogueCard(d,target){
  const b=document.createElement('button');
  b.type='button';
  b.className=
    'dye card'
    +(S.dyes[target]===d?' chosen':'');

  b.dataset.dyeId=d.id;
  b.title=d.id;
  b.setAttribute('aria-pressed',String(S.dyes[target]===d));

  b.append(makeDyeThumb(d,46));

  const text=document.createElement('span');
  text.className='card-copy';

  const name=document.createElement('b');
  name.textContent=dyeName(d);

  const meta=document.createElement('small');
  meta.textContent=d.animation
    ?`Animated · ${d.animation.type}`
    :d.kind==='textile'
      ?'Textile'
      :'Color';

  text.append(name,meta);
  b.append(text);
  /* The colour is already the swatch beside the dye's picture: no second dot in the corner. */

  b.onclick=()=>{
    S.dyes[target]=S.dyes[target]===d
      ?null
      :d;

    /*
     * Selection changes only the selected state and the two slot summaries.
     * The hundreds of dye cards stay exactly where they are.
     */
    renderDyeSlots();
    syncDyeCatalogueSelection(target);
    lookChanged();
  };

  return b;
}

function renderDyePanel(){
  renderDyeSlots();
  renderDyeCategories();

  const target=S.dyeTarget;

  const list=filterDyes(
    dyes,
    target,
    $('dyeSearch').value,
    S.dyeCategory
  );

  $('dyeCount').textContent=
    `${list.length} ${target==='clothing'?'clothing':'accessory'} dyes`;

  renderCatalogueWindow(
    $('dyeList'),
    list,
    dye=>makeDyeCatalogueCard(dye,target)
  );

  if(!list.length)$('dyeList').append(emptyList('No dye by that name.','Show every dye',()=>{
    $('dyeSearch').value='';
    S.dyeCategory='all';
    renderDyePanel();
    $('dyeSearch').focus();
  }));
}
function renderFrameState(){const f=current();$('missing').hidden=!!f?.spriteAvailable}
function point(e){
  /*
   * Pointer events already give coordinates relative to the canvas target.
   * During a separator drag ResizeObserver also gives us the live CSS size,
   * so no getBoundingClientRect() / forced layout is necessary here.
   */
  const cssWide=Math.max(
    1,
    pendingStageSize?.width
      ||canvas.width
      ||1
  );

  const cssTall=Math.max(
    1,
    pendingStageSize?.height
      ||canvas.height
      ||1
  );

  return{
    x:e.offsetX*canvas.width/cssWide,
    y:e.offsetY*canvas.height/cssTall
  };
}
/* Whoever has walked or shot needs telling no longer. */
function learnt(){root.querySelector('.sandbox-help').classList.add('is-learnt')}
function rememberPointer(e){const p=point(e);S.pointer=p;return p}
function movementDirection(){let x=0,y=0;if(S.keys.has('ArrowLeft')||S.keys.has('KeyA'))x--;if(S.keys.has('ArrowRight')||S.keys.has('KeyD'))x++;if(S.keys.has('ArrowUp')||S.keys.has('KeyW'))y--;if(S.keys.has('ArrowDown')||S.keys.has('KeyS'))y++;if(x)return{raw:FACE_SIDE,left:x<0};if(y)return{raw:y<0?FACE_AWAY:FACE_YOU,left:false};return null}
function applyFacing(d){if(!d)return false;const left=d.raw===FACE_SIDE?!!d.left:false,changed=d.raw!==S.facingRaw||left!==S.left;S.facingRaw=d.raw;S.left=left;return changed}
function applyMovementFacing(){return applyFacing(movementDirection())}
function aimAttackPoint(p){S.pointer=p;const target=directionFromPointer(p.x,p.y,S.world.x,S.world.y),changed=applyFacing(target);if(!S.shooting||!changed)return;const q=sequence(2,S.facingRaw,S.seq?.set??0);if(q?.actionRaw===2&&q!==S.seq){const i=S.index;S.seq=q;S.index=i%Math.max(1,q.frames.length);renderFrameState()}}
function attack(e){if(e.button!==undefined&&e.button!==0)return;const now=performance.now(),p=rememberPointer(e);applyFacing(directionFromPointer(p.x,p.y,S.world.x,S.world.y));const q=sequence(2,S.facingRaw,S.seq?.set??0);if(!q||q.actionRaw!==2)return;learnt();S.shooting=true;S.attackStart=now;S.attackUntil=Infinity;S.nextShotAt=now;S.facingRaw=q.directionRaw;S.left=q.directionRaw===FACE_SIDE?(p.x<S.world.x):false;S.seq=q;S.index=0;S.last=now;renderFrameState();if(e.pointerId!==undefined)canvas.setPointerCapture?.(e.pointerId)}
function releaseAttack(e){if(!S.shooting)return;const now=performance.now(),period=attackPeriod(S.seq),elapsed=Math.max(0,now-S.attackStart);S.shooting=false;S.attackUntil=S.attackStart+(Math.floor(elapsed/period)+1)*period;if(e?.pointerId!==undefined&&canvas.hasPointerCapture?.(e.pointerId))canvas.releasePointerCapture(e.pointerId)}
function advance(){if(!S.seq?.frames.length)return;S.index=playback.nextIndex(S.seq,S.index)}
function updateMovement(dt){let x=0,y=0;if(S.keys.has('ArrowLeft')||S.keys.has('KeyA'))x--;if(S.keys.has('ArrowRight')||S.keys.has('KeyD'))x++;if(S.keys.has('ArrowUp')||S.keys.has('KeyW'))y--;if(S.keys.has('ArrowDown')||S.keys.has('KeyS'))y++;if(!x&&!y)return;if(x&&y){x*=Math.SQRT1_2;y*=Math.SQRT1_2}const speed=6,a=S.playArea,b=realmAtlas.bounds||{},minX=(a?.x0??b.minX??-Infinity)+1,maxX=(a?.x1??b.maxX??Infinity)-1,minY=(a?.y0??b.minY??-Infinity)+1,maxY=(a?.y1??b.maxY??Infinity)-1;S.player.x=Math.max(minX,Math.min(maxX,S.player.x+x*speed*dt));S.player.y=Math.max(minY,Math.min(maxY,S.player.y+y*speed*dt));S.mapDirty=true;syncRenderScale()}
/* A key typed into any field of the page - the Feedback box, a search - is that field's, not the viewer's: look at where the key was pressed, not only inside this shadow root. */
function typingInto(e){const at=(e.composedPath&&e.composedPath()[0])||e.target;return Boolean(at&&(/^(INPUT|SELECT|TEXTAREA)$/.test(at.tagName||'')||at.isContentEditable))}
function setKey(e,down){if(!active||host.closest('[hidden]'))return;/* A key let go inside a text field is still let go: without this the character walks on until the window loses focus. */if(!down&&typingInto(e)){if(S.keys.delete(e.code)&&!S.attackUntil){applyMovementFacing();syncActivity(performance.now(),true)}return}if(typingInto(e)||/^(INPUT|SELECT|TEXTAREA)$/.test(root.activeElement?.tagName||''))return;const moving=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyW','KeyA','KeyS','KeyD'];if(!moving.includes(e.code))return;if(down&&e.repeat){e.preventDefault();return}if(down){S.keys.add(e.code);learnt()}else S.keys.delete(e.code);if(!S.attackUntil){applyMovementFacing();syncActivity(performance.now(),true)}e.preventDefault()}
/* How near the camera may come: a tile as wide as twelve of the client's pixels each way. */
const MAX_SCALE=realmAtlas.px*12;
function zoomTo(scale){S.zoomed=true;S.camera.scale=Math.max(minRealmScale(),Math.min(MAX_SCALE,scale));syncRenderScale();S.mapDirty=true;renderZoom()}
function zoomWheel(e){e.preventDefault();zoomTo(S.camera.scale*Math.exp(-e.deltaY*.0015))}

/*
 * The stage is as big as the room it is given.
 *
 * All three canvases were 640 by 420 whatever the window was, stretched to
 * whatever width the middle column happened to be - so half a wide screen
 * went to blur, and a narrow one drew more pixels than it could show. The
 * world's geometry is all derived from worldBg's size at the moment it is
 * asked, so resizing the three and telling it to redraw is enough.
 *
 * Resizing a canvas resets its 2D context, which is why the smoothing flag is
 * set again here rather than once at the start.
 */
/*
 * How close the camera sits by default: near enough that the character is
 * what the page is about. Written as a share of the stage rather than a
 * number of pixels per tile, so a big window shows the same amount of ground
 * as a small one and draws it larger; and never under six screen pixels to
 * one of the client's, so a low stage still shows a face.
 */
const STAGE_TILES=8;
function defaultScale(){
  /* In whole pixels of the client's art, so every one of them comes out the same size. */
  const px=realmAtlas.px,near=Math.min(MAX_SCALE,Math.min(worldBg.height||420,(worldBg.width||640)*.9)/STAGE_TILES);
  return Math.max(minRealmScale(),Math.max(6,Math.round(near/px))*px);
}

function fitStage(){
  const box=$('stageBody');
  if(!box)return;
  const r=pendingStageSize||box.getBoundingClientRect();
  pendingStageSize=null;

  const wide=Math.max(200,Math.round(r.width)),tall=Math.max(160,Math.round(r.height));
  if(worldBg.width===wide&&worldBg.height===tall)return;
  /* However much ground was on screen, the same amount stays on screen. */
  const showing=worldBg.height&&S.camera.scale?worldBg.height/S.camera.scale:0;
  for(const one of [worldBg,canvas,fxCanvas]){one.width=wide;one.height=tall}
  bg.imageSmoothingEnabled=false;fx.imageSmoothingEnabled=false;
  if(!S.zoomed)S.camera.scale=defaultScale();
  else if(showing)S.camera.scale=tall/showing;
  S.camera.scale=Math.max(minRealmScale(),Math.min(MAX_SCALE,S.camera.scale));
  S.pointer.x=wide/2;S.pointer.y=tall/2;
  S.mapDirty=true;
  syncRenderScale();
  renderZoom();
  drawRealmWorld(performance.now(),true);
}
function renderZoom(){
  const out=$('zoomValue');
  if(out)out.textContent=`${RealmI18n.number(S.camera.scale/realmAtlas.px,{maximumFractionDigits:1})}×`;
}
let fitStageFrame=0;
function scheduleFitStage(){
  if(fitStageFrame)return;
  fitStageFrame=requestAnimationFrame(()=>{
    fitStageFrame=0;
    fitStage();
  });
}
const onStageResize=entries=>{
  const r=entries?.[0]?.contentRect;

  /* Hidden with the page: keep the size the stage had, not a fallback one. */
  if(r&&(!r.width||!r.height))return;

  if(r){
    pendingStageSize={
      width:r.width,
      height:r.height
    };
  }else{
    pendingStageSize=null;
  }


  /*
   * During a separator drag the browser already stretches the canvases
   * visually. Their real pixel size is synchronized once at the end.
   */
  if(!panelResizeActive){
    scheduleFitStage();
  }
};

if(typeof ResizeObserver==='function'){
  new ResizeObserver(onStageResize).observe($('stageBody'));
}else{
  window.addEventListener('resize',()=>{
    pendingStageSize=null;
    scheduleFitStage();
  });
}

/*
 * The page fills what the site's menu and its heading leave of the window.
 * Read off the page rather than counted: the menu has three shapes, and each
 * theme its own heading.
 */
function seat(){
  if(!host.offsetParent)return;
  let top=0;
  for(let at=host;at;at=at.offsetParent)top+=at.offsetTop;
  host.style.setProperty('--viewer-top',`${top}px`);
}
if(ownPage){
  seat();
  if(typeof ResizeObserver==='function'&&host.previousElementSibling)new ResizeObserver(seat).observe(host.previousElementSibling);
  window.addEventListener('resize',seat);
}

renderClassPicker();renderFamilies();loadBeachArea();wearLook(startingLook(),false);renderCatalogueUI();showInList();renderSandboxBar();root.querySelectorAll('[data-world-mode]').forEach(button=>button.onclick=()=>setWorldMode(button.dataset.worldMode));setWorldMode(S.worldMode,true);fitStage();
const attackSpeed=$('attackSpeed'),attackSpeedValue=$('attackSpeedValue');function renderAttackSpeed(){
  if(
    attackSpeed
    &&root.activeElement!==attackSpeed
  ){
    attackSpeed.value=String(
      S.attackSpeed
    );
  }

  if(attackSpeedValue){
    attackSpeedValue.textContent=
      attackSpeedLabel();
  }
}renderAttackSpeed();attackSpeed.oninput=()=>{S.attackSpeed=Math.max(.25,Math.min(4,Number(attackSpeed.value)||1));storageSet('skinViewerAttackSpeed',String(S.attackSpeed));const now=performance.now();if(S.shooting){S.attackStart=now;S.nextShotAt=now}renderAttackSpeed()};
$('search').oninput=()=>{renderCatalogueUI()};$('dyeSearch').oninput=renderDyePanel;$('clearDye').onclick=()=>wearDye(S.dyeTarget,null);
/* A press is one whole pixel of the client's art nearer or further. */
for(const[id,by,said]of[['zoomOut',-1,'Zoom out'],['zoomIn',1,'Zoom in']]){const b=$(id);b.title=said;b.setAttribute('aria-label',said);b.onclick=()=>zoomTo((Math.round(S.camera.scale/realmAtlas.px)+by)*realmAtlas.px)}
$('resetWorld').onclick=()=>{resetWorldMode();renderZoom()};
canvas.addEventListener('pointermove',e=>{const p=point(e);if(S.shooting)aimAttackPoint(p);else S.pointer=p});canvas.addEventListener('pointerdown',e=>{canvas.focus();attack(e)});canvas.addEventListener('pointerup',releaseAttack);canvas.addEventListener('pointercancel',releaseAttack);canvas.addEventListener('wheel',zoomWheel,{passive:false});canvas.addEventListener('contextmenu',e=>e.preventDefault());
window.addEventListener('keydown',e=>setKey(e,true));window.addEventListener('keyup',e=>setKey(e,false));window.addEventListener('blur',()=>{S.keys.clear();S.shooting=false;S.attackUntil=0;applyMovementFacing();syncActivity(performance.now(),true)});
function referenceBodyWidth(){const f=current();if(!f)return 8;const set=S.seq?.set??0,dir=S.seq?.directionRaw??S.facingRaw,pool=S.skin?.sequences||[];for(const actionRaw of[0,1]){const q=pool.find(q=>q.set===set&&q.actionRaw===actionRaw&&q.directionRaw===dir&&q.frames.some(f=>f.spriteAvailable));const widths=q?.frames.filter(f=>f.spriteAvailable&&f.rect?.w).map(f=>f.rect.w)||[];if(widths.length)return Math.min(...widths)}return Math.min(f.rect.w,f.rect.h)||f.rect.w||8}
function anchoredWorld(){const f=current();if(!f||S.seq?.actionRaw!==2)return S.world;const bodyWidth=referenceBodyWidth();if(f.rect.w<=bodyWidth)return S.world;return{...S.world,x:attackAnchorX(S.world.x,f.rect.w,bodyWidth,S.world.scale,S.left)}}
/*
 * The catalogue shares one texture between thousands of tiny canvases. Let
 * their first draws drain in bounded batches before mount() declares the page
 * ready; otherwise one image load fires thousands of draw handlers at once
 * exactly while the navigation cover is opening.
 */
await Promise.all(
  [...atlasImages.values()]
    .map(image=>atlasWork.get(image)?.ready)
    .filter(Boolean)
);

let previous=performance.now(),animationFrame=0;
function tick(now){
  animationFrame=0;
  if(!active)return;
  if(now>=previous&&now-previous<13){animationFrame=requestAnimationFrame(tick);return}   // about sixty a second, whatever the screen runs at
  const dt=Math.min(.05,(now-previous)/1000);
  previous=now;
  if(!host.closest('[hidden]')){
    updateMovement(dt);

    updateProjectiles(dt,now);
    drawRealmWorld(now);
    if(!S.shooting&&S.attackUntil&&now>=S.attackUntil){
      S.attackUntil=0;
      applyMovementFacing();
      syncActivity(now,true);
    }
    const attacking=S.seq?.actionRaw===2&&(S.shooting||(S.attackUntil&&now<S.attackUntil)),f=current();
    if(attacking)attackFrame(now);
    else if(f&&now-S.last>=FRAME_MS){advance();S.last=now}
    renderer.draw(current(),S.dyes,now,S.left,anchoredWorld());
    renderProjectiles();
  }
  animationFrame=requestAnimationFrame(tick);
}
function startLoop(){
  if(active&&!animationFrame){
    previous=performance.now();
    animationFrame=requestAnimationFrame(tick);
  }
}
startLoop();

function selectExactTarget(target){
  const resolved=resolveExactTarget(target,skins,dyes);
  if(!resolved)return false;
  if(resolved.kind==='skin'){
    select(resolved.item);
    showInList();
    return true;
  }
  if(resolved.kind==='dye'){
    S.dyeTarget=resolved.target;
    S.dyes[resolved.target]=resolved.item;
    renderDyePanel();lookChanged();
    return true;
  }
  return false;
}
function snapshot(){return{skin:S.skin?.id||null,clothing:S.dyes.clothing?.id||null,accessory:S.dyes.accessory?.id||null,dyeTarget:S.dyeTarget,favorites:comboFavorites.map(f=>({id:f.id,name:f.name,skinId:f.skinId,clothing:f.clothing,accessory:f.accessory}))}}
const api={
  select:selectExactTarget,
  getState:snapshot,
  setActive(value){
    const next=Boolean(value);
    if(next&&ownPage)seat();
    /* Back on the page: the address says what is worn, or what is worn follows the address. */
    if(next&&ownPage){
      const asked=lookFromAddress()||(characterMark()!==wornBeside&&lookOfCharacter());
      /* Worn already: the two lists stay where they were left. */
      if(asked&&!isWorn(asked))wearLook(asked);else remember();
    }
    if(next===active){
      if(active)startLoop();
      return active;
    }
    active=next;
    if(!active){
      S.keys.clear();
      S.shooting=false;
      S.attackUntil=0;
      if(animationFrame){cancelAnimationFrame(animationFrame);animationFrame=0}
    }else startLoop();
    return active;
  },
  root,
  host
};
window.dispatchEvent(new CustomEvent('skinviewerready',{detail:{api}}));
return api;
}

if(typeof window!=='undefined'){
  window.SkinViewer={mount,unmount,select:selectTarget,getState};
  const autoHost=document.getElementById('skinViewerRoot');
  if(autoHost&&!autoHost.closest('[hidden]'))mount(autoHost,{integrated:autoHost.dataset.integrated==='true'}).catch(error=>console.error('Skin Viewer failed to mount',error));
}
