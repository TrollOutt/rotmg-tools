// ------------------------------------------------------------------ state
// The keys are read by the letter printed on them: Z Q S D only where the browser speaks French.
const FRENCH_KEYS=typeof navigator==='object'&&/^fr\b/i.test(navigator.language||'');
const DEFAULTS={seed:'',spd:57,hp:1245,def:43,lvl:5,mode:0,hard:false,rspeed:0,chases:4,layout:FRENCH_KEYS?'azerty':'qwerty',ghost:1,
 hLose:false,loseAt:20,hDmg:false,dmgMult:1.5,hHits:false,maxHits:10,
 classId:'',swaps:{},consumableId:'',
 controls:typeof matchMedia==='function'&&matchMedia('(pointer:coarse)').matches?'touch':'keyboard'};
const SETTINGS=JSON.parse(JSON.stringify(DEFAULTS));
let RETURNING=false,selectionMessage='';
try{const raw=localStorage.getItem('rotmg:training:patience:settings:v3')||localStorage.getItem('rotmg:training:patience:settings:v2')||localStorage.getItem('rotmg:training:patience:settings:v1');RETURNING=!!raw;
 const sv=JSON.parse(raw||'{}');if(sv&&typeof sv==='object')for(const k of Object.keys(DEFAULTS))if(Object.hasOwn(sv,k))SETTINGS[k]=sv[k];
 if(sv&&!Object.hasOwn(sv,'swaps')){
  SETTINGS.swaps=sv.equipment||Object.fromEntries(['ability','armor','ring'].filter(h=>sv[h]?.id).map(h=>[h,sv[h].id]));
  if(sv.equipment||sv.armor||sv.ring||sv.nild)selectionMessage='Your equipment from an earlier version is now prepared swaps.';
 }
}catch(e){}
const MODES=['solo','group','rails'];
let scene='menu',g=null,zoom=1,lastResult=null;
const VW=[18.23*8,23.5*8,31*8],VH=[12.8*8,16.5*8,21.77*8];
const keys={},pressed={};
let pAnim=0,ghostAnim=[0,0,0],countdown=0;
const FIXED_LEVEL=5; // engine constant, no longer a player setting: in the engine it sets the interval and size of the tendril arrow salvos, so it stays at the historical default 5
const LIM={spd:[0,100,1],def:[0,100,1],hp:[5,2000,1],loseAt:[5,95,5],dmgMult:[.25,4,.25],maxHits:[1,99,1],chases:[3,6,1],mode:[0,2,1],rspeed:[0,2,1]};
function clampSettings(){SETTINGS.lvl=FIXED_LEVEL;for(const k in LIM){const [a,b,s]=LIM[k];let v=+SETTINGS[k];if(!isFinite(v))v=DEFAULTS[k];v=Math.round(v/s)*s;SETTINGS[k]=Math.round(Math.max(a,Math.min(b,v))*100)/100}
 if(!Object.hasOwn(KEYMAPS,SETTINGS.layout))SETTINGS.layout=DEFAULTS.layout;if(SETTINGS.controls!=='touch')SETTINGS.controls='keyboard';validateSelections()}
function save(){try{localStorage.setItem('rotmg:training:patience:settings:v3',JSON.stringify(SETTINGS))}catch(e){}}
// key map, by the letter printed on the key (event.key)
const KEYMAPS={
 azerty:{up:'z',left:'q',down:'s',right:'d',rotL:'a',rotR:'e',resetAll:'w',resetRot:'c',offset:'x',zoomIn:'p',zoomOut:'o'},
 qwerty:{up:'w',left:'a',down:'s',right:'d',rotL:'q',rotR:'e',resetAll:'z',resetRot:'c',offset:'x',zoomIn:'p',zoomOut:'o'}};
