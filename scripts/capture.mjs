/**
 * Records real gameplay to an mp4 by driving the game with CDP and capturing
 * the page as a screencast. No mocking: it clicks the actual title button,
 * plays by aiming the shield at incoming fire, advances past the clear screen
 * and films a boss fight.
 *
 * usage: bun scripts/capture.mjs <url> <out.mp4> [seconds]
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, readdirSync } from 'node:fs';

const URL_ = process.argv[2] ?? 'http://127.0.0.1:8123/';
const OUT = process.argv[3] ?? 'release/deflect-gameplay.mp4';
const SECONDS = Number(process.argv[4] ?? 54);
const BOSS_AT = SECONDS * 0.66;

const DIR = '.tmp/cap';
rmSync(DIR, { recursive: true, force: true });
mkdirSync(`${DIR}/frames`, { recursive: true });

const PORT = 9453;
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

const moveTo = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 });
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

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Page.navigate', { url: URL_ });
await sleep(2600);

await send('Page.startScreencast', { format: 'jpeg', quality: 78, maxWidth: 760, maxHeight: 1688, everyNthFrame: 1 });

const t0 = Date.now();
const rec = () => (Date.now() - t0) / 1000;

await clickButton('btn-continue');
console.log('level 1 started');

const START = Number(process.env.START || 0);
if (START) {
  await evaluate(`window.__deflect.startLevel(${START})`);
  console.log('jumped to level', START);
  await sleep(900);
}

let bossStarted = false;
let lastAdvance = 0;
let kills = 0;

while (rec() < SECONDS) {
  const state = await evaluate(`(() => {
    const g = window.__deflect && window.__deflect.game;
    if (!g) return null;
    const cx = g.cx, cy = g.cy, R = g.R;
    let urgent = null, urgentD = 1e9;
    for (const b of g.bullets) {
      if (!b.hostile) continue;
      const closing = (cx - b.x) * b.vx + (cy - b.y) * b.vy;
      if (closing <= 0) continue;
      const d = Math.hypot(b.x - cx, b.y - cy);
      if (d < urgentD) { urgentD = d; urgent = b; }
    }
    let target = null;
    if (urgent) target = { x: urgent.x, y: urgent.y };
    else {
      let ed = 1e9;
      for (const en of g.enemies) {
        if (en.dead) continue;
        const d = Math.hypot(en.x - cx, en.y - cy);
        if (d < ed) { ed = d; target = { x: en.x, y: en.y }; }
      }
    }
    return {
      mode: g.mode, cx, cy, R,
      level: g.level, score: g.score, combo: Math.floor(g.combo),
      hearts: g.hearts, enemies: g.enemies.length,
      target,
    };
  })()`);

  if (!state) { await sleep(100); continue; }
  kills = state.score;

  if (state.mode === 'clear' || state.mode === 'dead') {
    // hold on the results screen for a beat, then move on
    if (rec() - lastAdvance > 2.6) {
      lastAdvance = rec();
      if (!(await clickButton('btn-next'))) await clickButton('btn-restart');
      console.log('advanced past', state.mode, 'at', rec().toFixed(1) + 's');
    }
  } else if (state.mode === 'playing') {
    if (!bossStarted && rec() > BOSS_AT) {
      bossStarted = true;
      await evaluate('window.__deflect.startLevel(10)');
      console.log('boss level at', rec().toFixed(1) + 's');
      await sleep(700);
      continue;
    }
    if (state.target) {
      const a = Math.atan2(state.target.y - state.cy, state.target.x - state.cx);
      await moveTo(
        state.cx + Math.cos(a) * state.R * 0.75,
        state.cy + Math.sin(a) * state.R * 0.75,
      );
    }
  }
  await sleep(26);
}

await sleep(900);
await send('Page.stopScreencast');
sock.close();
chrome.kill('SIGKILL');

console.log(`frames: ${frames.length}  score: ${kills}  span: ${rec().toFixed(1)}s`);
if (frames.length < 60) { console.error('not enough frames'); process.exit(1); }

// Variable-rate frames → concat list with exact durations.
let list = '';
const avg = (frames[frames.length - 1].t - frames[0].t) / (frames.length - 1);
for (let i = 0; i < frames.length; i++) {
  const next = i + 1 < frames.length ? frames[i + 1].t : frames[i].t + avg;
  const dur = Math.max(0.008, Math.min(0.4, next - frames[i].t));
  list += `file '${process.cwd()}/${frames[i].file}'\nduration ${dur.toFixed(4)}\n`;
}
list += `file '${process.cwd()}/${frames[frames.length - 1].file}'\n`;
writeFileSync(`${DIR}/list.txt`, list);

mkdirSync('release', { recursive: true });
execFileSync('ffmpeg', [
  '-y', '-f', 'concat', '-safe', '0', '-i', `${DIR}/list.txt`,
  '-vf', 'fps=30,scale=720:-2:flags=lanczos,format=yuv420p',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-movflags', '+faststart',
  OUT,
], { stdio: 'inherit' });

rmSync(`${DIR}/frames`, { recursive: true, force: true });
console.log('wrote', OUT, 'release entries:', readdirSync('release').length);
