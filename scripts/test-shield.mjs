/**
 * Verification for the shield combat features: aimed returns, parry, and bash.
 * Drives the real game over CDP against a build served over http.
 *
 * usage: bun scripts/test-shield.mjs [url]
 */
import { spawn } from 'node:child_process';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const URL_ = process.argv[2] || 'http://127.0.0.1:8126/';
const P = 9700 + Math.floor(Math.random() * 250);
const ch = spawn('/usr/bin/chromium', ['--headless=new','--no-sandbox','--disable-gpu','--mute-audio',`--user-data-dir=/tmp/feat-${process.pid}-${Date.now()}`,`--remote-debugging-port=${P}`,'--window-size=390,844','about:blank'], { stdio:'ignore', detached:true, env:{...process.env, HOME:'/tmp'} });
let ws;
for (let i=0;i<80;i++){ try{ const j=await (await fetch(`http://127.0.0.1:${P}/json/list`)).json(); const p=j.find(t=>t.type==='page'&&t.webSocketDebuggerUrl); if(p){ws=p.webSocketDebuggerUrl;break} }catch{} await sleep(250) }
const s = new WebSocket(ws); await new Promise(r=>s.addEventListener('open',r));
let id=0; const pend=new Map();
s.addEventListener('message', e=>{ const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){ const{res}=pend.get(m.id); pend.delete(m.id); res(m.result) } });
const send=(m,p={})=>{ const i=++id; s.send(JSON.stringify({id:i,method:m,params:p})); return new Promise(res=>pend.set(i,{res})) };
const ev=async x=>{ const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description||r.exceptionDetails.text)); return r.result?.value };

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled',{cacheDisabled:true});
await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await send('Page.navigate',{url:URL_}); await sleep(2600);
await ev(`(()=>{document.getElementById('btn-continue').click();return 1})()`); await sleep(200);
await ev(`window.__deflect.startLevel(5)`); await sleep(600);
await ev(`(()=>{const g=window.__deflect.game;g.waveStates.length=0;g.enemies.length=0;g.bullets.length=0;g.angle=0;g.targetAngle=0;g.bashCd=0;g.hearts=5;return 1})()`);
await sleep(120);

console.log('proto has bash:', await ev(`Object.getOwnPropertyNames(Object.getPrototypeOf(window.__deflect.game)).filter(n=>/bash|parry|deflect/i.test(n)).join(',')`));
const pass=[], fail=[];
const check=(n,ok,d)=>{ (ok?pass:fail).push(n+(ok?'':'  → '+d)); };

const aim = await ev(`(()=>{
  const g=window.__deflect.game; const cx=g.cx, cy=g.cy;
  g.angle=0; g.targetAngle=0;
  const b={x:cx,y:cy+220,px:cx,py:cy+220,vx:0,vy:-170,r:4,hostile:true,friendly:false,color:'#fff',dmg:1,pierce:0,life:4,trail:[],spin:0};
  g.deflect(b, cx, cy+g.shieldR, Math.PI/2);
  const sp=Math.hypot(b.vx,b.vy)||1;
  return {vx:+(b.vx/sp).toFixed(3), vy:+(b.vy/sp).toFixed(3), friendly:b.friendly, hostile:b.hostile};
})()`);
check('return flies where the shield points (+x), not the bounce axis (+y)', aim.vx > 0.35, JSON.stringify(aim));
check('deflected round becomes friendly', aim.friendly === true && aim.hostile === false, JSON.stringify(aim));

await ev(`(()=>{
  const g=window.__deflect.game; const cx=g.cx, cy=g.cy;
  g.enemies.length=0; g.angle=0; g.targetAngle=0;
  g.spawnEnemy('drifter');
  const e=g.enemies[g.enemies.length-1];
  e.x=cx+g.shieldR; e.y=cy; e.parryCd=0; e.hp=2; e.state='hold';
  return 1;
})()`);
await sleep(240);
const parryAfter = await ev(`(()=>{
  const g=window.__deflect.game;
  const e=g.enemies.find(x=>!x.dead);
  if(!e) return {dead:true};
  return {hp:e.hp, gap:+(Math.hypot(e.x-g.cx,e.y-g.cy)-g.shieldR).toFixed(1), parryCd:+e.parryCd.toFixed(2)};
})()`);
check('parry damages an enemy that touches the arc', parryAfter.dead===true || parryAfter.hp<2, JSON.stringify(parryAfter));
check('parry shoves it back outside the arc', parryAfter.dead===true || parryAfter.gap>10, JSON.stringify(parryAfter));

const bash = await ev(`(()=>{
  const g=window.__deflect.game; const cx=g.cx, cy=g.cy;
  g.enemies.length=0; g.angle=0; g.targetAngle=0; g.bashCd=0;
  g.spawnEnemy('drifter');
  const e=g.enemies[g.enemies.length-1];
  e.x=cx+g.shieldR+24; e.y=cy; e.hp=2; e.parryCd=99;
  const ok1=g.shieldBash(); const cd=g.bashCd; const ok2=g.shieldBash();
  return {ok1, cd:+cd.toFixed(2), ok2, dead:e.dead, hp:e.hp};
})()`);
check('bash fires and starts its cooldown', bash.ok1===true && bash.cd>2, JSON.stringify(bash));
check('bash kills a drifter in front of the shield', bash.dead===true || bash.hp<=0, JSON.stringify(bash));
check('bash cannot be spammed during cooldown', bash.ok2===false, JSON.stringify(bash));

