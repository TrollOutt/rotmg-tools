'use strict';
// Shown in a layer over the site (web/app.js, openTrainingOverlay), a link back to the site ([data-site]) must turn
// the page behind and put the layer away: followed here, it would load the whole site inside the layer.
const OVER_SITE=window.parent!==window;
const closeLayer=()=>window.parent.postMessage({type:'realm-tools/training-close'},location.origin);
if(OVER_SITE)document.addEventListener('click',e=>{const link=e.target instanceof Element&&e.target.closest('a[data-site]');
 if(!link||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
 e.preventDefault();if(link.hash!=='#home')window.parent.location.hash=link.hash;closeLayer()});
addEventListener('keydown',e=>{const k=e.key.toLowerCase();
 if(k==='f11'){e.preventDefault();if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen();return}
 if(scene==='menu'){const at=e.target instanceof Element?e.target:document.body,own=at.closest('input,select,button,a,summary');
  if($('dialog[open]'))return;
  const types=at.matches('input:not([type=range],[type=checkbox])');
  if(k==='escape'){if(types)at.blur();else if(drawer)openDrawer('');else if(OVER_SITE)closeLayer();return}
  if(k==='k'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.repeat&&!types){openDrawer(drawer==='keys'?'':'keys');return}
  // Enter starts, but from a control it does what the control does; on the choice already taken there is nothing left to do but start.
  if(k==='enter'&&!e.repeat&&(!own||own.getAttribute('aria-checked')==='true'&&!own.closest('.pop'))){e.preventDefault();startGame()}return}
 if(['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k))e.preventDefault();
 if(e.repeat)return;
 if(g.ended){if(runShown&&(k==='r'||k==='enter'))startGame();else if(k==='escape')overlayAction('menu');return}
 if(paused){if(k==='escape'||k==='enter')setPause(false);else if(k==='r')startGame();else if(k==='m')overlayAction('menu');return}
 if(k==='escape'){setPause(true);return}
 keys[k]=true;pressed[k]=true;
 if([KM.up,KM.left,KM.down,KM.right,'arrowup','arrowdown','arrowleft','arrowright'].includes(k)){pAnim+=1;ghostAnim=ghostAnim.map(a=>a+1)}
 if(k==='r')startGame();
});
addEventListener('keyup',e=>{keys[e.key.toLowerCase()]=false});
addEventListener('blur',()=>{for(const k in keys)keys[k]=false});
function down(...ks){return ks.some(k=>keys[k])}
// ------------------------------------------------------------------ simulation loop (60 steps / s)
let acc=0,last=performance.now();
// Where the player stood before the latest step. Between two steps the drawing carries the player
// (and the camera) on along its last step by the fraction of a step already elapsed: smooth on fast
// screens, and never behind the simulation, so it adds no input delay. Display only: the simulation,
// its inputs and its results are untouched.
let prevPx=null,prevPy=null;
function stepGame(pre){
 prevPx=g.px;prevPy=g.py;
 const hd=(down(KM.right,'arrowright')?1:0)-(down(KM.left,'arrowleft')?1:0),vd=(down(KM.down,'arrowdown')?1:0)-(down(KM.up,'arrowup')?1:0);
 const rot=(down(KM.rotR)?1:0)-(down(KM.rotL)?1:0);
 const ctl={resetRot:pressed[KM.resetRot],resetAll:pressed[KM.resetAll],offset:pressed[KM.offset],pre:!!pre,ability:!pre&&!!pressed[' ']};
 if(pressed[KM.zoomIn])zoom=Math.max(0,Math.min(2,zoom-1));if(pressed[KM.zoomOut])zoom=Math.max(0,Math.min(2,zoom+1));
 for(const k in pressed)pressed[k]=false;
 g.tick(hd,vd,rot,ctl);
 if(g.vel===0)pAnim=0;else pAnim+=8*(g.o.spd/60)/60;
 g.ghosts.forEach((gh,i)=>{if(gh.vel===0)ghostAnim[i]=0;else ghostAnim[i]+=8*(g.o.spd/60)/60});
}
// ------------------------------------------------------------------ drawing
const NAMES=['s_player_right','s_player_up','s_player_left','s_player_down'];
function inFog(x,y,m,fx,fy){return hitRect(x,y,m,[fx+FOG_HB[0],fy+FOG_HB[1],fx+FOG_HB[2],fy+FOG_HB[3]])}
function drawArena(){
 const rot=g.rotation*Math.PI/180;
 const blend=paused||g.ended||prevPx===null?0:Math.max(0,Math.min(1,acc));
 const jump=prevPx===null||Math.abs(g.px-prevPx)+Math.abs(g.py-prevPy)>8;
 const ipx=jump?g.px:g.px+(g.px-prevPx)*blend,ipy=jump?g.py:g.py+(g.py-prevPy)*blend;
 const L=32*(g.offset?1:0),ang=(-g.rotation+90)*Math.PI/180;
 const offx=L*Math.cos(ang),offy=-L*Math.sin(ang);
 const camx=ipx+offx,camy=ipy+offy;
 cx.setTransform(1,0,0,1,0,0);cx.fillStyle='#000';cx.fillRect(0,0,GW,GH);
 // whatever the canvas's shape, the view keeps the 1288x1008 frame's area of ground and its pixel shape
 const k=Math.sqrt(GW*GH/(1288*1008)),sx=1288*k/VW[zoom],sy=1008*k/VH[zoom];
 cx.setTransform(sx,0,0,sy,GW/2,GH/2);cx.rotate(-rot);cx.translate(-camx,-camy);cx.imageSmoothingEnabled=false;
 // fog centre (o_fog Step)
 let fx=ipx+offx,fy=ipy+offy;fx-=((fx%8)+8)%8;fy-=((fy%8)+8)%8;
 cx.drawImage(IMG.floor,0,0);
 for(const t of TENDRILS)spr('s_tendril',t.anim,t.x,t.y,1,1,0,1);
 // the menu's violet aura on the shades, so the arena reads like the scene behind the menu
 cx.save();cx.shadowColor='rgba(180,60,255,.32)';cx.shadowBlur=7;
 // the Forgotten King stands in the middle of the room for the whole phase: he does not attack and cannot be hit
 if(inFog(140,144,[-6,-10,6,2],fx,fy))spr('s_king',g.frames/60*SPRITES.s_king.fps,140,144,1.3,1.3,rot,1,{outline:true});
 for(const s of g.shades){if(!inFog(s.x,s.y,[-5,-8,6,5],fx,fy))continue;spr('s_shade',s.anim,s.x,s.y,1.3,1.3,rot,1,{outline:true})}
 cx.restore();
 for(const p of g.projs){if(!inFog(p.x,p.y,p.m,fx,fy))continue;
  const a=p.kind==='ab'?'s_arrow_blue':p.kind==='ar'?'s_arrow_red':p.kind==='sb'?'s_spike_blue':'s_spike_red';
  if(p.kind[0]==='a')spr(a,0,p.x,p.y,.9,.9,-p.dir*Math.PI/180,1);else spr(a,0,p.x,p.y,.72,.72,-(p.dir-45)*Math.PI/180,1)}
 g.ghosts.forEach((gh,i)=>spr(NAMES[gh.facing],ghostAnim[i]%3,gh.x,gh.y,1,1,rot,.14));
 drawGhost(rot);
 spr(NAMES[g.facing],pAnim%3,ipx,ipy,.85,.85,rot,1,{outline:true,flash:g.flash>0});
 drawInvulnHalo(ipx,ipy);
 cx.drawImage(IMG.s_fog,0,0,80,40,fx-320,fy-160,640,320);
 // ---------------- GUI layer
 cx.setTransform(1,0,0,1,0,0);
 if(!VIGNETTE){VIGNETTE=cx.createRadialGradient(GW/2,GH/2,GH*.32,GW/2,GH/2,GH*.78);VIGNETTE.addColorStop(0,'rgba(0,0,0,0)');VIGNETTE.addColorStop(1,'rgba(6,4,14,.55)')}
 cx.fillStyle=VIGNETTE;cx.fillRect(0,0,GW,GH);
 drawText(16,10,fmtS(Math.min(g.frames,g.goal)).replace(' s','')+' / '+g.goal/60+' s',{sc:.6,color:g.frames>g.goal?'#6ee07a':'#fff'});
 const [chase,chases]=chaseAt(g);drawText(16,54,'Chase '+chase+' / '+chases,{sc:.34,color:'#c9c4b8'});
 let hy=86;const ho=g.o;
 if(ho.loseAt>0){drawText(16,hy,'Out at '+Math.round(g.maxHp*ho.loseAt)+' HP',{sc:.34,color:'#ffcc66'});hy+=28}
 if(ho.maxHits>0){drawText(16,hy,'Hits '+g.hits+' / '+ho.maxHits,{sc:.34,color:'#ffcc66'});hy+=28}
 if(ho.dmgMult!==1){drawText(16,hy,'Damage ×'+ho.dmgMult,{sc:.34,color:'#ffcc66'});hy+=28}
 const bo=225*(g.offset?1:0);
 const x2=Math.max(0,g.hp/g.maxHp)*66;
 cx.fillStyle='#010101';cx.fillRect(GW/2-30,GH/2+33+bo,66,8);
 cx.fillStyle='#62e448';cx.fillRect(GW/2-29,GH/2+34+bo,Math.max(0,x2-1),6);
 gearPump();drawGearHud(hy);
 if(ho.loseAt>0){cx.fillStyle='#fff';cx.fillRect(GW/2-29+66*ho.loseAt-1,GH/2+31+bo,2,12)}
 if(countdown>0)drawText(GW/2,GH/2-120,Math.ceil(countdown/60),{sc:3,h:'c',v:'m'});

}
let VIGNETTE=null;
// Touch play upright: the arena takes the phone's shape and fills the screen under the top bar,
// showing a little less to the sides and more ahead and behind. Everywhere else it stays 1288x1008.
function sizeArena(){const w=innerWidth,h=innerHeight-52,tall=scene==='arena'&&SETTINGS.controls==='touch'&&h>w;
 const W=tall?Math.round(1288*w/h):1288,H=tall?1288:1008;
 if(cv.width!==W||cv.height!==H){cv.width=W;cv.height=H;GW=W;GH=H;VIGNETTE=null}cv.style.aspectRatio=W+'/'+H}
addEventListener('resize',sizeArena);
function loop(t){
 acc+=Math.min(.1,(t-last)/1000)*60;last=t;
 if(scene==='arena'&&!paused){while(acc>=.97){acc-=1;if(countdown>0){countdown--;stepGame(true)}else{stepGame();recordStep()}}if(g.ended)onRunEnd()}else acc=0;
 if(scene==='arena')drawArena();else if(scene==='menu')drawBg(t);
 requestAnimationFrame(loop)}
Promise.all([loadAll(),document.fonts.load('700 20px Inter'),document.fonts.load('700 28px "Grenze Gotisch"')]).then(()=>{clampSettings();document.body.classList.add('ready');bindMenu();document.getElementById('loadStatus').hidden=true;requestAnimationFrame(loop);
 // Opened straight over the site: drawn, it tells the site to show the layer.
 if(OVER_SITE)requestAnimationFrame(()=>window.parent.postMessage({type:'realm-tools/training-ready'},location.origin))
}).catch(error=>{document.getElementById('loadStatus').textContent=error.message+'. Reload the page to try again.';console.error(error)});
// Touch: one pad, four arrows. The finger's direction from the pad's centre holds the arrow keys,
// two of them on a diagonal, exactly as held keys would.
const pad=document.getElementById('touchPad');
if(pad){let finger=null;
 const hold=(dx,dy)=>{const far=Math.hypot(dx,dy)>pad.offsetWidth*.1,ax=Math.abs(dx),ay=Math.abs(dy);
  const want={arrowright:far&&dx>0&&ay<ax*2.414,arrowleft:far&&dx<0&&ay<ax*2.414,arrowdown:far&&dy>0&&ax<ay*2.414,arrowup:far&&dy<0&&ax<ay*2.414};
  for(const k in want){if(want[k]&&!keys[k]){pAnim+=1;ghostAnim=ghostAnim.map(a=>a+1)}keys[k]=want[k];pad.querySelector('[data-dir="'+k.slice(5)+'"]').classList.toggle('on',want[k])}};
 const at=e=>{if(scene!=='arena'||paused||!g||g.ended)return hold(0,0);const r=pad.getBoundingClientRect();hold(e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)};
 pad.addEventListener('pointerdown',e=>{e.preventDefault();finger=e.pointerId;try{pad.setPointerCapture(finger)}catch(_){}at(e)});
 pad.addEventListener('pointermove',e=>{if(e.pointerId===finger)at(e)});
 const lift=e=>{if(e.pointerId===finger){finger=null;hold(0,0)}};
 pad.addEventListener('pointerup',lift);pad.addEventListener('pointercancel',lift);pad.addEventListener('contextmenu',e=>e.preventDefault());
 // A tap on the arena is the space bar: the prepared ability.
 cv.addEventListener('pointerdown',()=>{if(scene==='arena'&&SETTINGS.controls==='touch'&&!paused&&countdown<=0)pressed[' ']=true});
}
