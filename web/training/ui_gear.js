// Compact Index catalogue, only loaded on the training page.
const EQUIPMENT_HANDS=['ability','armor','ring'];
const escapeText=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const WHO_KEY='rotmg:training:who';let whoId='';
function whoCharacter(){return whoId&&typeof Roster!=='undefined'?Roster.store().get(whoId):null}
const STAT_TINT={hp:'#58cfda',mp:'#f4d24c',def:'#8b9cb3',spd:'#58da6e'};
const statWord=(key,label)=>'<span style="color:'+STAT_TINT[key]+'">'+label+'</span>';
// Every stat named in a text we wrote, in its colour.
const tint=text=>text.replace(/\b(?:SPD|HP|DEF|MP)\b/g,name=>statWord(name.toLowerCase(),name));
// A class as the client draws it, off the small sheet the build cuts (CLASS_ART): standing, or walking in place.
function classLook(name,side,walks){const row=CLASS_ART.rows[name];if(row===undefined)return '';
 return Roster.sprite({url:'classes.png',wide:CLASS_ART.wide,tall:CLASS_ART.tall},(walks?[1,2,3]:[0]).map(i=>[i*8,row*8,8,8]),side)}
// A character's picture, its figure in the middle: a class's frames are twice as wide as it, room for the attack ones.
const figure=pic=>pic&&pic.s==='theory'?{...pic,f:pic.f.map(([x,y,w,h])=>[x,y,Math.min(w,h),h])}:pic;
// Who goes in: one of the site's characters, or a class alone; the chosen one stands on the stone, large.
function refreshWho(){
 const list=typeof Roster!=='undefined'?Roster.store().list():[];
 if(whoId&&!list.some(one=>one.id===whoId))whoId='';
 const one=whoCharacter(),c=chosenClass(),worn=one&&one.skin&&one.skin!==one.klass?one.skin:'';
 put($('#whoArt'),one&&one.art?.hero?Roster.lookHtml({art:{...one.art,hero:figure(one.art.hero)}},88,'../'):classLook(c?.name,88,true));
 $('#whoName').textContent=one?one.name:c?c.name:'Choose a class';
 $('#whoLine').textContent=one?[one.klass||'No class yet',worn,one.pet&&(one.pet.look||one.pet.rarity+' pet')].filter(Boolean).join(' · '):c?'No character':'Its stats and its items follow';
 const whoList=$('#whoList');whoList.hidden=!list.length;
 put(whoList,list.map((it,i)=>'<button '+choice(it.id,it.id===whoId,!one&&!i)+' title="'+escapeText([it.name,it.klass,it.skin].filter(Boolean).join(' · '))+'"><span class="face">'+(Roster.picture(figure(it.art?.hero),32,'../')||classLook(it.klass,32))+'</span><small>'+escapeText(it.name)+'</small></button>').join(''));
 put($('#classList'),TRAINING_CATALOG.classes.map((it,i)=>{const on=!one&&it.id===SETTINGS.classId;
  return '<button '+choice(it.id,on,(one||!c)&&!i)+' title="'+escapeText(it.name)+'" aria-label="'+escapeText(it.name)+'">'+classLook(it.name,32,on)+'</button>'}).join(''));
 $('#whoLink').textContent=one?'Change it in Characters':'Make a character in Characters';
}
function chosenClass(){return TRAINING_CATALOG.classes.find(c=>c.id===SETTINGS.classId)||null}
function availableGear(hand){const c=chosenClass();return c?TRAINING_CATALOG.equipment.filter(it=>EQUIPMENT_HANDS.includes(it.hand)&&c.slots[EQUIPMENT_HANDS.indexOf(it.hand)+1]===it.slot&&(!hand||it.hand===hand)):[]}
function selectionOptions(){return{classId:SETTINGS.classId,swaps:{...SETTINGS.swaps},consumableId:SETTINGS.consumableId,seedKey:String(SETTINGS.seed??'').trim(),rules:'index-v3-swaps-postHit',catalogBuild:TRAINING_CATALOG.from.build}}
function selectionSummary(){return EQUIPMENT_HANDS.map(h=>SETTINGS.swaps[h]).filter(Boolean).map(id=>TRAINING_CATALOG.equipment.find(it=>it.id===id)?.name).filter(Boolean).concat(SETTINGS.consumableId?[TRAINING_CATALOG.consumables.find(it=>it.id===SETTINGS.consumableId)?.name]:[])}
function validateSelections(){
 const removed=[];
 if(!chosenClass()&&SETTINGS.classId){removed.push('unavailable class');SETTINGS.classId=''}
 if(!SETTINGS.swaps||typeof SETTINGS.swaps!=='object'||Array.isArray(SETTINGS.swaps))SETTINGS.swaps={};
 for(const hand of Object.keys(SETTINGS.swaps)){const id=SETTINGS.swaps[hand];if(!EQUIPMENT_HANDS.includes(hand)||!availableGear(hand).some(it=>it.id===id)){if(id)removed.push(TRAINING_CATALOG.equipment.find(it=>it.id===id)?.name||String(id).replace(/^item:/,''));delete SETTINGS.swaps[hand]}}
 if(!TRAINING_CATALOG.consumables.some(it=>it.id===SETTINGS.consumableId))SETTINGS.consumableId='';
 if(removed.length)selectionMessage='Taken off, not for this class: '+removed.join(', ')+'.';
 return removed;
}
// ---- the belt: one swap for each hand the class has something for, and a max HP boost
const SLOTS={ability:'Ability',armor:'Armor',ring:'Ring',boost:'Max HP boost'};
const slotItems=slot=>slot==='boost'?TRAINING_CATALOG.consumables:availableGear(slot);
const slotItem=slot=>slotItems(slot).find(it=>it.id===(slot==='boost'?SETTINGS.consumableId:SETTINGS.swaps[slot]))||null;
function wearItem(slot,id){selectionMessage='';if(slot==='boost')SETTINGS.consumableId=id;else if(id)SETTINGS.swaps[slot]=id;else delete SETTINGS.swaps[slot];refreshMenu()}
const lasting=s=>s>=60&&s%60===0?s/60+' min':s+' s';
// What an item does here, figure then word: what sets it off (a hit that heavy, under that much HP), how long it protects, how long until it can again.
function itemFigures(it){
 if(it.bonus)return[['+'+it.bonus,'HP'],[lasting(it.duration),'lasts']];
 return[...it.simulation==='manual'?[[it.cost,'MP']]:[[it.damageThreshold+'+','hit'],['&lt; '+it.below*100+'%','HP']],[lasting(it.duration),'invulnerable'],[lasting(it.cooldown),'cooldown']]}
