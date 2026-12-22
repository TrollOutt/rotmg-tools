// Compact Index catalogue, only loaded on the training page.
const EQUIPMENT_HANDS=['ability','armor','ring'];
const escapeText=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const WHO_KEY='rotmg:training:who';let whoId='';
function whoCharacter(){return whoId&&typeof Roster!=='undefined'?Roster.store().get(whoId):null}
const STAT_TINT={hp:'#58cfda',mp:'#f4d24c',def:'#8b9cb3',spd:'#58da6e'};
const statWord=(key,label)=>'<span style="color:'+STAT_TINT[key]+'">'+label+'</span>';
// The characters, as tiles with their own sprite; the one training shown larger, with where its numbers come from.
function refreshWho(){
 const list=typeof Roster!=='undefined'?Roster.store().list():[];
 if(whoId&&!list.some(one=>one.id===whoId))whoId='';
 const one=whoCharacter(),look=(it,size)=>'<span class="who-art">'+Roster.lookHtml(it,size,'../')+'</span>';
 const sub=it=>escapeText([it.klass,it.skin].filter(Boolean).join(' · ')||'No class yet');
 $('#whoList').innerHTML=list.map(it=>'<button type="button" class="who-tile" role="radio" aria-checked="'+(it.id===whoId)+'" data-who="'+escapeText(it.id)+'">'+look(it,36)
   +'<span class="who-words"><b>'+escapeText(it.name)+'</b><small>'+sub(it)+'</small></span></button>').join('')
  +'<button type="button" class="who-tile is-any" role="radio" aria-checked="'+!one+'" data-who=""><span class="who-art"><span class="who-glyph">?</span></span>'
  +'<span class="who-words"><b>Any class</b><small>numbers set here</small></span></button>'
  +'<a class="who-tile is-new" href="../#characters" data-site><span class="who-art"><span class="who-glyph">+</span></span><span class="who-words"><b>New character</b><small>made in Characters</small></span></a>';
 const box=$('#whoCard');box.hidden=!one;
 if(one){const s=one.stats,same=s&&['hp','def','spd'].every(k=>SETTINGS[k]===s[k]);
  box.innerHTML='<span class="who-stage">'+Roster.lookHtml(one,52,'../')+'</span><div class="who-about"><b>'+escapeText(one.name)+'</b><small>'+sub(one)
   +(one.pet?' · '+escapeText(one.pet.look||one.pet.rarity+' pet'):'')+'</small><p>'
   +(s?(same?'Its build from Theory Crafting: ':'Changed from its build: ')+statWord('hp','HP')+' '+s.hp+' · '+statWord('def','DEF')+' '+s.def+' · '+statWord('spd','SPD')+' '+s.spd+'.'
     :'No build yet: make it in Theory Crafting and its life, defence and speed come here.')
   +'</p><a href="../#characters" data-site>Change it in Characters</a></div>';
  $('#buildStats').hidden=!s||same;$('#totalsFrom').textContent=same?'from its build':'gear included';
 }else{$('#buildStats').hidden=true;$('#totalsFrom').textContent='gear included'}
 const fixed=!!(one&&one.klass);$('#classField').hidden=fixed;$('#classDefaults').hidden=fixed;$('#classInfo').hidden=fixed;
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
 if(removed.length)selectionMessage='Ignored incompatible choices: '+removed.join(', ')+'. Choose compatible swaps in Equipment. Your character stats are unchanged.';
 return removed;
}
function effectDescription(it){
 const trigger=it.simulation==='manual'?'Space: ability activation; '+it.cost+' MP':'After a hit of at least '+it.damageThreshold+' damage, below '+(it.below*100)+'% HP (after damage)';
 return trigger+'. Invulnerable '+it.duration+' s · cooldown '+it.cooldown+' s.';
}
function iconHtml(it){if(!it.icon)return '<span class="index-icon missing" aria-hidden="true">◇</span>';const [x,y,w,h]=it.icon;
 return '<span class="index-icon" aria-hidden="true" style="width:'+w*3+'px;height:'+h*3+'px;background-position:-'+x*3+'px -'+y*3+'px"></span>'}