let KM=KEYMAPS[SETTINGS.layout]||KEYMAPS[DEFAULTS.layout];
function startGame(){clampSettings();save();KM=KEYMAPS[SETTINGS.layout];
 if(!chosenClass()){askClass();return false}
 const rawSeed=String(SETTINGS.seed ?? '').trim();
 const runSeed=rawSeed!=='' && /^\d+$/.test(rawSeed) && Number(rawSeed)<=4294967295 ? Number(rawSeed) : Math.floor(Math.random()*4294967295);
 g=new Game(runSeed,{hp:SETTINGS.hp,def:SETTINGS.def,spd:SETTINGS.spd,lvl:SETTINGS.lvl,hard:SETTINGS.hard,mode:MODES[SETTINGS.mode],rspeed:SETTINGS.rspeed,chases:SETTINGS.chases,...selectionOptions(),
  loseAt:SETTINGS.hLose?SETTINGS.loseAt/100:0,dmgMult:SETTINGS.hDmg?SETTINGS.dmgMult:1,maxHits:SETTINGS.hHits?SETTINGS.maxHits:0});
 g.seed=runSeed;const pause=document.getElementById('gameMenu');pause.hidden=false;pause.textContent='Pause';
 for(const k in keys)keys[k]=false;for(const k in pressed)pressed[k]=false;
 scene='arena';openDrawer('');document.body?.classList.add('in-run');document.body?.classList.toggle('touch-play',SETTINGS.controls==='touch');if(typeof sizeArena==='function')sizeArena();countdown=180;pAnim=0;ghostAnim=[0,0,0];zoom=1;acc=0;prevPx=null;prevPy=null;drawGameBack();beginRun();
 menuEl.hidden=true;cv.classList.remove('dim');cv.focus()}
function showMenu(){
 document.getElementById('gameMenu').hidden=true;
 scene='menu';document.body?.classList.remove('in-run','touch-play');sizeArena();paused=false;ovEl.hidden=true;menuEl.hidden=false;cv.classList.add('dim');for(const k in keys)keys[k]=false;refreshMenu();fitMenu();$('#start').focus({preventScroll:true})}
function mousePos(e){const r=cv.getBoundingClientRect();return[(e.clientX-r.left)*GW/r.width,(e.clientY-r.top)*GH/r.height]}
cv.addEventListener('mousedown',()=>{cv.focus()});
// ------------------------------------------------------------------ the lobby: you, the fight, the King, all on one screen
const menuEl=document.getElementById('menu');
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const fmt={loseAt:v=>v+'%',dmgMult:v=>'×'+v,maxHits:v=>v};
function setRange(r,key){const [a,b,s]=LIM[key];r.min=a;r.max=b;r.step=s;r.value=SETTINGS[key];r.style.setProperty('--p',((SETTINGS[key]-a)/(b-a)*100)+'%')}
function cap(t){return '<kbd>'+(t.length===1?t.toUpperCase():t)+'</kbd>'}
// Writes a box only when what it says has changed, and keeps the keyboard on the choice it was on.
function put(el,html){if(el.said===html)return;el.said=html;
 const at=document.activeElement,kept=at&&el.contains(at)?at.dataset.id:undefined;el.innerHTML=html;
 if(kept!==undefined)$$('[data-id]',el).find(one=>one.dataset.id===kept)?.focus({preventScroll:true})}
// The attributes of one choice in a list where one is taken: Tab reaches the taken one, the arrows the others (radioKeys).
function choice(id,on,first){return 'type="button" role="radio" aria-checked="'+!!on+'" tabindex="'+(on||first?0:-1)+'" data-id="'+escapeText(id)+'"'}
// What one shot takes off the HP, by the engine's own rules (engine.js onHit): DEF only counts against red spikes, and
// a blue spike takes 1 more than its damage. volley: the blue arrows every tendril looses together stay at 45 on hard.
function hitDamage(o){const more=o.hard?20:0,m=o.dmgMult||1;
 return{blueArrow:(45+more)*m,volley:45*m,redArrow:(20+more)*m,blueSpike:(70+more)*m+1,redSpike:Math.max(100+more-o.def,(100+more)/10)*m}}
