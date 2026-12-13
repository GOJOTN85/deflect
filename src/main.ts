import './style.css';
import { Game } from './game/game';
import type { HudState, LevelResult, PowerId } from './game/game';
import { sfx } from './game/audio';
import { loadSave, persist, totalStars } from './game/save';
import type { SaveData } from './game/save';
import { BIOMES, buildLevel, LEVEL_COUNT } from './game/levels';
import { formatScore } from './game/util';

/* ---------------------------------------------------------------- */
/*  element helpers                                                  */
/* ---------------------------------------------------------------- */

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node as T;
}

const canvas = el<HTMLCanvasElement>('game');
const ctx = canvas.getContext('2d', { alpha: false })!;

/* ---------------------------------------------------------------- */
/*  state                                                            */
/* ---------------------------------------------------------------- */

let save: SaveData = loadSave();
const game = new Game();
let activeLevel = 1;

const screens = {
  title: el('screen-title'),
  levels: el('screen-levels'),
  help: el('screen-help'),
};
const overlays = {
  pause: el('overlay-pause'),
  clear: el('overlay-clear'),
  dead: el('overlay-dead'),
};
const hud = el('hud');

const POWER_CHIP: Record<PowerId, string> = {
  wide: 'WIDE',
  slow: 'SLOW-MO',
  twin: 'TWIN',
  heal: 'HEAL',
  nova: 'NOVA',
};
const POWER_CHIP_COLOR: Record<PowerId, string> = {
  wide: '#67e8f9',
  slow: '#93c5fd',
  twin: '#f0abfc',
  heal: '#4ade80',
  nova: '#fbbf24',
};

/* ---------------------------------------------------------------- */
/*  canvas sizing                                                    */
/* ---------------------------------------------------------------- */

let dpr = 1;

function fit() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  game.resize(w, h);
}

/* ---------------------------------------------------------------- */
/*  screen plumbing                                                  */
/* ---------------------------------------------------------------- */

function showOnly(target: 'title' | 'levels' | 'help' | 'none') {
  for (const key of Object.keys(screens) as (keyof typeof screens)[]) {
    screens[key].classList.toggle('hidden', key !== target);
  }
  hud.classList.toggle('hidden', target !== 'none');
}

function hideOverlays() {
  for (const o of Object.values(overlays)) o.classList.add('hidden');
}

function applyBiome(levelIndex: number) {
  const lv = buildLevel(levelIndex);
  const root = document.documentElement;
  root.style.setProperty('--accent', lv.biome.accent);
  root.style.setProperty('--accent2', lv.biome.accent2);
  root.style.setProperty('--bg', lv.biome.bg);
}

/* ---------------------------------------------------------------- */
/*  title                                                            */
/* ---------------------------------------------------------------- */

function refreshTitle() {
  const next = Math.min(LEVEL_COUNT, Math.max(1, save.unlocked));
  el('btn-continue-sub').textContent = `LEVEL ${String(next).padStart(2, '0')} · ${buildLevel(next).name}`;
  el('title-stars').textContent = `★ ${totalStars(save)} / ${LEVEL_COUNT * 3}`;
  el('btn-sound').textContent = `SOUND: ${save.muted ? 'OFF' : 'ON'}`;
  applyBiome(next);
}

function goTitle() {
  game.quit();
  hideOverlays();
  showOnly('title');
  refreshTitle();
}

/* ---------------------------------------------------------------- */
/*  level select                                                     */
/* ---------------------------------------------------------------- */