const behind = await ev(`(()=>{
  const g=window.__deflect.game; const cx=g.cx, cy=g.cy;
  g.enemies.length=0; g.angle=0; g.targetAngle=0; g.bashCd=0;
  g.spawnEnemy('drifter');
  const e=g.enemies[g.enemies.length-1];
  e.x=cx-g.shieldR-24; e.y=cy; e.hp=2; e.parryCd=99;
  g.shieldBash();
  return {dead:e.dead, hp:e.hp};
})()`);
check('bash leaves enemies behind the shield alone', behind.hp===2 && !behind.dead, JSON.stringify(behind));

const boss = await ev(`(()=>{
  const g=window.__deflect.game; const cx=g.cx, cy=g.cy;
  g.enemies.length=0; g.angle=0; g.targetAngle=0; g.bashCd=0;
  g.spawnEnemy('boss');
  const e=g.enemies[g.enemies.length-1];
  e.x=cx+g.shieldR+20; e.y=cy; e.parryCd=99;
  const before=e.hp; g.shieldBash();
  return {before, after:e.hp};
})()`);
check('bash chips the boss for 1, no one-shot', boss.before-boss.after===1, JSON.stringify(boss));

/* ---- enemy facing: shield-bearings are measured FROM the core, outward ----
   Regression: the first cut of the enemy AI compared the shield angle against
   the inward direction (enemy → core) instead of the outward bearing, which
   inverted every "smart" decision — shooters fired exactly when covered and
   held fire exactly when the arc was elsewhere. */
await ev(`(()=>{
  const g=window.__deflect.game; const cx=g.cx, cy=g.cy;
  g.enemies.length=0; g.bullets.length=0;
  g.angle=0; g.targetAngle=0; g.bashCd=0;
  g.boss=null;
  // hold the sim in a plain playing state: the checks above may have left it
  // dead or on the clear screen, where nothing updates
  g.mode='playing'; g.hearts=5; g.clearTimer=-1; g.waveStates=[]; g.bossKilled=false;
  g.spawnEnemy('shooter');
  const e=g.enemies[g.enemies.length-1];
  const d=g.shieldR+46;
  e.x=cx+d; e.y=cy; e.slot=0; e.standoff=d;
  e.state='hold'; e.smart=true; e.fireCd=0; e.hold=0; e.blocked=0; e.volley=0;
  return 1;
})()`);
await sleep(420);
const coveredShot = await ev(`(()=>{
  const g=window.__deflect.game;
  const e=g.enemies.find(x=>!x.dead);
  return {bearing:+(Math.atan2(e.y-g.cy,e.x-g.cx)).toFixed(2), held:e?+(e.hold||0).toFixed(2):null,
          hostile:g.bullets.filter(b=>b.hostile).length, mode:g.mode, angle:+g.angle.toFixed(2)};
})()`);
check('a covered shooter holds fire instead of feeding the shield',
  coveredShot.held>0.15 && coveredShot.hostile===0, JSON.stringify(coveredShot));

await ev(`(()=>{ const g=window.__deflect.game; g.angle=Math.PI; g.targetAngle=Math.PI; return 1; })()`);
await sleep(420);
const openShot = await ev(`(()=>{
  const g=window.__deflect.game;
  const e=g.enemies.find(x=>!x.dead);
  return {hostile:g.bullets.filter(b=>b.hostile).length, mode:g.mode, angle:+g.angle.toFixed(2),
          state:e?e.state:null, fireCd:e?+e.fireCd.toFixed(2):null, volley:e?+e.volley.toFixed(2):null};
})()`);
check('the same shooter fires once the arc looks away', openShot.hostile>0, JSON.stringify(openShot));

await ev(`(()=>{ const g=window.__deflect.game; g.angle=0; g.targetAngle=0; return 1; })()`);
await sleep(1900);
const flanked = await ev(`(()=>{
  const g=window.__deflect.game;
  const e=g.enemies.find(x=>!x.dead);
  if(!e) return {dead:true};
  const bearing=Math.atan2(e.y-g.cy,e.x-g.cx);
  let d=e.slot-bearing; while(d>Math.PI)d-=Math.PI*2; while(d<-Math.PI)d+=Math.PI*2;
  return {slot:+e.slot.toFixed(2), swing:+Math.abs(d).toFixed(2), mode:g.mode, blocked:+e.blocked.toFixed(2)};
})()`);
check('a shooter pinned behind the shield swings round to the other side',
  flanked.dead===true || flanked.swing>1.8, JSON.stringify(flanked));

console.log('\nPASS '+pass.length+'   FAIL '+fail.length);
for (const p of pass) console.log('  ✓ '+p);
for (const f of fail) console.log('  ✗ '+f);
try{process.kill(-ch.pid,'SIGKILL')}catch{ch.kill('SIGKILL')}
process.exit(fail.length?1:0);