// The HP at which the handicap ends the run: a share of the maximum the fight starts with, the boost included.
const outAt=()=>SETTINGS.hLose?Math.round((SETTINGS.hp+(slotItem('boost')?.bonus||0))*SETTINGS.loseAt/100):0;
// How many blue spikes end the run: under 0 HP, or down to that.
const spikesToLose=(hp,out,spike)=>out?Math.max(1,Math.ceil((hp-out)/spike)):Math.floor(hp/spike)+1;
const HIT_WORDS=[['blueArrow','s_arrow_blue','arrow'],['redArrow','s_arrow_red','bleeds 3 s'],['blueSpike','s_spike_blue','spike'],['redSpike','s_spike_red','curses 3 s']];
const tilesPerSecond=spd=>4+5.6*spd/75;
const STAT_PRESETS=[{hp:800,def:40,spd:60},{hp:1245,def:43,spd:57}];
const statsAre=o=>['hp','def','spd'].every(k=>SETTINGS[k]===o[k]);
const statLine=o=>['spd','hp','def'].map(k=>k.toUpperCase()+' '+o[k]).join(' · ');
function classCaps(){const c=chosenClass(),at=k=>c?.stats[k+'Top'];return c&&['hp','def','spd'].every(k=>Number.isFinite(at(k)))?{hp:at('hp'),def:at('def'),spd:at('spd')}:null}
// The stats at one click: the character's own build, its class at its caps, the simulator's two.
function statChoices(){const one=whoCharacter(),caps=classCaps();
 return[one&&one.stats?['Its build',{hp:one.stats.hp,def:one.stats.def,spd:one.stats.spd}]:null,caps?['Class caps',caps]:null,...STAT_PRESETS.map(o=>[o.hp+' HP',o])].filter(Boolean)}
function refreshMenu(){
 clampSettings();save();$('#classList').classList.remove('asked');
 const out=outAt(),mult=SETTINGS.hDmg?SETTINGS.dmgMult:1;
 const hurt=hitDamage({hard:SETTINGS.hard,def:SETTINGS.def,dmgMult:mult});
 const gives={spd:tilesPerSecond(SETTINGS.spd).toFixed(1)+' tiles/s',hp:'Out in '+spikesToLose(SETTINGS.hp,out,hurt.blueSpike)+' spikes',def:'Red spike '+Math.round(hurt.redSpike)};
 for(const el of $$('.stat')){const k=el.dataset.key,inp=$('.num input',el);if(document.activeElement!==inp)inp.value=SETTINGS[k];setRange($('input[type=range]',el),k);$('.gives',el).textContent=gives[k]}
 put($('#statChips'),statChoices().map(([name,o],i)=>'<button type="button" data-id="'+i+'" aria-pressed="'+statsAre(o)+'" title="'+statLine(o)+'">'+tint(name)+'</button>').join(''));
 for(const s of $$('.seg')){const key=s.dataset.set,cur=key==='hard'?(SETTINGS.hard?'1':'0'):String(SETTINGS[key]);
  for(const b of $$('button',s)){const on=b.dataset.v===cur;b.setAttribute('aria-checked',on);b.tabIndex=on?0:-1}}
 $('#fightTime').textContent=SETTINGS.chases*10+' s';
 put($('#hits'),HIT_WORDS.map(([key,art,word])=>'<span class="hit"><img src="'+ASSETS[art]+'" alt=""><b>'+(key==='blueArrow'&&SETTINGS.hard?Math.round(hurt.volley)+' / ':'')+Math.round(hurt[key])+'</b><small>'+word+'</small></span>').join(''));
 $('#ghost').checked=!!SETTINGS.ghost;
 // handicap
 const says={loseAt:'Out at '+out+' HP',dmgMult:'Blue spike '+Math.round(hurt.blueSpike)+' · red spike '+Math.round(hurt.redSpike),maxHits:'Out at the '+nth(SETTINGS.maxHits)+' hit'};
 for(const el of $$('.hc')){const on=!!SETTINGS[el.dataset.on],k=el.dataset.key,r=$('input[type=range]',el);
  el.classList.toggle('off',!on);$('.hc-head',el).setAttribute('aria-checked',on);$('.v',el).textContent=on?fmt[k](SETTINGS[k]):'Off';setRange(r,k);r.disabled=!on;put($('.sum',el),on?tint(says[k]):'')}
 const held=[SETTINGS.hLose?'Under '+SETTINGS.loseAt+'%':'',SETTINGS.hDmg?'×'+SETTINGS.dmgMult:'',SETTINGS.hHits?SETTINGS.maxHits+' hit'+(SETTINGS.maxHits>1?'s':''):''].filter(Boolean);
 put($('#handicapSlot'),'<span class="slot-art"><img src="'+ASSETS.s_spike_red+'" alt=""'+(held.length?'':' class="none"')+'></span><span class="slot-words"><small>Handicap</small><b>'+(held.join(' · ')||'None')+'</b></span>');
 // controls
 menuEl.classList.toggle('touch',SETTINGS.controls==='touch');
 const m=KEYMAPS[SETTINGS.layout];
 put($('#binds'),[[[m.up,m.left,m.down,m.right],'Move, or the arrow keys'],[[m.rotL,m.rotR],'Turn the camera'],[[m.resetRot],'Straighten it'],[[m.offset],'Look further ahead'],[[m.zoomOut,m.zoomIn],'Zoom out, in'],[['Space'],'Prepared ability'],[['R'],'Start over'],[['Esc'],'Pause']]
  .map(([ks,say])=>'<span>'+ks.map(cap).join('')+'</span><span>'+say+'</span>').join(''));
 refreshScores();refreshGear();
}
const nth=n=>n+(n%100>10&&n%100<14?'th':['th','st','nd','rd'][n%10]||'th');
// The best run of exactly this setup, and the run just played.
function refreshScores(){
 const b=loadBest(recordOptions()),last=lastResult,score=(word,big,small,more)=>'<span class="score"><small>'+word+'</small><b>'+big+'</b><span>'+tint(small)+'</span>'+(more||'')+'</span>';
 $('#bestNone').textContent=b||last?'':'Never tried yet';
 put($('#scores'),(b?score('Best',b.win?'Won':fmtS(b.frames),b.win?b.lost+' HP lost':'of '+fmtS(b.goal),'<button type="button" id="recClear" aria-label="Forget this best run" title="Forget this best run">✕</button>'):'')
  +(last?score('Last run',last.win?'Won':last.secs+' s',(last.win?last.hp+' HP left':last.lost==='hp'?'Under the HP limit':last.lost==='hits'?'Out of hits':'Died')+' · '+last.hits+' hit'+(last.hits===1?'':'s')):''));
}
// Started without a class: the classes light up and take the keyboard.
function askClass(){selectionMessage='Choose a class first.';refreshMenu();const list=$('#classList');void list.offsetWidth;list.classList.add('asked');$('[data-id]',list)?.focus()}
// ---- the lists that open over the lobby, one at a time
let drawer='';
function openDrawer(name,back=true){const had=drawer;if(!name&&!had)return;drawer=name;
 for(const b of $$('[data-drawer]'))b.setAttribute('aria-expanded',b.dataset.drawer===name);
 for(const p of $$('.pop'))p.hidden=p.dataset.pop!==name;
 if(name)$$('button,input',$('.pop[data-pop="'+name+'"]')).find(one=>one.tabIndex===0)?.focus({preventScroll:true});
 else if(back)$('[data-drawer="'+had+'"]')?.focus({preventScroll:true})}
