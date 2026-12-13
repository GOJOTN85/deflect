/**
 * Headless smoke test for DEFLECT.
 *
 * Drives a real Chromium over the DevTools Protocol: loads the preview,
 * clicks through the menus, then actually plays — moving the pointer to
 * incoming bolts and asserting that deflects register on the score.
 * Screenshots land in .tmp/shots/ for visual review.
 *
 *   bun scripts/smoke.mjs [url]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const URL_ARG = process.argv[2] || 'https://d051620e-19e2-4d20-9895-863b01a778cb.preview.shogo.ai/p/d051620e-19e2-4d20-9895-863b01a778cb/';
const PORT = 9412;
const W = 390;
const H = 844;
const SHOTS = '.tmp/shots';

mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok, detail });
  console.log(`${ok ? '  ok ' : '  FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const chrome = spawn(
  '/usr/bin/chromium',
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--hide-scrollbars',
    '--mute-audio',
    '--no-first-run',
    `--user-data-dir=/tmp/deflect-chrome-${process.pid}-${Date.now()}`,
    `--remote-debugging-port=${PORT}`,
    `--window-size=${W},${H}`,
    'about:blank',
  ],
  { stdio: 'ignore', env: { ...process.env, HOME: '/tmp' } },
);

async function devtools() {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  throw new Error('devtools endpoint never came up');
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description ?? 'eval threw');
    }
    return r.result?.value;
  }
  async shot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.data, 'base64'));
  }
  async move(x, y, buttons = 1) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x, y, button: 'left', buttons, clickCount: 0,
    });
  }
  async click(x, y) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1,
    });
    await sleep(40);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1,
    });
  }
}

let errors = [];

try {
  const wsUrl = await devtools();
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  const cdp = new CDP(ws);

  cdp.on('Runtime.exceptionThrown', (p) => {
    errors.push(p.exceptionDetails?.exception?.description ?? 'exception');
  });
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') {
      errors.push(p.args.map((a) => a.value ?? a.description).join(' '));
    }
  });
  cdp.on('Log.entryAdded', (p) => {
    if (p.entry.level === 'error') errors.push(`${p.entry.text} ${p.entry.url ?? ''}`);
  });

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: W, height: H, deviceScaleFactor: 2, mobile: true,
  });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  await cdp.send('Page.navigate', { url: URL_ARG });
  await sleep(2600);

  // ---- title screen ----
  const title = await cdp.eval(`(() => {
    const app = window.__deflect;
    const logo = document.querySelector('.logo');
    return {
      hasGame: !!app && !!app.game,
      mode: app?.game?.mode,
      canvasW: document.getElementById('game')?.width,
      logo: logo?.textContent?.trim(),
      r: app?.game?.R,
      titleVisible: !document.getElementById('screen-title').classList.contains('hidden'),
    };
  })()`);
  check('page booted with game instance', title.hasGame === true);
  check('starts on the title screen', title.mode === 'idle' && title.titleVisible === true);
  check('logo renders', title.logo === 'DEFLECT', String(title.logo));
  check('canvas sized for the device', title.canvasW === W * 2, `w=${title.canvasW}`);
  check('arena geometry computed', title.r > 100, `R=${Math.round(title.r)}`);
  await cdp.shot('01-title');

  // ---- level select ----
  await cdp.eval(`document.getElementById('btn-levels').click()`);
  await sleep(500);
  const levels = await cdp.eval(`(() => {
    const cells = [...document.querySelectorAll('.cell')];
    return {
      count: cells.length,
      locked: cells.filter(c => c.classList.contains('locked')).length,
      biomes: document.querySelectorAll('.biome-head').length,
      levelsVisible: !document.getElementById('screen-levels').classList.contains('hidden'),
    };
  })()`);
  check('level select shows all 60 levels', levels.count === 60, `n=${levels.count}`);
  check('only level 1 unlocked on a fresh save', levels.locked === 59, `locked=${levels.locked}`);
  check('five biome groups', levels.biomes === 5, `n=${levels.biomes}`);
  check('level select screen visible', levels.levelsVisible === true);
  await cdp.shot('02-levels');

  // ---- help ----
  await cdp.eval(`document.getElementById('btn-levels-back').click()`);
  await sleep(200);
  await cdp.eval(`document.getElementById('btn-help').click()`);
  await sleep(400);
  const help = await cdp.eval(`document.querySelectorAll('.help-item').length`);
  check('how-to-play renders its steps', help === 5, `n=${help}`);
  await cdp.shot('03-help');

  // ---- start playing ----
  await cdp.eval(`document.getElementById('btn-help-back').click()`);
  await sleep(200);
  await cdp.eval(`document.getElementById('btn-continue').click()`);
  await sleep(1400);

  const started = await cdp.eval(`(() => {
    const g = window.__deflect.game;
    return { mode: g.mode, level: g.level?.index, hearts: g.hearts, hud: !document.getElementById('hud').classList.contains('hidden') };
  })()`);
  check('level 1 starts', started.mode === 'playing' && started.level === 1, JSON.stringify(started));

  check('HUD is visible while playing', started.hud === true);
  check('starts with 3 hearts', started.hearts === 3);
  await cdp.shot('04-game-start');

  // ---- pause / resume (before anything can kill us) ----
  await cdp.eval(`document.getElementById('btn-pause').click()`);
  await sleep(320);
  const paused = await cdp.eval(`(() => ({ mode: window.__deflect.game.mode, open: !document.getElementById('overlay-pause').classList.contains('hidden') }))()`);
  check('pause stops the simulation', paused.mode === 'paused' && paused.open === true);
  await cdp.shot('06-pause');
  await cdp.eval(`document.getElementById('btn-resume').click()`);
  await sleep(250);
  check('resume continues the level', (await cdp.eval(`window.__deflect.game.mode`)) === 'playing');

  const cx = W / 2;
  const cy = H / 2;
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: cx + 60, y: cy + 60, button: 'left', buttons: 1, clickCount: 1,
  });

  // ---- the shield must follow the pointer ----
  await cdp.move(cx + 130, cy);
  await sleep(420);
  const aim0 = await cdp.eval(`window.__deflect.game.angle`);
  check('shield tracks the pointer (right)', Math.abs(aim0) < 0.3, `angle=${aim0?.toFixed?.(2)}`);
  await cdp.move(cx, cy - 130);
  await sleep(420);
  const aim1 = await cdp.eval(`window.__deflect.game.angle`);
  check('shield tracks the pointer (up)', Math.abs(aim1 + Math.PI / 2) < 0.3, `angle=${aim1?.toFixed?.(2)}`);

  // ---- play: aim at incoming bolts until the score moves ----
  let deflected = false;
  let bulletsSeen = 0;
  let aimedFrames = 0;
  for (let i = 0; i < 130; i++) {
    const snap = await cdp.eval(`(() => {
      const g = window.__deflect.game;
      const hostiles = g.bullets.filter(b => b.hostile);
      const target = hostiles.slice().sort((a, b) => {
        const da = Math.hypot(a.x - g.cx, a.y - g.cy);
        const db = Math.hypot(b.x - g.cx, b.y - g.cy);
        return da - db;
      })[0];
      return {
        score: g.score,
        mode: g.mode,
        hearts: g.hearts,
        combo: Math.floor(g.combo),
        enemies: g.enemies.length,
        bx: target ? target.x : null,
        by: target ? target.y : null,
        ang: g.angle,
        bullets: hostiles.length,
      };
    })()`);
    if (snap.score > 0) deflected = true;
    bulletsSeen = Math.max(bulletsSeen, snap.bullets);
    if (snap.bx !== null) {
      aimedFrames++;
      await cdp.move(snap.bx, snap.by);
    } else {
      await cdp.move(cx + Math.cos(i * 0.4) * 90, cy + Math.sin(i * 0.4) * 90);
    }
    if (deflected && snap.bullets > 0 && i > 95) break;
    await sleep(55);
  }
  await cdp.shot('05-gameplay');

  const after = await cdp.eval(`(() => {
    const g = window.__deflect.game;
    return { score: g.score, combo: Math.floor(g.combo), spawned: g.waveStates.reduce((n,w)=>n+w.spawned,0), enemies: g.enemies.length, hearts: g.hearts, mode: g.mode };
  })()`);
  check('enemies spawn into the arena', after.spawned > 0, `spawned=${after.spawned}`);
  // wait for fire on the page's own clock: bolts are short-lived, so polling
  // from the driver misses the window entirely
  const sawBolt = await cdp.eval(`(async () => {
    window.__deflect.startLevel(1);
    await new Promise((r) => requestAnimationFrame(r));
    const g = window.__deflect.game;
    for (let i = 0; i < 720; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      for (const b of g.bullets) if (b.hostile) return true;
    }
    return false;
  })()`);
  check('hostile bolts are in flight', sawBolt === true || bulletsSeen > 0, `saw=${sawBolt} polled=${bulletsSeen}`);
  check('deflects chain into a combo', after.combo >= 2, `combo=${after.combo} aimed=${aimedFrames}`);
  check('deflecting scores points', deflected, `score=${after.score} combo=${after.combo}`);

  // ---- level clear path (jump to the end by killing every wave) ----
  await cdp.eval(`(() => {
    const g = window.__deflect.game;
    // re-arm the clear so the results panel is computed from this staged state
    // rather than from whatever run was already finishing
    g.mode = 'playing';
    g.clearTimer = -1;
    g.hits = 0;
    g.hearts = 3;
    g.waveStates.forEach(w => w.spawned = w.wave.count);
    g.enemies.forEach(e => { e.dead = true; e.hp = 0; });
    g.enemies = [];
    g.bullets = [];
  })()`);
  await sleep(1400);
  const cleared = await cdp.eval(`(() => ({
    mode: window.__deflect.game.mode,
    open: !document.getElementById('overlay-clear').classList.contains('hidden'),
    stars: document.querySelectorAll('#clear-stars span.on').length,
    saved: JSON.parse(localStorage.getItem('deflect.save.v1') || '{}').unlocked,
  }))()`);
  check('clearing a level opens the results panel', cleared.open === true, `mode=${cleared.mode}`);
  const starMap = await cdp.eval(`(() => {
    const g = window.__deflect.game;
    const out = {};
    for (const h of [0, 1, 3]) { g.hits = h; out[h] = g.result(true).stars; }
    return out;
  })()`);
  check('stars map to hits taken (0 → 3, 1 → 2, 3 → 1)',
    starMap['0'] === 3 && starMap['1'] === 2 && starMap['3'] === 1, JSON.stringify(starMap));
  check('progress persists (level 2 unlocked)', cleared.saved === 2, `unlocked=${cleared.saved}`);
  await sleep(700);
  await cdp.shot('07-clear');

  // ---- boss level renders ----
  await cdp.eval(`document.getElementById('btn-clear-quit').click()`);
  await sleep(200);
  await cdp.eval(`window.__deflect.startLevel(10)`);
  await sleep(2600);
  const boss = await cdp.eval(`(() => {
    const g = window.__deflect.game;
    return { boss: !!g.boss, hp: g.boss?.hp, bar: !document.getElementById('boss-bar').classList.contains('hidden'), enemies: g.enemies.length };
  })()`);
  check('boss level spawns a boss', boss.boss === true, `hp=${boss.hp}`);
  check('boss health bar is shown', boss.bar === true);
  await cdp.shot('08-boss');

  // ---- mobile layout sanity ----
  const overflow = await cdp.eval(`(() => {
    const de = document.documentElement;
    return { sx: de.scrollWidth, iw: window.innerWidth, sy: de.scrollHeight, ih: window.innerHeight };
  })()`);
  check('no horizontal overflow at 390px', overflow.sx <= overflow.iw + 1, JSON.stringify(overflow));

  check('no console errors or exceptions', errors.length === 0, errors.slice(0, 4).join(' | '));

  ws.close();
} catch (err) {
  check('smoke test completed', false, String(err?.message ?? err));
  console.error(err);
} finally {
  chrome.kill('SIGKILL');
}

const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
if (errors.length) {
  console.log('\nconsole errors:');
  for (const e of errors.slice(0, 10)) console.log('  •', e);
}
process.exit(failed.length ? 1 : 0);