function iconHtml(it,scale=4){if(!it.icon)return '';const [x,y,w,h]=it.icon;
 return '<span class="index-icon" aria-hidden="true" style="width:'+w*scale+'px;height:'+h*scale+'px;background-size:'+128*scale+'px auto;background-position:-'+x*scale+'px -'+y*scale+'px"></span>'}
function optionsHtml(slot){const worn=slotItem(slot);
 return '<button '+choice('',!worn)+' class="none"><span class="slot-art"></span><b>Nothing</b></button>'
  +slotItems(slot).map(it=>'<button '+choice(it.id,it===worn)+'><span class="slot-art">'+iconHtml(it)+'</span><b>'+escapeText(it.name)+(it.simulation==='manual'?' <kbd>'+(SETTINGS.controls==='touch'?'Tap':'Space')+'</kbd>':'')+'</b><span class="figures">'
   +itemFigures(it).map(([n,word])=>'<span><b>'+n+'</b><small>'+tint(word)+'</small></span>').join('')+'</span></button>').join('')}
// An empty slot shows the outline of what could go in it.
function slotHtml(slot){const it=slotItem(slot),first=slotItems(slot)[0];
 return '<span class="slot-art'+(it?'':' empty')+'">'+(first?iconHtml(it||first,5):'')+'</span><span class="slot-words"><small>'+tint(SLOTS[slot])+'</small><b>'+(it?escapeText(it.name):'None')+'</b></span>'}