// The arrow keys move along a list of choices and take the one they reach.
function radioKeys(e){const list=e.target.closest?.('[role=radiogroup]'),way={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[e.key];if(!list||!way||e.target.getAttribute('role')!=='radio')return;
 e.preventDefault();const all=$$('[role=radio]',list),next=all[(all.indexOf(e.target)+way+all.length)%all.length];next.focus();next.click()}
// Three columns side by side grow or shrink together to fill the window between the bar and the belt; narrower, the page scrolls.
function fitMenu(){if(typeof innerWidth!=='number'||menuEl.hidden)return;const box=$('#stage');box.style.zoom='1';box.style.maxWidth='';
 if(innerWidth<1100)return;
 const room=innerHeight-$('.training-top').offsetHeight-$('#belt').offsetHeight-$('.credit').offsetHeight;let fit=Math.min(1.45,innerWidth/1360);
 // Drawn larger, a column is narrower and its lists take more lines: two or three tries settle it.
 for(let i=0;i<4;i++){box.style.zoom=fit.toFixed(3);box.style.maxWidth=Math.round(Math.min(innerWidth,1720)/fit)+'px';
  const tall=Math.max(...[...box.children].map(p=>p.offsetHeight))+16;if(tall*fit<=room||fit<=.7)break;fit=Math.max(.7,room/tall)}}
function bindMenu(){
 const setStats=o=>{Object.assign(SETTINGS,o);selectionMessage='';refreshMenu()};
 for(const s of $$('.seg')){s.setAttribute('role','radiogroup');
  for(const b of $$('button',s)){b.setAttribute('role','radio');b.addEventListener('click',()=>{const key=s.dataset.set,v=b.dataset.v;
   if(key==='hard')SETTINGS.hard=v==='1';else if(key==='layout'||key==='controls')SETTINGS[key]=v;else SETTINGS[key]=+v;refreshMenu()})}}
 for(const el of $$('.stat')){const k=el.dataset.key,name=$('label',el).textContent;
  for(const b of $$('.num button',el)){let t=null,iv=null;b.setAttribute('aria-label',(+b.dataset.d>0?'More ':'Less ')+name);
   const step=e=>{setStats({[k]:+SETTINGS[k]+(+b.dataset.d)*LIM[k][2]*(e&&e.shiftKey?5:1)})};
   b.addEventListener('click',e=>{if(!e.detail)step(e)});
   b.addEventListener('pointerdown',e=>{step(e);t=setTimeout(()=>{iv=setInterval(()=>step(e),70)},380)});
   const stop=()=>{clearTimeout(t);clearInterval(iv)};b.addEventListener('pointerup',stop);b.addEventListener('pointerleave',stop);b.addEventListener('pointercancel',stop)}
  const inp=$('.num input',el);inp.id='training-'+k;$('label',el).htmlFor=inp.id;$('input[type=range]',el).setAttribute('aria-label',name+' slider');
  inp.addEventListener('change',()=>setStats({[k]:+inp.value}));
  inp.addEventListener('keydown',e=>{if(e.key==='Enter'){inp.blur();e.stopPropagation()}});
  // The wheel changes the figure being edited, and scrolls the page over any other.
  inp.addEventListener('wheel',e=>{if(document.activeElement!==inp)return;e.preventDefault();setStats({[k]:+inp.value-Math.sign(e.deltaY)*LIM[k][2]*(e.shiftKey?5:1)});inp.value=SETTINGS[k]},{passive:false});
  $('input[type=range]',el).addEventListener('input',e=>setStats({[k]:+e.target.value}))}
 $('#statChips').addEventListener('click',e=>{const b=e.target.closest('[data-id]');if(b)setStats(statChoices()[b.dataset.id][1])});
 for(const el of $$('.hc')){const on=el.dataset.on,k=el.dataset.key;
  $('.hc-head',el).addEventListener('click',()=>{SETTINGS[on]=!SETTINGS[on];refreshMenu()});
  $('input[type=range]',el).addEventListener('input',e=>{SETTINGS[k]=+e.target.value;refreshMenu()})}
 $('#start').addEventListener('click',startGame);
 $('#ghost').addEventListener('change',e=>{SETTINGS.ghost=e.target.checked?1:0;refreshMenu()});
 $('#scores').addEventListener('click',e=>{if(!e.target.closest('#recClear'))return;try{localStorage.removeItem(recKey(recordOptions()))}catch(_){}refreshMenu()});
 const seedInput=$('#seed');seedInput.value=SETTINGS.seed || (SETTINGS.seed===0?'0':'');seedInput.addEventListener('change',()=>{SETTINGS.seed=seedInput.value;refreshMenu()});
 $('#gameMenu').addEventListener('click',()=>{if(scene==='arena'){if(g.ended)showMenu();else setPause(!paused)}});
 for(const b of $$('[data-drawer]'))b.addEventListener('click',()=>openDrawer(drawer===b.dataset.drawer?'':b.dataset.drawer));
 document.addEventListener('pointerdown',e=>{if(drawer&&!e.target.closest('.pop,[data-drawer]'))openDrawer('',false)});
 menuEl.addEventListener('keydown',radioKeys);
 for(const [open,box] of [['#aboutOpen','#about'],['#legacyOpen','#legacy']]){const d=$(box);$(open).addEventListener('click',()=>d.showModal());d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-close]'))d.close()})}
 for(const note of $$('#about li:not([id])'))note.innerHTML=tint(note.textContent);
 buildGear();refreshMenu();fitMenu();
 addEventListener('resize',fitMenu);document.fonts?.ready.then(fitMenu);
 if(typeof ResizeObserver==='function'){const watch=new ResizeObserver(()=>requestAnimationFrame(fitMenu));watch.observe($('#classList'));watch.observe($('#whoList'));watch.observe($('#belt'))}
}

function recordOptions(){return {hard:SETTINGS.hard,mode:MODES[SETTINGS.mode],chases:SETTINGS.chases,hp:SETTINGS.hp,def:SETTINGS.def,spd:SETTINGS.spd,lvl:SETTINGS.lvl,rspeed:SETTINGS.rspeed,loseAt:SETTINGS.hLose?SETTINGS.loseAt/100:0,dmgMult:SETTINGS.hDmg?SETTINGS.dmgMult:1,maxHits:SETTINGS.hHits?SETTINGS.maxHits:0,...selectionOptions()}}