function renderLevels() {
  const list = el('level-list');
  list.innerHTML = '';
  el('levels-stars').textContent = `★ ${totalStars(save)}`;

  for (let b = 0; b < BIOMES.length; b++) {
    const biome = BIOMES[b];
    const head = document.createElement('div');
    head.className = 'biome-head';
    head.style.setProperty('--bc', biome.accent2);
    const h3 = document.createElement('h3');
    h3.textContent = biome.name;
    const span = document.createElement('span');
    span.textContent = `${b * 12 + 1}–${b * 12 + 12}`;
    head.append(h3, span);
    list.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'level-grid';

    for (let k = 0; k < 12; k++) {
      const idx = b * 12 + k + 1;
      const lv = buildLevel(idx);
      const stars = save.stars[idx] ?? 0;
      const locked = idx > save.unlocked;
      const btn = document.createElement('button');
      btn.className = 'cell';
      if (locked) btn.classList.add('locked');
      if (stars > 0) btn.classList.add('done');
      if (idx % 10 === 0) btn.classList.add('boss');
      if (idx === Math.min(save.unlocked, LEVEL_COUNT)) btn.classList.add('current');
      btn.innerHTML =
        `<span class="n">${String(idx).padStart(2, '0')}</span>` +
        (locked ? '' : `<span class="st">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>`);
      btn.setAttribute('aria-label', `Level ${idx} ${lv.name}${locked ? ' locked' : ''}`);
      if (!locked) {
        btn.addEventListener('click', () => {
          sfx.click();
          startLevel(idx);
        });
      }
      grid.appendChild(btn);
    }
    list.appendChild(grid);
  }
}

/* ---------------------------------------------------------------- */
/*  gameplay                                                         */
/* ---------------------------------------------------------------- */

let bannerTimer = 0;

function showBanner(idx: number) {
  const lv = buildLevel(idx);
  const banner = el('banner');
  el('banner-kicker').textContent = lv.boss ? `BOSS · LEVEL ${String(idx).padStart(2, '0')}` : `LEVEL ${String(idx).padStart(2, '0')}`;
  el('banner-name').textContent = lv.name;
  banner.classList.remove('hidden');
  // restart the CSS animation
  banner.style.animation = 'none';
  void banner.offsetWidth;
  banner.style.animation = '';
  window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => banner.classList.add('hidden'), 2100);
}

function startLevel(idx: number) {
  activeLevel = Math.max(1, Math.min(LEVEL_COUNT, idx));
  hideOverlays();
  showOnly('none');
  applyBiome(activeLevel);
  sfx.resume();
  game.start(activeLevel);
  resetHudCache();
  showBanner(activeLevel);
}

function nextLevel() {
  if (activeLevel >= LEVEL_COUNT) {
    goTitle();
    return;
  }
  startLevel(activeLevel + 1);
}

/* ---------------------------------------------------------------- */
/*  HUD                                                              */
/* ---------------------------------------------------------------- */

let hudSig = '';
let heartSig = '';
let chipSig = '';
let starsShown = 0;
const scoreEl = el('hud-score');
const multEl = el('hud-mult');
const heartsEl = el('hearts');
const progressEl = el('hud-progress');
const chargeEl = el('hud-charge');
const chargeWrap = el('hud-charge-wrap');
const bashPill = el('hud-bash');
const bashFill = el('hud-bash-fill');
const bossBar = el('boss-bar');
const bossFill = el('boss-fill');
const chipsEl = el('effect-chips');
const levelNumEl = el('hud-level-num');
const biomeEl = el('hud-biome');

function resetHudCache() {
  hudSig = '';
  heartSig = '';
  chipSig = '';
  starsShown = 0;
}

function renderHearts(h: HudState) {
  const sig = `${h.hearts}/${h.maxHearts}`;
  if (sig === heartSig) return;
  heartSig = sig;
  if (heartsEl.childElementCount !== h.maxHearts) {
    heartsEl.innerHTML = '';
    for (let i = 0; i < h.maxHearts; i++) {
      const d = document.createElement('i');
      d.className = 'heart';
      heartsEl.appendChild(d);
    }
  }
  Array.from(heartsEl.children).forEach((node, i) => {
    node.classList.toggle('off', i >= h.hearts);
  });
}

function renderChips(h: HudState) {
  const sig = h.effects.map((e) => e.id).join(',');
  if (sig !== chipSig) {
    chipSig = sig;
    chipsEl.innerHTML = '';
    for (const e of h.effects) {
      const span = document.createElement('span');
      span.className = 'chip';
      span.style.color = POWER_CHIP_COLOR[e.id];
      span.textContent = POWER_CHIP[e.id];
      chipsEl.appendChild(span);
    }
  }
}