function applyCaps(){const caps=classCaps();if(caps)Object.assign(SETTINGS,caps);return !!caps}
const keepWho=id=>{whoId=id;try{localStorage.setItem(WHO_KEY,id)}catch(e){}};
// A class alone brings its stat caps; the stats stay free to change afterwards.
function chooseClass(id){if(!whoCharacter()&&id===SETTINGS.classId)return;keepWho('');selectionMessage='';SETTINGS.classId=id;applyCaps();validateSelections();refreshMenu()}
// A character (the site's Characters page, roster.js) brings its class, and the HP, DEF and SPD of its Theory Crafting build.
function chooseCharacter(id){const roster=Roster.store(),one=roster.get(id);if(!one)return false;
 keepWho(one.id);selectionMessage='';const c=TRAINING_CATALOG.classes.find(c=>c.name===one.klass);if(c)SETTINGS.classId=c.id;
 if(one.stats)for(const key of ['hp','def','spd'])SETTINGS[key]=one.stats[key];
 else{const capped=c&&applyCaps();selectionMessage=!c?one.name+' has no class yet: choose one in Characters, or a class alone.':capped?'No build in Theory Crafting yet: the caps of its class.':''}
 const said=selectionMessage;if(validateSelections().length)selectionMessage=(said+' '+selectionMessage).trim();
 roster.setActive(one.id);refreshMenu();return true}
// Its class changed in Characters since it last trained: the class, its items and its stats follow.
function followWho(){const one=whoCharacter(),c=one&&TRAINING_CATALOG.classes.find(c=>c.name===one.klass);
 if(c&&c.id!==SETTINGS.classId)chooseCharacter(one.id);else refreshMenu()}