function itemHtml(it){return '<div class="index-item">'+iconHtml(it)+'<div><b>'+escapeText(it.name)+'</b><p>'+escapeText(effectDescription(it))+'</p></div></div>'}
function buildGear(){
 const cl=$('#trainingClass');cl.innerHTML='<option value="">Choose a class...</option>'+TRAINING_CATALOG.classes.map(c=>'<option value="'+escapeText(c.id)+'">'+escapeText(c.name)+'</option>').join('');
 // A class brings its Index stat caps with it; the totals stay editable afterwards.
 const applyCaps=()=>{const c=chosenClass();if(!c)return false;for(const key of ['hp','def','spd'])if(Number.isFinite(c.stats[key+'Top']))SETTINGS[key]=c.stats[key+'Top'];return true};
 cl.addEventListener('change',()=>{SETTINGS.classId=cl.value;const capped=applyCaps();selectionMessage=capped?'Class changed. Index stat caps applied.':'';
  const removed=validateSelections();if(capped&&removed.length)selectionMessage='Index stat caps applied. Ignored incompatible choices: '+removed.join(', ')+'. Choose compatible swaps in Equipment.';refreshMenu();fitMenu()});
 $('#classDefaults').addEventListener('click',()=>{if(applyCaps())refreshMenu()});
 // Who trains: one of the characters from the Characters page (roster.js) brings its class, and its
 // Theory Crafting build's life, defence and speed; "Any class" keeps the numbers set here.
 const roster=typeof Roster!=='undefined'?Roster.store():null;
 const keep=id=>{whoId=id;try{localStorage.setItem(WHO_KEY,id)}catch(e){}};
 const wear=id=>{const one=roster&&roster.get(id);if(!one)return false;keep(one.id);roster.setActive(one.id);
  const c=TRAINING_CATALOG.classes.find(c=>c.name===one.klass);if(c)SETTINGS.classId=c.id;
  if(one.stats){for(const key of ['hp','def','spd'])SETTINGS[key]=one.stats[key];selectionMessage=''}
  else{const capped=c&&applyCaps();selectionMessage=c?(capped?'No build yet: the Index stat caps of its class.':''):one.name+' has no class yet: choose one in Characters, or train with any class.'}
  const removed=validateSelections();if(removed.length)selectionMessage+=' Ignored incompatible choices: '+removed.join(', ')+'.';
  clampSettings();refreshMenu();fitMenu();return true};
 $('#whoList').addEventListener('click',e=>{const tile=e.target.closest('[data-who]');if(!tile)return;
  if(tile.dataset.who)wear(tile.dataset.who);else{keep('');selectionMessage='';refreshMenu();fitMenu()}});
 $('#buildStats').addEventListener('click',()=>{const one=whoCharacter();if(!one||!one.stats)return;for(const key of ['hp','def','spd'])SETTINGS[key]=one.stats[key];clampSettings();refreshMenu()});
 if(roster){roster.subscribe(()=>refreshMenu());
  let kept='';try{kept=localStorage.getItem(WHO_KEY)||''}catch(e){}
  const asked=new URLSearchParams(location.search).get('character');
  if(asked&&roster.get(asked))wear(asked);else if(kept&&roster.get(kept))whoId=kept}
 const grid=$('#gearGrid');grid.innerHTML=EQUIPMENT_HANDS.map(hand=>'<label class="index-field">'+({ability:'Ability',armor:'Armor',ring:'Ring'})[hand]+'<select data-hand="'+hand+'" aria-label="'+hand+' swap"></select><span class="index-effect"></span></label>').join('');
 for(const el of $$('#gearGrid select'))el.addEventListener('change',()=>{if(el.value)SETTINGS.swaps[el.dataset.hand]=el.value;else delete SETTINGS.swaps[el.dataset.hand];refreshMenu()});
 $('#trainingConsumable').addEventListener('change',e=>{SETTINGS.consumableId=e.target.value;refreshMenu()});
 showLegacyRecords();
}
function refreshGear(){
 refreshWho();
 const c=chosenClass();$('#trainingClass').value=c?.id||'';
 $('#classInfo').textContent=c?'Index stat caps: '+['hp','def','spd'].map(k=>k.toUpperCase()+' '+(c.stats[k+'Top']??'unknown')).join(' · ')+'. Applied when the class is chosen; the totals stay editable.':'Choose one of the 19 ROTMG classes before starting. Your class determines the available swaps.';
 $('#classDefaults').disabled=!c;$('#start').disabled=!c;stepGate();
 $('#launchNotice').textContent=c?'':'Choose a ROTMG class in Character before starting training.';
 $('#selectionNotice').textContent=selectionMessage;$('#equipmentNotice').textContent=selectionMessage;
 for(const el of $$('#gearGrid select')){const list=availableGear(el.dataset.hand);el.parentElement.hidden=!list.length;el.innerHTML='<option value="">None</option>'+list.map(it=>'<option value="'+escapeText(it.id)+'">'+escapeText(it.name)+'</option>').join('');el.value=SETTINGS.swaps[el.dataset.hand]||'';
  const it=list.find(it=>it.id===el.value);el.nextElementSibling.innerHTML=it?itemHtml(it):'Optional. Prepared before combat; activates only when its trigger is met.'}
 $('#gearEmpty').hidden=availableGear().length>0;
 $('#gearEmpty').textContent=c?'No compatible invulnerability swaps for this class. You can train without swaps.':'Choose your class in Character to see compatible swaps.';
 $('#thresholdNote').hidden=!availableGear().some(it=>it.simulation==='postHit');
 const list=TRAINING_CATALOG.consumables;$('#trainingConsumable').innerHTML='<option value="">None</option>'+list.map(it=>'<option value="'+escapeText(it.id)+'">'+escapeText(it.name)+' (+'+it.bonus+' max HP, '+it.duration+' s)</option>').join('');$('#trainingConsumable').value=SETTINGS.consumableId;$('#trainingConsumable').disabled=!list.length;
 const consumable=list.find(it=>it.id===SETTINGS.consumableId);
 $('#consumableInfo').innerHTML=(consumable?'<div class="index-item">'+iconHtml(consumable)+'<div><b>'+escapeText(consumable.name)+'</b><p>+'+consumable.bonus+' max HP · '+consumable.duration+' s</p></div></div>':'')+'<span class="opt">Choose at most one. Used once before combat; current HP is unchanged. Duration uses combat time, including no time while paused. On expiry, current HP is capped to the restored maximum. Auras with unverified caster inclusion and additional unmodelled effects are excluded.</span>';
 $('#resourceInfo').textContent='HP / DEF / SPD are your editable totals. Swaps add no item stats, Healing or other secondary effects. Ability MP reserve: '+(c?.stats.mpTop??c?.stats.mp??'choose a class')+' (Index cap). No MP regeneration is modelled. Each selected swap has its own cooldown. On the same surviving hit, Armor then Ring are evaluated; overlapping protection ends at the latest expiry, without adding durations. An already protected hit triggers neither. Shooting and party effects are not modelled.';
}
function showLegacyRecords(){
 const list=$('#legacyRecords');if(!list)return;list.replaceChildren();
 try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(!key)continue;
  const v1=key.startsWith('rotmg:training:patience:best:v1:');
  const v2=key.startsWith('rotmg:training:patience:best:v2:');
  if(!v1&&!v2)continue;
  try{if(v2&&JSON.parse(key.slice('rotmg:training:patience:best:v2:'.length))[0]==='index-v3-swaps-postHit')continue;
   const b=JSON.parse(localStorage.getItem(key));if(!b||!Number.isFinite(b.frames))continue;const p=document.createElement('p');p.textContent=(v1?'Archive · ':'TG2 / TG3 · ')+bestLine(b)+' · '+key.split('best:')[1];list.appendChild(p)}catch(e){}}
 }catch(e){}
 if(!list.childNodes.length)list.textContent='No legacy records stored in this browser.';
}
const toasts=[];let toastIdx=0;
function gearReset(){toasts.length=0;toastIdx=0}
function gearPump(){while(toastIdx<g.events.length){toasts.push({text:g.events[toastIdx++].text,t:performance.now()})}while(toasts.length&&performance.now()-toasts[0].t>3600)toasts.shift()}
// The foot of the arena: each prepared item and whether it is ready, then MP and HP in their colours. Words in pairs with their colour.
function gearLines(){
 const plain='#dfe5f2',lines=[];
 for(const it of g.selectedItems){const left=g.cooldown(it);
  lines.push([[it.name+'  ',plain],left>0?[(left/60).toFixed(1)+' s','#9a95a3']:[it.simulation==='manual'?'Space · ready':'Ready','#6ee07a']])}
 if(g.selectedConsumable)lines.push([[g.selectedConsumable.name+'  ',plain],g.consumableUntil>0?['+'+g.selectedConsumable.bonus+' HP · '+Math.max(0,(g.consumableUntil-g.frames)/60).toFixed(1)+' s',STAT_TINT.hp]:['Over','#9a95a3']]);
 if(g.selectedItems.some(it=>it.simulation==='manual'))lines.push([['MP  ',STAT_TINT.mp],[String(g.mana),plain]]);
 lines.push([['HP  ',STAT_TINT.hp],[Math.max(0,Math.round(g.hp))+' / '+g.maxHp,plain]]);
 return lines}
function drawGearHud(){
 const lines=gearLines(),sc=.36,step=34,wide=Math.max(...lines.map(l=>textW(l.map(p=>p[0]).join(''),sc))),y=GH-lines.length*step-20;
 cx.fillStyle='rgba(14,16,22,.82)';cx.beginPath();cx.roundRect(12,y-6,wide+28,lines.length*step+12,8);cx.fill();
 lines.forEach((line,i)=>{let x=26;for(const [word,color] of line){drawText(x,y+i*step+4,word,{sc,color});x+=textW(word,sc)}});
 if(g.invuln>0)drawText(GW/2,GH/2-90,'INVULNERABLE '+(g.invuln/60).toFixed(1)+' s',{sc:.42,h:'c',v:'m',color:'#7fe9ff'});
 toasts.slice(-2).forEach((t,i)=>drawText(GW/2,120+i*35,t.text,{sc:.29,h:'c',v:'m',color:'#f2c14e'}));
}
function drawInvulnHalo(x=g.px,y=g.py){if(g.invuln<=0)return;cx.save();cx.strokeStyle='#7fe9ff';cx.lineWidth=.9;cx.beginPath();cx.arc(x,y,8,0,Math.PI*2);cx.stroke();cx.restore()}