function updateHud() {
  if (game.mode === 'idle') return;
  const h = game.hud();
  const sig = `${h.level}|${h.hearts}|${h.score}|${h.combo}|${h.multiplier}|${h.overcharged}|${h.bossVisible}|${h.progress.toFixed(3)}`;
  if (sig !== hudSig) {
    hudSig = sig;
    scoreEl.textContent = formatScore(h.score);
    multEl.classList.toggle('hidden', h.multiplier <= 1);
    multEl.textContent = `×${h.multiplier}`;
    levelNumEl.textContent = String(h.level).padStart(2, '0');
    biomeEl.textContent = h.biome;
    progressEl.style.width = `${(h.progress * 100).toFixed(1)}%`;
    bossBar.classList.toggle('hidden', !h.bossVisible);
    if (h.bossVisible) bossFill.style.width = `${(h.bossHp * 100).toFixed(1)}%`;
    renderHearts(h);
    renderChips(h);
  }
  chargeEl.style.width = `${(h.charge * 100).toFixed(1)}%`;
  chargeWrap.classList.toggle('full', h.overcharged);
  bashFill.style.width = `${((1 - h.bashCd / 2.8) * 100).toFixed(1)}%`;
  bashPill.classList.toggle('ready', h.bashReady);
}

/* ---------------------------------------------------------------- */
/*  results                                                          */
/* ---------------------------------------------------------------- */

function recordResult(r: LevelResult) {
  if (!r.victory) return;
  const prevStars = save.stars[r.level] ?? 0;
  save.stars[r.level] = Math.max(prevStars, r.stars);
  save.best[r.level] = Math.max(save.best[r.level] ?? 0, r.score);
  save.totalScore += r.score;
  if (r.level >= save.unlocked) {
    save.unlocked = Math.min(LEVEL_COUNT + 1, r.level + 1);
  }
  persist(save);
}

function showClear(r: LevelResult) {
  recordResult(r);
  const lv = buildLevel(r.level);
  el('clear-title').textContent = `${String(r.level).padStart(2, '0')} · ${lv.name}`;
  el('clear-score').textContent = formatScore(r.score);
  el('clear-combo').textContent = `×${r.maxCombo}`;
  el('clear-time').textContent = `${r.time.toFixed(1)}s`;

  const wrap = el('clear-stars');
  wrap.innerHTML = '';
  starsShown = 0;
  for (let i = 0; i < 3; i++) {
    const s = document.createElement('span');
    s.textContent = '★';
    wrap.appendChild(s);
  }
  for (let i = 0; i < r.stars; i++) {
    window.setTimeout(() => {
      const node = wrap.children[i];
      if (node) node.classList.add('on');
      sfx.star(i);
    }, 260 + i * 210);
  }

  el<HTMLButtonElement>('btn-next').textContent = r.level >= LEVEL_COUNT ? 'FINISH' : 'NEXT LEVEL';
  showOnly('none');
  hud.classList.add('hidden');
  overlays.clear.classList.remove('hidden');
}

function showDead(r: LevelResult) {
  const lv = buildLevel(r.level);
  el('dead-title').textContent = `${String(r.level).padStart(2, '0')} · ${lv.name}`;
  el('dead-score').textContent = formatScore(r.score);
  el('dead-combo').textContent = `×${r.maxCombo}`;
  hud.classList.add('hidden');
  overlays.dead.classList.remove('hidden');
}

game.onClear = showClear;
game.onDead = showDead;

/* ---------------------------------------------------------------- */
/*  input                                                            */
/* ---------------------------------------------------------------- */

