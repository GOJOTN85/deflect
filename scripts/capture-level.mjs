/**
 * Records one level to an mp4, played by an in-page bot.
 *
 * The bot aims by the rule the game actually rewards: a deflected shot mirrors
 * back out along the radius it arrived on, so the useful question is not "which
 * bullet is closest" but "which bullet's return will pass through an enemy".
 * Smart targeting runs at 60 Hz inside the page (no CDP latency) by steering
 * game.targetAngle, exactly as a finger on the screen would.
 *
 * usage: bun scripts/capture-level.mjs <url> <level> <out.mp4> [seconds]
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';

const URL_ = process.argv[2] ?? 'http://127.0.0.1:8125/';
const LEVEL = Number(process.argv[3] ?? 5);
const OUT = process.argv[4] ?? `release/deflect-level${LEVEL}.mp4`;
const SECONDS = Number(process.argv[5] ?? 40);

const DIR = '.tmp/cap';
rmSync(DIR, { recursive: true, force: true });
mkdirSync(`${DIR}/frames`, { recursive: true });

const PORT = 9460 + LEVEL;
const chrome = spawn('/usr/bin/chromium', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--mute-audio', '--user-data-dir=/tmp/chr-cap', `--remote-debugging-port=${PORT}`,
  '--window-size=780,1688', 'about:blank',
], { stdio: 'ignore', env: { ...process.env, HOME: '/tmp' } });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let wsUrl;
for (let i = 0; i < 100; i++) {
  try {
    const tiles = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    const page = tiles.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
  } catch {}
  await sleep(200);
}
if (!wsUrl) { console.error('no devtools target'); process.exit(1); }

const sock = new WebSocket(wsUrl);
await new Promise((r) => sock.addEventListener('open', r));

let msgId = 0;
const pending = new Map();
const frames = [];

sock.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
  }
  if (m.method === 'Page.screencastFrame') {
    const file = `${DIR}/frames/f${String(frames.length).padStart(5, '0')}.jpg`;
    writeFileSync(file, Buffer.from(m.params.data, 'base64'));
    frames.push({ file, t: m.params.metadata.timestamp });
    send('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
  }
});

function send(method, params = {}) {
  const id = ++msgId;
  sock.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}

const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result?.value;
};

const clickAt = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await sleep(40);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};
const clickButton = async (id) => {
  const box = await evaluate(`(() => {
    const b = document.getElementById(${JSON.stringify(id)});
    if (!b || b.offsetParent === null) return null;
    const r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  if (box) { await clickAt(box.x, box.y); return true; }
  return false;
};

const BOT = `(() => {
  if (window.__botOn) return true;
  window.__botOn = true;
  const DANGER = { charger: 4.5, drifter: 2.6, shooter: 1.0, spinner: 1.3, tank: 1.8, lancer: 3.0, splitter: 2.2, boss: 0.8 };
  const AIM_BLEND = 0.66;
  const LAG = ${Number(process.env.REACT ?? 0)};
  let lastAim = 0;

  const gap = (a, b) => {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };

  window.__botAim = function () {
    const g = window.__deflect && window.__deflect.game;
    if (!g || g.mode !== 'playing') return;
    // human-ish mode: REACT ms between decisions. Perfect 60 Hz geometry makes
    // any build look easy, so difficulty is measured with a real reaction budget.
    if (LAG && performance.now() - lastAim < LAG) return;
    lastAim = performance.now();
    const cx = g.cx, cy = g.cy, R = g.R, shieldR = g.shieldR;
    const span = g.effects && g.effects.has && g.effects.has('wide') ? 1.92 : 1.16;
    const enemies = g.enemies.filter((e) => !e.dead);

    // BASH whenever something is close and in front — it clears chaff outright
    if (g.bashCd <= 0 && enemies.length) {
      for (const e of enemies) {
        const re = Math.hypot(e.x - cx, e.y - cy);
        if (re - e.r > shieldR + R * 0.26) continue;
        if (Math.abs(gap(Math.atan2(e.y - cy, e.x - cx), g.angle)) > span / 2) continue;
        g.shieldBash();
        break;
      }
    }

    // For each bullet we could catch, work out which enemy the return would hit
    // for a given shield angle: return ≈ 0.66*shield + 0.34*bulletAngle.
    let best = null, bestScore = -1e9, bestAngle = 0;
    for (const b of g.bullets) {
      if (!b.hostile) continue;
      if (b.vx * (cx - b.x) + b.vy * (cy - b.y) <= 0) continue;
      const d = Math.hypot(b.x - cx, b.y - cy);
      if (d > R * 1.6) continue;
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const t = Math.max(0, (d - shieldR) / sp);
      const phi = Math.atan2(b.y - cy, b.x - cx);

      for (const e of enemies) {
        const re = Math.hypot(e.x - cx, e.y - cy);
        if (re < shieldR + e.r * 0.5) continue;
        const theta = Math.atan2(e.y - cy, e.x - cx);
        const shield = (theta - (1 - AIM_BLEND) * phi) / AIM_BLEND;
        const off = gap(shield, phi);
        if (off > span / 2 - 0.04) continue;   // cannot catch and steer at once

        const w = (DANGER[e.kind] || 1) * (1 - off / (span / 2));
        const score = w * 2.2 + (1 / (0.12 + t)) * 0.55;
        if (score > bestScore) { bestScore = score; best = { b, phi, shield }; bestAngle = shield; }
      }
    }

    if (best) { g.targetAngle = bestAngle; return; }

    // nothing worth steering: just block the soonest round
    let soonest = null, st = 1e9;
    for (const b of g.bullets) {
      if (!b.hostile) continue;
      if (b.vx * (cx - b.x) + b.vy * (cy - b.y) <= 0) continue;
      const d = Math.hypot(b.x - cx, b.y - cy);
      if (d > R * 1.6) continue;
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const t = Math.max(0, (d - shieldR) / sp);
      if (t < st) { st = t; soonest = b; }
    }
    if (soonest) { g.targetAngle = Math.atan2(soonest.y - cy, soonest.x - cx); return; }

    let n = null, nd = 1e9;
    for (const e of enemies) {
      const re = Math.hypot(e.x - cx, e.y - cy);
      if (re < shieldR) continue;
      if (re < nd) { nd = re; n = e; }
    }
    if (n) g.targetAngle = Math.atan2(n.y - cy, n.x - cx);
  };

  window.__botRuns = 0;
  const loop = () => {
    requestAnimationFrame(loop);
    try { window.__botAim(); window.__botRuns++; }
    catch (err) { window.__botErr = String((err && err.stack) || err); }
  };
  loop();
  return true;
})()`;

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: URL_ });
await sleep(2600);

await clickButton('btn-continue');
await evaluate(`window.__deflect.startLevel(${LEVEL})`);
await sleep(700);
if (process.env.NOBOT !== '1') await evaluate(BOT);
if (process.env.COUNT === '1') await evaluate(`(() => {
  const g = window.__deflect.game;
  window.__c = { scored: {}, contact: {}, deflects: 0, coreHits: 0 };
  const ok = g.killEnemy.bind(g);
  g.killEnemy = (e, scored) => {
    const t = scored ? window.__c.scored : window.__c.contact;
    t[e.kind] = (t[e.kind] || 0) + 1;
    return ok(e, scored);
  };
  const od = g.deflect.bind(g);
  g.deflect = (...a) => { window.__c.deflects++; return od(...a); };
  const od2 = g.damage.bind(g);
  g.damage = (n) => { window.__c.coreHits++; return od2(n); };
  return true;
})()`);

const NOVIDEO = process.env.NOVIDEO === '1';
if (!NOVIDEO) {
  await send('Page.startScreencast', { format: 'jpeg', quality: 78, maxWidth: 760, maxHeight: 1688, everyNthFrame: 1 });
}
const t0 = Date.now();
const rec = () => (Date.now() - t0) / 1000;
console.log('recording level', LEVEL);

let outcome = 'timeout';
let diagT = 0;
const DIAG = process.env.DIAG === '1';
while (rec() < SECONDS) {
  const st = await evaluate(`(() => {
    const g = window.__deflect.game;
    const kinds = {};
    for (const e of g.enemies) if (!e.dead) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
    return { mode: g.mode, score: g.score, hearts: g.hearts, hits: g.hits,
             enemies: g.enemies.filter(e => !e.dead).length, combo: Math.floor(g.combo),
             kills: g.kills || null, kinds };
  })()`);
  if (DIAG && rec() - diagT > 2.5) {
    diagT = rec();
    console.log(rec().toFixed(0).padStart(3) + 's', st.mode, 'hp', st.hearts,
      'hits', st.hits, 'score', st.score, 'combo', st.combo, JSON.stringify(st.kinds));
  }
  if (st.mode === 'clear') { outcome = 'clear'; await sleep(3600); break; }
  if (st.mode === 'dead') { outcome = 'dead'; await sleep(1500); break; }
  if (st.mode === 'paused') { outcome = 'paused'; break; }
  await sleep(150);
}
const final = await evaluate(`(() => { const g = window.__deflect.game;
  return { score: g.score, hearts: g.hearts, hits: g.hits, maxCombo: g.maxCombo, charge: g.charge,
           botRuns: window.__botRuns || 0, botErr: window.__botErr || null, c: window.__c || null,
           left: g.enemies.filter(e => !e.dead).map(e => ({ k: e.kind, d: Math.round(Math.hypot(e.x - g.cx, e.y - g.cy)), st: e.state })),
           waves: g.waveStates.map(w => ({ t: w.wave.type, n: w.wave.count, s: w.spawned })) }; })()`);

await sleep(700);
if (!NOVIDEO) await send('Page.stopScreencast');
sock.close();
chrome.kill('SIGKILL');

console.log('outcome:', outcome, JSON.stringify(final), 'frames:', frames.length);
if (NOVIDEO) { console.log('(no video)'); process.exit(0); }
if (frames.length < 40) { console.error('not enough frames'); process.exit(1); }

let list = '';
const avg = (frames[frames.length - 1].t - frames[0].t) / (frames.length - 1);
for (let i = 0; i < frames.length; i++) {
  const next = i + 1 < frames.length ? frames[i + 1].t : frames[i].t + avg;
  const dur = Math.max(0.008, Math.min(0.4, next - frames[i].t));
  list += `file '${process.cwd()}/${frames[i].file}'\nduration ${dur.toFixed(4)}\n`;
}
list += `file '${process.cwd()}/${frames[frames.length - 1].file}'\n`;
writeFileSync(`${DIR}/list.txt`, list);

execFileSync('ffmpeg', [
  '-y', '-f', 'concat', '-safe', '0', '-i', `${DIR}/list.txt`,
  '-vf', 'fps=30,scale=720:-2:flags=lanczos,format=yuv420p',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-movflags', '+faststart',
  OUT,
], { stdio: 'inherit' });

rmSync(`${DIR}/frames`, { recursive: true, force: true });
console.log('wrote', OUT);