function buildGear(){
 $('#whoList').addEventListener('click',e=>{const b=e.target.closest('[data-id]');if(b)chooseCharacter(b.dataset.id)});
 $('#classList').addEventListener('click',e=>{const b=e.target.closest('[data-id]');if(b)chooseClass(b.dataset.id)});
 // Taken by the pointer, a list has done its work and closes; along the arrow keys it stays open.
 for(const slot of Object.keys(SLOTS))$('.pop[data-pop="'+slot+'"]').addEventListener('click',e=>{const b=e.target.closest('[data-id]');if(!b)return;wearItem(slot,b.dataset.id);if(e.detail)openDrawer('')});
 if(typeof Roster!=='undefined'){const roster=Roster.store();
  let kept='';try{kept=localStorage.getItem(WHO_KEY)||''}catch(e){}
  const asked=new URLSearchParams(location.search).get('character'),active=roster.active();
  // Asked for by the link, else the one who trained last, else (a first visit) the character in use on the site.
  if(asked&&roster.get(asked))chooseCharacter(asked);else if(kept&&roster.get(kept)){whoId=kept;followWho()}else if(!RETURNING&&active)chooseCharacter(active.id);
  roster.subscribe(followWho)}
 showLegacyRecords();
}
function refreshGear(){
 refreshWho();
 const c=chosenClass(),mp=c?.stats.mpTop??c?.stats.mp;
 $('#startWords').textContent=c?'Enter the fight':'Choose a class';$('#start').classList.toggle('waiting',!c);
 put($('#selectionNotice'),tint(escapeText(selectionMessage)));
 for(const slot of Object.keys(SLOTS)){const box=$('.slot[data-slot="'+slot+'"]');box.hidden=!slotItems(slot).length;
  put($('[data-drawer="'+slot+'"]'),slotHtml(slot));put($('.pop[data-pop="'+slot+'"]'),optionsHtml(slot))}
 put($('#mpNote'),tint('An ability costs MP. You start with '+(mp?mp+', the cap of your class,':'the cap of your class')+' and none comes back.'));
}
function showLegacyRecords(){
 const list=$('#legacyRecords');list.replaceChildren();
 try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(!key)continue;
  const v1=key.startsWith('rotmg:training:patience:best:v1:');
  const v2=key.startsWith('rotmg:training:patience:best:v2:');
  if(!v1&&!v2)continue;
  try{if(v2&&JSON.parse(key.slice('rotmg:training:patience:best:v2:'.length))[0]==='index-v3-swaps-postHit')continue;
   const b=JSON.parse(localStorage.getItem(key));if(!b||!Number.isFinite(b.frames))continue;const p=document.createElement('p');p.textContent=(v1?'Archive · ':'TG2 / TG3 · ')+bestLine(b)+' · '+key.split('best:')[1];list.appendChild(p)}catch(e){}}
 }catch(e){}
 const many=list.childNodes.length;$('#legacyOpen').hidden=!many;$('#legacyOpen').textContent='Older records ('+many+')';
}
const toasts=[];let toastIdx=0;
function gearReset(){toasts.length=0;toastIdx=0}
function gearPump(){while(toastIdx<g.events.length){toasts.push({text:g.events[toastIdx++].text,t:performance.now()})}while(toasts.length&&performance.now()-toasts[0].t>3600)toasts.shift()}
// The foot of the arena (under the clock in touch play, whose arrows are at the foot): each prepared item and whether it is ready, then MP and HP in their colours. Words in pairs with their colour.
function gearLines(){
 const plain='#dfe5f2',lines=[];
 for(const it of g.selectedItems){const left=g.cooldown(it);
  lines.push([[it.name+'  ',plain],left>0?[(left/60).toFixed(1)+' s','#9a95a3']:[it.simulation==='manual'?SETTINGS.controls==='touch'?'Tap · ready':'Space · ready':'Ready','#6ee07a']])}
 if(g.selectedConsumable)lines.push([[g.selectedConsumable.name+'  ',plain],g.consumableUntil>0?['+'+g.selectedConsumable.bonus+' HP · '+Math.max(0,(g.consumableUntil-g.frames)/60).toFixed(1)+' s',STAT_TINT.hp]:['Over','#9a95a3']]);
 if(g.selectedItems.some(it=>it.simulation==='manual'))lines.push([['MP  ',STAT_TINT.mp],[String(g.mana),plain]]);
 lines.push([['HP  ',STAT_TINT.hp],[Math.max(0,Math.round(g.hp))+' / '+g.maxHp,plain]]);
 return lines}
function drawGearHud(under){
 const lines=gearLines(),sc=.36,step=34,wide=Math.max(...lines.map(l=>textW(l.map(p=>p[0]).join(''),sc))),y=SETTINGS.controls==='touch'?under+14:GH-lines.length*step-20;
 cx.fillStyle='rgba(14,16,22,.82)';cx.beginPath();cx.roundRect(12,y-6,wide+28,lines.length*step+12,8);cx.fill();
 lines.forEach((line,i)=>{let x=26;for(const [word,color] of line){drawText(x,y+i*step+4,word,{sc,color});x+=textW(word,sc)}});
 if(g.invuln>0)drawText(GW/2,GH/2-90,'INVULNERABLE '+(g.invuln/60).toFixed(1)+' s',{sc:.42,h:'c',v:'m',color:'#7fe9ff'});
 const from=SETTINGS.controls==='touch'?y+lines.length*step+34:120;
 toasts.slice(-2).forEach((t,i)=>drawText(GW/2,from+i*35,t.text,{sc:.29,h:'c',v:'m',color:'#f2c14e'}));
}
function drawInvulnHalo(x=g.px,y=g.py){if(g.invuln<=0)return;cx.save();cx.strokeStyle='#7fe9ff';cx.lineWidth=.9;cx.beginPath();cx.arc(x,y,8,0,Math.PI*2);cx.stroke();cx.restore()}