function pointerPos(e: PointerEvent) {
  const rect = canvas.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

// A quick tap (no drag) fires the shield bash; a drag still just aims.
let tapAt = 0;
let tapX = 0;
let tapY = 0;
let tapMoved = false;
const TAP_MS = 280;
const TAP_SLOP = 16;

canvas.addEventListener('pointerdown', (e) => {
  sfx.resume();
  if (e.pointerType === 'touch' || e.buttons === 1) {
    const p = pointerPos(e);
    game.pointerDown(p.x, p.y);
    canvas.setPointerCapture?.(e.pointerId);
    tapAt = performance.now();
    tapX = p.x;
    tapY = p.y;
    tapMoved = false;
  }
});

canvas.addEventListener('pointermove', (e) => {
  const p = pointerPos(e);
  if (tapAt && Math.hypot(p.x - tapX, p.y - tapY) > TAP_SLOP) tapMoved = true;
  if (e.pointerType === 'mouse' && !game.hasPointer) {
    // desktop: the shield follows the mouse without needing a held button
    game.hasPointer = true;
    game.pointerDown(p.x, p.y);
    return;
  }
  game.pointerMove(p.x, p.y);
});

canvas.addEventListener('pointerup', (e) => {
  if (tapAt && !tapMoved && performance.now() - tapAt < TAP_MS) game.shieldBash();
  tapAt = 0;
  if (e.pointerType === 'mouse') return;
  game.pointerUp();
});

canvas.addEventListener('pointercancel', () => {
  tapAt = 0;
  game.pointerUp();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

/* ---------------------------------------------------------------- */
/*  pause                                                            */
/* ---------------------------------------------------------------- */

function pauseGame() {
  if (game.mode !== 'playing') return;
  game.pause();
  overlays.pause.classList.remove('hidden');
}

function resumeGame() {
  if (game.mode !== 'paused') return;
  overlays.pause.classList.add('hidden');
  game.resume();
}

/* ---------------------------------------------------------------- */
/*  buttons                                                          */
/* ---------------------------------------------------------------- */

el('btn-continue').addEventListener('click', () => {
  sfx.click();
  startLevel(Math.min(LEVEL_COUNT, Math.max(1, save.unlocked)));
});
el('btn-levels').addEventListener('click', () => {
  sfx.click();
  renderLevels();
  showOnly('levels');
});
el('btn-levels-back').addEventListener('click', () => {
  sfx.click();
  goTitle();
});
el('btn-help').addEventListener('click', () => {
  sfx.click();
  showOnly('help');
});
el('btn-help-back').addEventListener('click', () => {
  sfx.click();
  goTitle();
});
el('btn-sound').addEventListener('click', () => {
  save.muted = !save.muted;
  persist(save);
  sfx.setMuted(save.muted);
  sfx.resume();
  refreshTitle();
  if (!save.muted) sfx.click();
});

el('btn-pause').addEventListener('click', () => {
  sfx.click();
  pauseGame();
});
el('btn-resume').addEventListener('click', () => {
  sfx.click();
  resumeGame();
});
el('btn-restart').addEventListener('click', () => {
  sfx.click();
  hideOverlays();
  startLevel(activeLevel);
});
el('btn-quit').addEventListener('click', () => {
  sfx.click();
  hideOverlays();
  goTitle();
});

el('btn-next').addEventListener('click', () => {
  sfx.click();
  hideOverlays();
  nextLevel();
});
el('btn-clear-retry').addEventListener('click', () => {
  sfx.click();
  hideOverlays();
  startLevel(activeLevel);
});
el('btn-clear-quit').addEventListener('click', () => {
  sfx.click();
  hideOverlays();
  goTitle();
});
el('btn-dead-retry').addEventListener('click', () => {
  sfx.click();
  hideOverlays();
  startLevel(activeLevel);
});
el('btn-dead-quit').addEventListener('click', () => {
  sfx.click();
  hideOverlays();
  goTitle();
});

/* ---------------------------------------------------------------- */
/*  loop                                                             */
/* ---------------------------------------------------------------- */

let last = performance.now();

function frame(now: number) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;

  game.update(dt);
  if (game.mode === 'idle') {
    game.renderAttract(ctx, dt);
  } else {
    game.render(ctx);
  }
  updateHud();

  requestAnimationFrame(frame);
}

/* ---------------------------------------------------------------- */
/*  boot                                                             */
/* ---------------------------------------------------------------- */

window.addEventListener('resize', fit);
window.addEventListener('orientationchange', () => window.setTimeout(fit, 120));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseGame();
});

// Exposed for automated smoke tests and in-browser debugging.
(window as unknown as Record<string, unknown>).__deflect = {
  game,
  get save() {
    return save;
  },
  startLevel,
};

fit();
sfx.setMuted(save.muted);
refreshTitle();
showOnly('title');
requestAnimationFrame((t) => {
  last = t;
  frame(t);
});
