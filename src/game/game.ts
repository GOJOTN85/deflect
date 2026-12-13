import { Background } from './background';
import { drawGlow, Floaters, Particles, Shake, Shockwaves } from './fx';
import { buildLevel, LEVEL_COUNT } from './levels';
import type { EnemyKind, LevelDef, Wave } from './levels';
import { sfx } from './audio';
import { angleDiff, clamp, dist, mulberry32, rand, rgba, TAU } from './util';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export type Mode = 'idle' | 'playing' | 'paused' | 'dead' | 'clear';

export type PowerId = 'wide' | 'slow' | 'twin' | 'heal' | 'nova';

export interface LevelResult {
  level: number;
  score: number;
  stars: number;
  hits: number;
  maxCombo: number;
  time: number;
  victory: boolean;
}

export interface HudState {
  level: number;
  levelName: string;
  biome: string;
  hearts: number;
  maxHearts: number;
  score: number;
  combo: number;
  multiplier: number;
  charge: number;
  overcharged: boolean;
  progress: number;
  bossHp: number;
  bossVisible: boolean;
  bashCd: number;
  bashReady: boolean;
  effects: { id: PowerId; t: number; max: number }[];
}

interface Bullet {
  x: number; y: number;
  px: number; py: number;
  vx: number; vy: number;
  r: number;
  hostile: boolean;
  friendly: boolean;
  color: string;
  dmg: number;
  life: number;
  pierce: number;
  /** radians per second the flight path bends; 0 = straight */
  curve: number;
  trail: number[];
  spin: number;
}

interface Enemy {
  kind: EnemyKind;
  x: number; y: number;
  vx: number; vy: number;
  r: number;
  hp: number;
  maxHp: number;
  ang: number;
  standoff: number;
  fireCd: number;
  flash: number;
  t: number;
  rot: number;
  state: 'enter' | 'hold' | 'dash' | 'leave';
  stateT: number;
  dead: boolean;
  dashVX: number;
  dashVY: number;
  bossAng: number;
  bossMode: number;
  bossCd: number;
  bossEnraged: boolean;
  bossPhase: number;
  parryCd: number;

  /* --- tactical layer --- */
  /** angle around the core this enemy wants to own, so the pack encircles */
  slot: number;
  /** seconds its firing line has been covered by the shield */
  blocked: number;
  /** seconds it has been waiting for an opening to fire */
  hold: number;
  /** does it wait for the player to look away, or fire on the clock? */
  smart: boolean;
  /** reposition cooldown after a flank */
  flankCd: number;
  /** lancer charge-up, 0..1 */
  aim: number;
  /** charger aborts used on feints */
  feints: number;
  /** telegraphed squad volley countdown */
  volley: number;
  /** phase offset for drift/jink so a pack never moves in lockstep */
  seed: number;
}

interface Pickup {
  x: number; y: number;
  vx: number; vy: number;
  type: PowerId;
  t: number;
  life: number;
}

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const MAX_HEARTS = 5;
const START_HEARTS = 3;
const BASE_SPAN = 1.16;
const WIDE_SPAN = 1.92;
const COMBO_WINDOW = 4.0;
const CHARGE_PER_DEFLECT = 0.05;
const OVERCHARGE_TIME = 6.5;

// shield combat
const AIM_BLEND = 0.66;      // how much a deflection follows where you point
const PARRY_CD = 0.75;       // per-enemy breather so a parry cannot machine-gun
const BASH_CD = 2.8;         // active ability cooldown
const BASH_ARC = 0.42;       // extra half-angle the bash sweeps beyond the shield
const BASH_REACH = 0.26;     // reach beyond the shield, as a fraction of R
const BASH_DMG = 2;
const BASH_CHARGE = 0.1;
const INVULN = 1.15;         // base grace after a hit, shrinks with difficulty

// enemy intelligence
const GOLDEN = 2.399963;     // slot spread: consecutive spawns never share a side
const FLANK_HOLD = 0.85;     // seconds pinned before a shooter repositions
const HOLD_FIRE_MAX = 2.1;   // a waiting enemy gives up and fires anyway
const LANCER_AIM = 0.95;     // telegraph before the piercing shot
const VOLLEY_TELEGRAPH = 0.55;
const VOLLEY_MIN_GAP = 1.9;  // radians between volley partners

const POWER_COLOR: Record<PowerId, string> = {
  wide: '#67e8f9',
  slow: '#93c5fd',
  twin: '#f0abfc',
  heal: '#4ade80',
  nova: '#fbbf24',
};

const POWER_LABEL: Record<PowerId, string> = {
  wide: 'WIDE SHIELD',
  slow: 'TIME DILATION',
  twin: 'TWIN SHIELD',
  heal: 'REPAIR',
  nova: 'NOVA',
};

const POWER_TIME: Record<PowerId, number> = {
  wide: 10,
  slow: 6,
  twin: 12,
  heal: 0,
  nova: 0,
};

/* ------------------------------------------------------------------ */
/*  Game                                                               */
/* ------------------------------------------------------------------ */

export class Game {
  w = 400;
  h = 800;
  cx = 200;
  cy = 400;
  R = 170;
  shieldR = 110;
  coreR = 16;
  shieldThick = 12;

  bg = new Background();
  particles = new Particles(1000);
  shocks = new Shockwaves(44);
  floaters = new Floaters(34);
  shake = new Shake();

  mode: Mode = 'idle';
  level: LevelDef | null = null;

  // player
  angle = -Math.PI / 2;
  targetAngle = -Math.PI / 2;
  hearts = START_HEARTS;
  invuln = 0;
  charge = 0;
  overcharge = 0;
  hits = 0;
  hasPointer = false;
  pointerX = 0;
  pointerY = 0;
  bashCd = 0;
  bashAnim = 0;
  bossKilled = false;

  // world
  bullets: Bullet[] = [];
  enemies: Enemy[] = [];
  pickups: Pickup[] = [];
  effects = new Map<PowerId, number>();

  // meta
  score = 0;
  combo = 0;
  maxCombo = 0;
  comboTimer = 0;
  levelTime = 0;
  waveStates: { wave: Wave; spawned: number }[] = [];
  boss: Enemy | null = null;
  clearTimer = -1;
  pulse = 0;
  damageFlash = 0;
  shieldFlash = 0;
  timeScale = 1;
  slowVisual = 0;
  drift = 0;

  // squad brain
  private slotCursor = 0;
  private volleyCd = 5.5;

  onClear: (r: LevelResult) => void = () => {};
  onDead: (r: LevelResult) => void = () => {};

  constructor() {
    this.resize(400, 800);
  }

  /* ---------------- geometry ---------------- */

  resize(w: number, h: number) {
    const oldR = this.R;
    const oldCx = this.cx;
    const oldCy = this.cy;
    this.w = w;
    this.h = h;
    this.cx = w / 2;
    this.cy = h / 2;
    this.R = Math.min(w * 0.455, h * 0.335);
    this.shieldR = this.R * 0.635;
    this.shieldThick = Math.max(9, this.R * 0.062);
    this.coreR = Math.max(13, this.R * 0.092);
    this.bg.resize(w, h);

    if (oldR > 0 && this.mode !== 'idle') {
      const k = this.R / oldR;
      const dx = this.cx - oldCx;
      const dy = this.cy - oldCy;
      const move = (o: { x: number; y: number }) => {
        o.x = (o.x - oldCx) * k + this.cx;
        o.y = (o.y - oldCy) * k + this.cy;
      };
      this.enemies.forEach(move);
      this.bullets.forEach(move);
      this.pickups.forEach(move);
    }
  }

  /* ---------------- lifecycle ---------------- */

  start(levelIndex: number) {
    const lv = buildLevel(Math.max(1, Math.min(LEVEL_COUNT, levelIndex)));
    this.level = lv;
    this.mode = 'playing';
    this.hearts = START_HEARTS;
    this.invuln = 1.2;
    this.charge = 0;
    this.overcharge = 0;
    this.hits = 0;
    this.bashCd = 0;
    this.bashAnim = 0;
    this.bossKilled = false;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.levelTime = 0;
    this.clearTimer = -1;
    this.angle = -Math.PI / 2;
    this.targetAngle = -Math.PI / 2;
    this.bullets = [];
    this.enemies = [];
    this.pickups = [];
    this.effects.clear();
    this.boss = null;
    this.slotCursor = 0;
    this.volleyCd = 5.5;
    this.timeScale = 1;
    this.damageFlash = 0;
    this.shieldFlash = 0;
    this.particles.clear();
    this.shocks.clear();
    this.floaters.clear();
    this.shake.reset();
    this.waveStates = lv.waves.map((wave) => ({ wave, spawned: 0 }));

    this.pulse = 1;
    this.shocks.spawn(this.cx, this.cy, this.R, rgba(lv.biome.accent, 1), 0.7, 3);
    this.particles.burst(this.cx, this.cy, 26, {
      color: [lv.biome.accent, lv.biome.accent2],
      speed: 240,
      life: 0.7,
      size: 3,
    });
  }

  pause() {
    if (this.mode === 'playing') this.mode = 'paused';
  }

  resume() {
    if (this.mode === 'paused') this.mode = 'playing';
  }

  quit() {
    this.mode = 'idle';
    this.level = null;
  }

  restart() {
    if (this.level) this.start(this.level.index);
  }

  /* ---------------- input ---------------- */

  pointerDown(x: number, y: number) {
    this.hasPointer = true;
    this.pointerX = x;
    this.pointerY = y;
    this.aimAt(x, y);
  }

  pointerMove(x: number, y: number) {
    if (!this.hasPointer) return;
    this.pointerX = x;
    this.pointerY = y;
    this.aimAt(x, y);
  }

  pointerUp() {
    this.hasPointer = false;
  }

  private aimAt(x: number, y: number) {
    const dx = x - this.cx;
    const dy = y - this.cy;
    if (Math.hypot(dx, dy) < this.R * 0.14) return;
    this.targetAngle = Math.atan2(dy, dx);
  }

  /* ---------------- update ---------------- */

  update(dt: number) {
    const d = Math.min(dt, 1 / 30);
    this.pulse = Math.max(0, this.pulse - d * 1.6);
    this.shake.update(d);
    this.bg.update(d);

    if (this.mode === 'playing' && this.level) {
      this.timeScale = this.effects.has('slow') ? 0.45 : 1;
      this.simulate(d);
    } else if (this.mode === 'dead' || this.mode === 'clear') {
      this.timeScale = 1;
      this.particles.update(d, 0.5);
      this.shocks.update(d, 0.5);
      this.floaters.update(d, 0.5);
      this.bullets.forEach((b) => {
        b.x += b.vx * d * 0.4;
        b.y += b.vy * d * 0.4;
        b.life -= d;
      });
      this.bullets = this.bullets.filter((b) => b.life > 0);
    }
    this.slowVisual += ((this.effects.has('slow') ? 1 : 0) - this.slowVisual) * Math.min(1, d * 6);
  }

  private simulate(dt: number) {
    const lv = this.level!;
    const ts = this.timeScale;
    const dt2 = dt * ts;
    this.levelTime += dt;

    // effects timers run on real time so power-ups don't extend in slow-mo
    for (const [k, t] of [...this.effects]) {
      const nt = t - dt;
      if (nt <= 0) this.effects.delete(k);
      else this.effects.set(k, nt);
    }

    if (this.overcharge > 0) {
      this.overcharge = Math.max(0, this.overcharge - dt);
      if (this.overcharge === 0) {
        this.charge = 0;
        this.floaters.spawn(this.cx, this.cy - this.coreR - 26, 'OVERCHARGE ENDED', lv.biome.accent2, 13);
      }
    }

    // shield aim
    const span = this.effects.has('wide') ? WIDE_SPAN : BASE_SPAN;
    const maxStep = (18 + this.pulse * 20) * dt;
    const diff = angleDiff(this.targetAngle, this.angle);
    this.angle += clamp(diff, -maxStep, maxStep);
    if (this.angle > Math.PI) this.angle -= TAU;
    if (this.angle < -Math.PI) this.angle += TAU;

    if (this.bashCd > 0) this.bashCd = Math.max(0, this.bashCd - dt);
    if (this.bashAnim > 0) this.bashAnim = Math.max(0, this.bashAnim - dt * 3.2);
    if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - dt);
    if (this.shieldFlash > 0) this.shieldFlash = Math.max(0, this.shieldFlash - dt * 4);
    if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - dt * 2.4);

    // combo decay
    if (this.combo > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = Math.max(0, this.combo - dt * 9);
        if (this.combo < 1) this.combo = 0;
      }
    }

    this.spawnWaves();
    this.updateEnemies(dt2);
    this.updateBullets(dt2, span);
    this.updatePickups(dt2);

    this.particles.update(dt, ts);
    this.shocks.update(dt, ts);
    this.floaters.update(dt, ts);

    // completion
    if (this.clearTimer < 0) {
      const allSpawned = this.waveStates.every((ws) => ws.spawned >= ws.wave.count);
      const bossDead = !lv.boss || this.bossKilled;
      if (allSpawned && this.enemies.length === 0 && bossDead) {
        this.clearTimer = 0.75;
        this.pulse = 1;
      }
    } else {
      this.clearTimer -= dt;
      if (this.clearTimer <= 0) this.finishLevel(true);
    }
  }

  private spawnWaves() {
    for (const ws of this.waveStates) {
      if (ws.spawned >= ws.wave.count) continue;
      const at = ws.wave.delay + ws.spawned * ws.wave.gap;
      if (this.levelTime >= at) {
        this.spawnEnemy(ws.wave.type);
        ws.spawned++;
      }
    }
  }

  /* ---------------- enemies ---------------- */

  private makeEnemy(kind: EnemyKind, x: number, y: number): Enemy {
    const d = this.level!.difficulty;
    // golden-angle slots: every new arrival owns a different sector, so the
    // pack surrounds the core instead of queueing up on one side
    const slot = this.slotCursor++ * GOLDEN + rand(-0.16, 0.16);
    const base: Enemy = {
      kind, x, y, vx: 0, vy: 0, r: 14, hp: 1, maxHp: 1,
      ang: Math.atan2(y - this.cy, x - this.cx),
      standoff: this.R * 0.7,
      fireCd: 1.2, flash: 0, t: 0, rot: 0,
      state: 'enter', stateT: 0, dead: false,
      dashVX: 0, dashVY: 0,
      bossAng: 0, bossMode: 0, bossCd: 1.5, bossEnraged: false, bossPhase: 0,
      parryCd: 0,
      slot,
      blocked: 0, hold: 0,
      smart: Math.random() < 0.25 + d * 0.6,
      flankCd: 0, aim: 0, feints: 0, volley: 0,
      seed: rand(0, TAU),
    };

    switch (kind) {
      case 'drifter':
        base.r = this.R * 0.08;
        base.hp = base.maxHp = 1;
        base.standoff = 0;
        base.smart = false;
        break;
      case 'shooter':
        base.r = this.R * 0.085;
        base.hp = base.maxHp = 1;
        base.standoff = this.R * (0.76 - d * 0.08);
        base.fireCd = 1.9 - d * 0.8;
        break;
      case 'charger':
        base.r = this.R * 0.09;
        base.hp = base.maxHp = 2;
        base.standoff = this.R * 0.86;
        base.fireCd = 1.1;
        base.smart = true;
        break;
      case 'spinner':
        base.r = this.R * 0.098;
        base.hp = base.maxHp = 2;
        base.standoff = this.R * 0.66;
        base.fireCd = 2.2 - d * 0.7;
        break;
      case 'tank':
        base.r = this.R * 0.135;
        base.hp = base.maxHp = 3;
        base.standoff = this.R * (0.62 - d * 0.05);
        base.fireCd = 2.6 - d * 0.6;
        base.smart = true;
        break;
      case 'lancer':
        // sits far out and paints you before it fires: the answer is to read
        // the beam and either bat the bolt back or bash it away
        base.r = this.R * 0.078;
        base.hp = base.maxHp = 2;
        base.standoff = this.R * 0.97;
        base.fireCd = 2.9 - d * 1.0;
        base.smart = true;
        break;
      case 'splitter':
        base.r = this.R * 0.1;
        base.hp = base.maxHp = 2;
        base.standoff = this.R * 0.6;
        base.fireCd = 2.5 - d * 0.6;
        break;
      case 'boss': {
        base.r = this.R * 0.155;
        base.hp = base.maxHp = this.level!.bossHp;
        base.standoff = this.R * 0.78;
        base.bossAng = -Math.PI / 2;
        base.fireCd = 1.4;
        base.smart = true;
        break;
      }
    }
    return base;
  }

  private spawnEnemy(kind: EnemyKind, at?: { x: number; y: number }) {
    const a = rand(0, TAU);
    const rr = this.R * (kind === 'boss' ? 0.78 : 1.16);
    const x = at ? at.x : this.cx + Math.cos(a) * rr;
    const y = at ? at.y : this.cy + Math.sin(a) * rr;
    const e = this.makeEnemy(kind, x, y);
    if (kind === 'boss') {
      this.boss = e;
      sfx.boss();
      this.shocks.spawn(this.cx, this.cy, this.R * 1.15, rgba(this.level!.biome.enemy, 0.9), 0.9, 4);
      this.floaters.spawn(this.cx, this.cy - this.R * 0.55, 'WARNING', this.level!.biome.enemy, 18);
    } else {
      this.particles.burst(x, y, 8, {
        color: [this.level!.biome.accent, '#ffffff'],
        speed: 90, life: 0.4, size: 2.4,
      });
      this.shocks.spawn(x, y, e.r * 2.6, rgba(this.level!.biome.accent, 0.6), 0.35, 2);
    }
    this.enemies.push(e);
  }

  /** is this bearing already walled off by a shield arc? */
  private shieldCovers(a: number): boolean {
    const half = (this.effects.has('wide') ? WIDE_SPAN : BASE_SPAN) / 2;
    if (Math.abs(angleDiff(a, this.angle)) < half) return true;
    if (this.effects.has('twin') && Math.abs(angleDiff(a, this.angle + Math.PI)) < half) return true;
    return false;
  }

  /** kinds that shoot down the radius, and so care where the shield is */
  private static shoots(e: Enemy): boolean {
    return e.kind === 'shooter' || e.kind === 'spinner' || e.kind === 'tank' || e.kind === 'lancer';
  }

  /**
   * Hold formation: slide around the ring toward the sector this enemy owns and
   * settle at its own standoff radius. This is what makes a pack *surround*
   * instead of piling up in one place — and it means the shield can only ever
   * answer one side of the arena.
   */
  private holdPosition(e: Enemy, dt: number, speedBoost: number) {
    const pr = Math.hypot(e.x - this.cx, e.y - this.cy) || 1;
    let pa = Math.atan2(e.y - this.cy, e.x - this.cx);
    const swing = (e.kind === 'spinner' ? 0.55 : e.kind === 'lancer' ? 0.7 : 0.95) * speedBoost;
    pa += clamp(angleDiff(e.slot, pa), -1, 1) * Math.min(1, dt * swing);
    const rr = pr + (e.standoff - pr) * Math.min(1, dt * 2.6);
    e.x = this.cx + Math.cos(pa) * rr;
    e.y = this.cy + Math.sin(pa) * rr;
  }

  /** pinned too long: swing round to the side the shield isn't covering */
  private flank(e: Enemy) {
    const here = Math.atan2(e.y - this.cy, e.x - this.cx);
    e.slot = here + Math.PI + rand(-0.45, 0.45);
    e.blocked = 0;
    e.hold = 0;
    e.flankCd = 2.2 + rand(0, 0.9);
    this.particles.burst(e.x, e.y, 7, {
      color: [this.level!.biome.accent, '#ffffff'], speed: 110, life: 0.35, size: 2.2,
    });
  }

  /**
   * Squad coordination: every few seconds two enemies on opposite sides of the
   * core telegraph together and fire on the same frame. One shield arc cannot
   * cover both, so the answer is to sweep between them as the bolts close —
   * the deflect chain the whole game is built on, at a moment you must create.
   */
  private updateVolleys(dt: number) {
    const d = this.level!.difficulty;
    let pending = false;
    for (const e of this.enemies) {
      if (e.volley <= 0) continue;
      e.volley -= dt;
      if (e.volley <= 0) {
        this.enemyFire(e);
        e.fireCd = Math.max(e.fireCd, 0.55);
        e.hold = 0;
      } else pending = true;
    }
    if (pending) return;

    this.volleyCd -= dt;
    if (this.volleyCd > 0) return;
    if (d < 0.12 || this.enemies.length < 2) { this.volleyCd = 1.5; return; }

    const pool = this.enemies.filter(
      (e) => !e.dead && e.state === 'hold' && e.volley <= 0 && Game.shoots(e) && e.kind !== 'lancer',
    );
    if (pool.length < 2) { this.volleyCd = 1.1; return; }

    const a0 = Math.atan2(pool[0].y - this.cy, pool[0].x - this.cx);
    const partner = pool.find(
      (e) => e !== pool[0] && Math.abs(angleDiff(Math.atan2(e.y - this.cy, e.x - this.cx), a0)) > VOLLEY_MIN_GAP,
    );
    pool[0].volley = VOLLEY_TELEGRAPH;
    if (partner) {
      partner.volley = VOLLEY_TELEGRAPH;
      this.volleyCd = 6.4 - d * 3.4;
    } else {
      this.volleyCd = 2.2;
    }
  }

  private updateEnemies(dt: number) {
    const lv = this.level!;
    const d = lv.difficulty;
    const speedBoost = 1 + d * 0.55;

    this.updateVolleys(dt);

    for (const e of this.enemies) {
      if (e.dead) continue;
      e.t += dt;
      e.rot += dt * (e.kind === 'spinner' ? 2.2 : 0.7);
      if (e.flash > 0) e.flash = Math.max(0, e.flash - dt * 5);
      if (e.parryCd > 0) e.parryCd = Math.max(0, e.parryCd - dt);
      if (e.flankCd > 0) e.flankCd = Math.max(0, e.flankCd - dt);

      const dx = this.cx - e.x;
      const dy = this.cy - e.y;
      const d0 = Math.hypot(dx, dy) || 1;
      const toCore = Math.atan2(dy, dx);

      this.tryParry(e, d0);

      if (e.kind === 'boss') {
        this.updateBoss(e, dt, speedBoost);
        continue;
      }

      /** bearing of the enemy as seen from the core: the direction its shots arrive from */
      const bearing = Math.atan2(e.y - this.cy, e.x - this.cx);
      const covered = this.shieldCovers(bearing);

      if (e.kind === 'drifter') {
        // shy while you're pointing at it, bold the moment you look away, plus a
        // jink so a group never arrives as a single clean wall
        const spd = (covered ? 24 : 64) * speedBoost;
        const jink = Math.sin(e.t * 3.4 + e.seed) * (covered ? 42 : 15);
        e.x += (Math.cos(toCore) * spd - Math.sin(toCore) * jink) * dt;
        e.y += (Math.sin(toCore) * spd + Math.cos(toCore) * jink) * dt;
      } else if (e.state === 'enter') {
        const spd = (e.kind === 'tank' ? 34 : e.kind === 'charger' ? 66 : 92) * speedBoost;
        e.x += (dx / d0) * spd * dt;
        e.y += (dy / d0) * spd * dt;
        if (d0 <= e.standoff + 4) {
          e.state = 'hold';
          e.fireCd = Math.min(e.fireCd, 0.45 + Math.random() * 0.5);
        }
      } else if (e.state === 'hold') {
        this.holdPosition(e, dt, speedBoost);

        if (Game.shoots(e)) {
          // how long has this one been staring at a wall?
          if (covered) e.blocked += dt;
          else e.blocked = Math.max(0, e.blocked - dt * 1.8);
          if (e.blocked > FLANK_HOLD * (1.5 - d * 0.8) && e.flankCd <= 0) this.flank(e);
        }

        if (e.kind === 'lancer') {
          if (e.aim > 0) {
            e.aim += dt / LANCER_AIM;
            if (e.aim >= 1) {
              this.enemyFire(e);
              e.aim = 0;
              e.fireCd = 2.9 - d * 1.0;
            }
          } else if (e.volley <= 0) {
            e.fireCd -= dt;
            if (e.fireCd <= 0) {
              if (covered && e.smart && e.hold < HOLD_FIRE_MAX) e.hold += dt;
              else { e.aim = 0.0001; e.hold = 0; }
            }
          }
        } else if (e.volley <= 0 && (e.kind === 'shooter' || e.kind === 'spinner' || e.kind === 'tank')) {
          e.fireCd -= dt;
          if (e.fireCd <= 0) {
            // a smart enemy would rather wait for you to look away than feed
            // your shield, so camping one shooter costs you your ammo supply
            if (covered && e.smart && e.hold < HOLD_FIRE_MAX) e.hold += dt;
            else { this.enemyFire(e); e.hold = 0; }
          } else if (!covered) {
            e.hold = Math.max(0, e.hold - dt);
          }
        }

        if (e.kind === 'charger') {
          e.fireCd -= dt * 0.35;
          if (e.fireCd <= 0) {
            // feint: it will not commit into a raised shield — it re-angles first
            if (covered && e.feints < 2 && Math.random() < 0.8) {
              e.feints++;
              e.fireCd = 0.45 + Math.random() * 0.35;
              e.slot = toCore + (Math.random() < 0.5 ? 0.8 : -0.8);
              this.particles.burst(e.x, e.y, 6, {
                color: ['#ffffff', lv.biome.enemy], speed: 90, life: 0.3, size: 2,
              });
            } else {
              e.state = 'dash';
              e.stateT = 0;
              e.feints = 0;
            }
          }
        }
      } else if (e.state === 'dash' && e.kind === 'charger') {
        if (e.stateT === 0) {
          e.dashVX = (dx / d0) * (250 + d * 110) * speedBoost;
          e.dashVY = (dy / d0) * (250 + d * 110) * speedBoost;
          this.shocks.spawn(e.x, e.y, e.r * 2.2, rgba('#ffffff', 0.7), 0.3, 2);
        }
        e.stateT += dt;
        if (e.stateT >= 0.62) {
          e.x += e.dashVX * dt;
          e.y += e.dashVY * dt;
          this.particles.spawn({
            x: e.x, y: e.y, vx: rand(-20, 20), vy: rand(-20, 20),
            life: 0.28, size: e.r * 0.5, color: lv.biome.enemy, drag: 0.9,
          });
          if (Math.hypot(this.cx - e.x, this.cy - e.y) > this.R * 1.35) {
            e.dead = true;
          }
        }
      }

      // reaching the core hurts
      if (dist(e.x, e.y, this.cx, this.cy) < this.coreR + e.r * 0.85) {
        this.damage(1);
        this.killEnemy(e, false);
      }
    }

    this.enemies = this.enemies.filter((e) => {
      if (e.dead && e === this.boss) this.boss = null;
      return !e.dead;
    });
  }

  private updateBoss(e: Enemy, dt: number, speedBoost: number) {
    const lv = this.level!;
    const d = lv.difficulty;
    const frac = e.hp / e.maxHp;

    // three stages. Each one announces itself and unlocks nastier patterns, so
    // the fight changes shape instead of being the same loop with more hp.
    const phase = frac > 0.66 ? 0 : frac > 0.33 ? 1 : 2;
    if (phase > e.bossPhase) {
      e.bossPhase = phase;
      e.bossEnraged = phase > 0;
      e.bossCd = Math.min(e.bossCd, 0.55);
      this.floaters.spawn(e.x, e.y - e.r - 24, phase === 1 ? 'ENRAGED' : 'OVERDRIVE', '#ff5d7a', 17);
      this.shocks.spawn(e.x, e.y, e.r * 4, rgba('#ff5d7a', 0.9), 0.6, 4);
      this.shake.add(10, 0.45);
      sfx.boss();
    }

    // it walks the perimeter and squeezes inward as the fight drags on
    e.bossAng += dt * (0.3 + e.bossPhase * 0.14) * speedBoost;
    const targetR = e.standoff * (1 - e.bossPhase * 0.11);
    const tx = this.cx + Math.cos(e.bossAng) * targetR;
    const ty = this.cy + Math.sin(e.bossAng) * targetR;
    const ease = 2.2 + e.bossPhase * 0.9;
    e.x += (tx - e.x) * Math.min(1, dt * ease);
    e.y += (ty - e.y) * Math.min(1, dt * ease);

    // pattern 4 is a held beam: charge, then resolve on the shield
    if (e.bossMode === 4 && e.aim > 0) {
      e.aim += dt / 0.8;
      if (e.aim >= 1) {
        this.resolveBossBeam(e);
        e.aim = 0;
        e.bossMode = 0;
        e.bossCd = 1.5 - d * 0.4;
      }
    }

    e.bossCd -= dt;
    if (e.bossCd <= 0 && e.aim === 0) {
      const pool = e.bossPhase === 0 ? [0, 1, 2]
        : e.bossPhase === 1 ? [0, 1, 2, 3]
          : [0, 3, 4];
      const mode = pool[Math.floor(Math.random() * pool.length)];
      e.bossCd = Math.max(0.85, (1.9 - e.bossPhase * 0.35) - d * 0.35);

      if (mode === 0) {
        // radial ring, thrown off-axis so a parked shield eats only a slice
        const n = (e.bossPhase === 0 ? 10 : 14) + (e.bossPhase === 2 ? 2 : 0);
        const off = rand(0, TAU);
        for (let i = 0; i < n; i++) {
          const a = off + (i / n) * TAU;
          this.spawnBullet(e.x, e.y, Math.cos(a), Math.sin(a), 112 + d * 46, true, e.r * 0.2);
        }
        this.shocks.spawn(e.x, e.y, e.r * 3, rgba(lv.biome.enemy, 0.9), 0.45, 3);
      } else if (mode === 1) {
        // aimed fan at wherever the gap currently is
        const n = e.bossPhase >= 1 ? 5 : 3;
        const aim = Math.atan2(this.cy - e.y, this.cx - e.x) + this.gapBias(Math.atan2(e.y - this.cy, e.x - this.cx));
        for (let i = 0; i < n; i++) {
          const a = aim + (i - (n - 1) / 2) * 0.15;
          this.spawnBullet(e.x, e.y, Math.cos(a), Math.sin(a), 158 + d * 55, true, e.r * 0.19);
        }
      } else if (mode === 2) {
        for (let i = 0; i < (e.bossPhase >= 1 ? 3 : 2); i++) this.spawnEnemy('drifter');
        this.floaters.spawn(e.x, e.y - e.r - 18, 'SUMMON', lv.biome.enemy, 12);
      } else if (mode === 3) {
        // spiral: three arms, three volleys, each pair offset a little further
        const base = e.bossAng + rand(-0.4, 0.4);
        for (let arm = 0; arm < 3; arm++) {
          const a = base + (arm / 3) * TAU;
          this.spawnBullet(e.x, e.y, Math.cos(a), Math.sin(a), 128 + d * 40, true, e.r * 0.18);
          const a2 = a + 0.34;
          this.spawnBullet(e.x, e.y, Math.cos(a2), Math.sin(a2), 128 + d * 40, true, e.r * 0.18);
        }
        this.shocks.spawn(e.x, e.y, e.r * 3.4, rgba(lv.biome.accent, 0.8), 0.5, 3);
      } else {
        // 4: lance beam — the only attack you must *face*, not dodge
        e.bossMode = 4;
        e.aim = 0.0001;
        this.floaters.spawn(e.x, e.y - e.r - 18, 'LANCE', '#ff5d7a', 13);
      }
      sfx.shoot();
      this.shake.add(3, 0.18);
    }

    // contact damage
    if (dist(e.x, e.y, this.cx, this.cy) < this.coreR + e.r * 0.9) {
      this.damage(2);
    }
  }

  /** the boss aims its fan through whichever side the shield has left open */
  private gapBias(bearing: number): number {
    if (!this.shieldCovers(bearing)) return 0;
    // shield is on the line: peel the shots off toward its nearer edge
    const edge = this.effects.has('wide') ? WIDE_SPAN / 2 : BASE_SPAN / 2;
    const side = angleDiff(bearing, this.angle) >= 0 ? 1 : -1;
    return side * (edge + 0.16);
  }

  /**
   * A charged beam is either stopped by the shield (and paid back with interest)
   * or it punches straight into the core. It is the one boss attack where the
   * correct read is "turn to face it", which is why it only shows up late.
   */
  private resolveBossBeam(e: Enemy) {
    const a = Math.atan2(this.cy - e.y, this.cx - e.x);
    const bearing = Math.atan2(e.y - this.cy, e.x - this.cx);
    const bx = this.cx + Math.cos(bearing) * this.shieldR;
    const by = this.cy + Math.sin(bearing) * this.shieldR;
    if (this.shieldCovers(bearing)) {
      // perfect block: bounce a heavy round back at it
      this.spawnBullet(bx, by, -Math.cos(a), -Math.sin(a), 320, false, this.R * 0.05, 3);
      this.shocks.spawn(bx, by, this.R * 0.5, rgba('#ffffff', 0.95), 0.4, 4);
      this.particles.burst(bx, by, 22, {
        color: ['#ffffff', this.level!.biome.accent2], speed: 280, life: 0.4, size: 3,
        dir: a + Math.PI, spread: 0.8,
      });
      this.score += Math.round(120 * this.multiplier());
      this.charge = Math.min(1, this.charge + 0.2);
      this.floaters.spawn(this.cx, this.cy - this.coreR - 30, 'BLOCK', this.level!.biome.accent2, 15);
      this.shake.add(6, 0.25);
      sfx.deflect(4);
    } else {
      this.damage(1);
      this.shocks.spawn(this.cx, this.cy, this.R * 0.9, rgba('#ff2d55', 0.9), 0.5, 4);
    }
  }

  private enemyFire(e: Enemy) {
    const d = this.level!.difficulty;
    const aim = Math.atan2(this.cy - e.y, this.cx - e.x);
    const bearing = Math.atan2(e.y - this.cy, e.x - this.cx);
    if (e.kind === 'shooter') {
      // nudged off the exact radius so a parked shield does not eat the whole
      // stream: the shots arrive where the arc is not
      const bias = this.shieldCovers(bearing) ? this.gapBias(bearing) * 0.7 : 0;
      this.spawnBullet(e.x, e.y, Math.cos(aim + bias), Math.sin(aim + bias), 158 + d * 78, true, this.R * 0.035);
      e.fireCd = 1.9 - d * 0.85;
    } else if (e.kind === 'spinner') {
      // curving bolts: they drift off the straight line on the way in, so the
      // intercept has to be re-read instead of memorised
      const curve = d > 0.45 ? 0.55 : 0;
      for (let i = -1; i <= 1; i++) {
        const a = aim + i * 0.26;
        this.spawnBullet(e.x, e.y, Math.cos(a), Math.sin(a), 146 + d * 62, true, this.R * 0.033, 1, {
          curve: curve * (i === 0 ? 1 : -0.6),
        });
      }
      e.fireCd = 2.2 - d * 0.7;
    } else if (e.kind === 'tank') {
      // a heavy three-round burst: one arc sweep is not enough to clear it
      for (let i = 0; i < 3; i++) {
        const a = aim + (i - 1) * 0.09;
        this.spawnBullet(e.x, e.y, Math.cos(a), Math.sin(a), 118 + d * 44, true, this.R * 0.055);
      }
      e.fireCd = 2.6 - d * 0.6;
    } else if (e.kind === 'lancer') {
      // fast, flat and it goes straight through the first thing it hits: a
      // returned lance is worth two kills
      this.spawnBullet(e.x, e.y, Math.cos(aim), Math.sin(aim), 430 + d * 70, true, this.R * 0.03, 1, {
        pierce: 1,
      });
      this.shocks.spawn(e.x, e.y, e.r * 2.6, rgba('#ffffff', 0.8), 0.3, 2);
    }
    sfx.shoot();
  }

  private spawnBullet(
    x: number, y: number, dx: number, dy: number,
    speed: number, hostile: boolean, r: number, dmg = 1,
    opts: { pierce?: number; curve?: number } = {},
  ) {
    const lv = this.level!;
    const curve = opts.curve ?? 0;
    // aim the launch velocity along the curve's first step so a bending shot
    // still starts out pointing where it was aimed
    if (curve) {
      const a = Math.atan2(dy, dx) + curve * 0.12;
      dx = Math.cos(a);
      dy = Math.sin(a);
    }
    this.bullets.push({
      x, y, px: x, py: y,
      vx: dx * speed, vy: dy * speed,
      r,
      hostile,
      friendly: !hostile,
      color: hostile ? lv.biome.enemy : lv.biome.accent2,
      dmg,
      life: 6,
      pierce: opts.pierce ?? 0,
      curve,
      trail: [x, y],
      spin: rand(0, TAU),
    });
  }

  private killEnemy(e: Enemy, scored: boolean) {
    if (e.dead) return;
    e.dead = true;
    if (e.kind === 'boss') this.bossKilled = true;
    const lv = this.level!;

    // a splitter comes apart into a pair of shards that keep coming: the kill
    // is the easy half, the cleanup is the point
    if (e.kind === 'splitter' && scored) {
      const a = Math.atan2(e.y - this.cy, e.x - this.cx);
      for (let i = 0; i < 2; i++) {
        const off = a + (i === 0 ? -0.55 : 0.55);
        this.spawnEnemy('drifter', {
          x: this.cx + Math.cos(off) * this.R * 0.78,
          y: this.cy + Math.sin(off) * this.R * 0.78,
        });
      }
      this.floaters.spawn(e.x, e.y - e.r - 10, 'SPLIT', lv.biome.enemy, 12);
    }
    this.particles.burst(e.x, e.y, e.kind === 'boss' ? 90 : 16, {
      color: [lv.biome.enemy, '#ffffff', lv.biome.accent],
      speed: e.kind === 'boss' ? 420 : 220,
      life: 0.7,
      size: e.kind === 'boss' ? 4.5 : 3,
    });
    this.shocks.spawn(e.x, e.y, e.r * (e.kind === 'boss' ? 9 : 3.5), rgba(lv.biome.enemy, 0.9), 0.5, 3);
    this.shake.add(e.kind === 'boss' ? 22 : 4, e.kind === 'boss' ? 0.9 : 0.2);
    sfx.explode();

    if (scored) {
      const mult = this.multiplier();
      const pts = Math.round((e.kind === 'boss' ? 900 : 60) * mult);
      this.score += pts;
      this.floaters.spawn(e.x, e.y - e.r, `+${pts}`, '#ffffff', e.kind === 'boss' ? 22 : 14);
      if (e.kind === 'boss') {
        this.pulse = 1;
        for (let i = 0; i < 3; i++) this.dropPickup(e.x, e.y, true);
      } else if (Math.random() < 0.15) {
        this.dropPickup(e.x, e.y);
      }
    }
  }

  /* ---------------- bullets ---------------- */

  private updateBullets(dt: number, span: number) {
    const lv = this.level!;
    const halfSpan = span / 2;
    const band = this.shieldThick * 0.5 + 6;
    const twinOffset = this.effects.has('twin') ? Math.PI : 0;

    for (const b of this.bullets) {
      b.px = b.x;
      b.py = b.y;
      if (b.curve) {
        const turn = b.curve * dt;
        const c = Math.cos(turn);
        const s = Math.sin(turn);
        const vx = b.vx * c - b.vy * s;
        const vy = b.vx * s + b.vy * c;
        b.vx = vx;
        b.vy = vy;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      b.spin += dt * 3;

      if (b.hostile) {
        // swept test against both shield arcs
        const steps = 2;
        for (let s = 1; s <= steps; s++) {
          if (!b.hostile) break;
          const t = s / steps;
          const sx = b.px + (b.x - b.px) * t;
          const sy = b.py + (b.y - b.py) * t;
          const dx = sx - this.cx;
          const dy = sy - this.cy;
          const dd = Math.hypot(dx, dy);
          if (Math.abs(dd - this.shieldR) > band + b.r) continue;
          const a = Math.atan2(dy, dx);
          let hit = false;
          if (Math.abs(angleDiff(a, this.angle)) < halfSpan) hit = true;
          if (!hit && twinOffset && Math.abs(angleDiff(a, this.angle + twinOffset)) < halfSpan) hit = true;
          if (hit) {
            this.deflect(b, sx, sy, a);
            break;
          }
        }

        if (b.hostile && b.life > 0) {
          // core hit
          if (dist(b.x, b.y, this.cx, this.cy) < this.coreR + b.r * 0.8) {
            this.damage(b.dmg);
            this.particles.burst(b.x, b.y, 12, { color: ['#ff5d7a', '#ffffff'], speed: 180, life: 0.4, size: 2.6 });
            b.life = 0;
          }
          // leave the arena
          if (dist(b.x, b.y, this.cx, this.cy) > this.R * 1.5) b.life = 0;
        }
      } else if (b.friendly) {
        for (const e of this.enemies) {
          if (e.dead) continue;
          if (dist(b.x, b.y, e.x, e.y) < e.r + b.r) {
            e.hp -= b.dmg;
            e.flash = 1;
            this.particles.burst(b.x, b.y, 10, {
              color: [lv.biome.accent2, '#ffffff'],
              speed: 200, life: 0.35, size: 2.6,
            });
            sfx.enemyHit();
            this.shocks.spawn(b.x, b.y, e.r * 1.8, rgba('#ffffff', 0.7), 0.25, 2);
            if (e.hp <= 0) {
              this.killEnemy(e, true);
            } else {
              this.shake.add(2, 0.1);
            }
            if (b.pierce > 0) {
              b.pierce--;
              b.dmg *= 0.75;
            } else {
              b.life = 0;
            }
            break;
          }
        }
        if (dist(b.x, b.y, this.cx, this.cy) > this.R * 1.45) b.life = 0;
      }

      // trail
      b.trail.push(b.x, b.y);
      if (b.trail.length > 16) b.trail.splice(0, 2);
    }

    this.bullets = this.bullets.filter((b) => b.life > 0);
  }

  private deflect(b: Bullet, hx: number, hy: number, angle: number) {
    const lv = this.level!;
    const dx = hx - this.cx;
    const dy = hy - this.cy;
    const dd = Math.hypot(dx, dy) || 1;
    const nx = dx / dd;
    const ny = dy / dd;

    // reflect across the radial normal, then bend the result toward where the
    // shield points: aiming has to matter, or enemies that never shoot become
    // unkillable and the whole loop is decided by geometry instead of skill
    const dot = b.vx * nx + b.vy * ny;
    let rx = b.vx - 2 * dot * nx;
    let ry = b.vy - 2 * dot * ny;

    const bounceLen = Math.hypot(rx, ry) || 1;
    const ax = Math.cos(this.angle);
    const ay = Math.sin(this.angle);
    const mixX = (rx / bounceLen) * (1 - AIM_BLEND) + ax * AIM_BLEND;
    const mixY = (ry / bounceLen) * (1 - AIM_BLEND) + ay * AIM_BLEND;
    const mixLen = Math.hypot(mixX, mixY) || 1;
    rx = (mixX / mixLen) * bounceLen;
    ry = (mixY / mixLen) * bounceLen;

    const over = this.overcharge > 0;
    const speed = Math.hypot(rx, ry) * (over ? 2.05 : 1.48);
    const rl = Math.hypot(rx, ry) || 1;
    b.vx = (rx / rl) * speed;
    b.vy = (ry / rl) * speed;
    b.hostile = false;
    b.friendly = true;
    b.color = lv.biome.accent2;
    b.r = Math.max(b.r * 1.12, this.R * 0.038);
    b.dmg = over ? 2 : 1;
    b.pierce = over ? 1 : 0;
    b.curve = 0;
    b.life = 4;

    this.combo += 1;
    this.comboTimer = COMBO_WINDOW;
    this.maxCombo = Math.max(this.maxCombo, Math.floor(this.combo));
    const mult = this.multiplier();
    this.score += Math.round(12 * mult);

    if (!over) {
      this.charge = Math.min(1, this.charge + CHARGE_PER_DEFLECT);
      if (this.charge >= 1) {
        this.overcharge = OVERCHARGE_TIME;
        this.pulse = 1;
        this.shocks.spawn(this.cx, this.cy, this.R * 1.3, rgba(lv.biome.accent2, 1), 0.8, 5);
        this.floaters.spawn(this.cx, this.cy - this.R * 0.42, 'OVERCHARGE', lv.biome.accent2, 20);
        sfx.nova();
      }
    }

    this.shieldFlash = 1;
    this.shake.add(2.4, 0.14);
    this.particles.burst(hx, hy, 9, {
      color: [lv.biome.accent2, '#ffffff'],
      speed: 190, life: 0.34, size: 2.6,
      dir: angle, spread: 1.5,
    });
    this.shocks.spawn(hx, hy, this.R * 0.16, rgba(lv.biome.accent2, 0.85), 0.24, 2);
    sfx.deflect(Math.floor(this.combo));
  }

  /* ---------------- shield combat ---------------- */

  /**
   * The shield is a wall, not just a mirror: anything that physically touches
   * the arc gets shoved back out. This is the answer to enemies that never
   * shoot — drifters walking in, and a charger mid-dash.
   */
  private tryParry(e: Enemy, d: number) {
    if (e.parryCd > 0) return;
    const reach = this.shieldThick * 0.5 + e.r + 6;
    if (Math.abs(d - this.shieldR) > reach) return;

    const a = Math.atan2(e.y - this.cy, e.x - this.cx);
    const span = this.effects.has('wide') ? WIDE_SPAN : BASE_SPAN;
    if (Math.abs(angleDiff(a, this.angle)) > span / 2) return;

    e.parryCd = PARRY_CD;
    e.flash = 1;
    e.hp -= this.overcharge > 0 ? 2 : 1;

    const push = e.kind === 'boss' ? 0 : 26;
    if (push) {
      e.x += ((e.x - this.cx) / d) * push;
      e.y += ((e.y - this.cy) / d) * push;
    }
    if (e.kind === 'charger') {
      // a parried charge is cancelled: it has to wind up all over again
      e.state = 'hold';
      e.stateT = 0;
      e.fireCd = 1.0;
    }

    this.combo += 1;
    this.comboTimer = COMBO_WINDOW;
    this.maxCombo = Math.max(this.maxCombo, Math.floor(this.combo));
    this.score += Math.round(20 * this.multiplier());
    this.charge = Math.min(1, this.charge + CHARGE_PER_DEFLECT * 1.6);
    this.shieldFlash = 1;
    this.shake.add(e.kind === 'boss' ? 7 : 3, 0.16);
    this.particles.burst(e.x, e.y, e.kind === 'boss' ? 22 : 12, {
      color: ['#ffffff', this.level!.biome.accent2],
      speed: 190, life: 0.4, size: 2.6, dir: a + Math.PI, spread: 1.1,
    });
    this.shocks.spawn(e.x, e.y, e.r * 2.4, rgba('#ffffff', 0.75), 0.3, 2);
    sfx.enemyHit();

    if (e.hp <= 0) this.killEnemy(e, true);
  }

  /**
   * Active ability: a short outward slam along the arc. Clears every enemy and
   * round in front of the shield, interrupts a charging enemy and knocks the
   * pack back. Contact-scaled — the boss takes one hit, chaff dies.
   */
  shieldBash(): boolean {
    if (this.mode !== 'playing' || this.bashCd > 0) return false;
    this.bashCd = BASH_CD;
    this.bashAnim = 1;

    const lv = this.level!;
    const span = this.effects.has('wide') ? WIDE_SPAN : BASE_SPAN;
    const half = span / 2 + BASH_ARC;
    const reach = this.shieldR + this.R * BASH_REACH;
    let hits = 0;

    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - this.cx, e.y - this.cy) || 1;
      if (d - e.r > reach) continue;
      const a = Math.atan2(e.y - this.cy, e.x - this.cx);
      if (Math.abs(angleDiff(a, this.angle)) > half) continue;

      hits++;
      e.flash = 1;
      e.parryCd = PARRY_CD;
      e.hp -= e.kind === 'boss' ? 1 : BASH_DMG;
      if (e.kind !== 'boss') {
        e.x += ((e.x - this.cx) / d) * 46;
        e.y += ((e.y - this.cy) / d) * 46;
      }
      if (e.kind === 'charger') {
        e.state = 'hold';
        e.stateT = 0;
        e.fireCd = 1.2;
      }
      this.particles.burst(e.x, e.y, 14, {
        color: ['#ffffff', lv.biome.accent2], speed: 240, life: 0.4, size: 3,
        dir: a, spread: 0.9,
      });
      if (e.hp <= 0) this.killEnemy(e, true);
    }

    // it swats incoming fire too, so it doubles as a panic button
    for (const b of this.bullets) {
      if (!b.hostile) continue;
      const d = Math.hypot(b.x - this.cx, b.y - this.cy);
      if (d > reach) continue;
      const a = Math.atan2(b.y - this.cy, b.x - this.cx);
      if (Math.abs(angleDiff(a, this.angle)) > half) continue;
      this.deflect(b, b.x, b.y, a);
    }

    const sx = this.cx + Math.cos(this.angle) * this.shieldR;
    const sy = this.cy + Math.sin(this.angle) * this.shieldR;
    this.shocks.spawn(sx, sy, this.R * 0.5, rgba(lv.biome.accent2, 0.95), 0.4, 4);
    this.particles.burst(sx, sy, 18, {
      color: [lv.biome.accent2, '#ffffff'], speed: 300, life: 0.34, size: 2.8,
      dir: this.angle, spread: 1.0,
    });
    this.shake.add(5, 0.2);
    this.charge = Math.min(1, this.charge + BASH_CHARGE);
    sfx.bash();
    if (hits) {
      this.floaters.spawn(this.cx, this.cy - this.coreR - 34, `BASH ×${hits}`, lv.biome.accent2, 15);
    }
    return true;
  }

  /* ---------------- damaging ---------------- */

  private damage(amount: number) {
    if (this.invuln > 0 || this.mode !== 'playing') return;
    this.hearts -= amount;
    this.hits += 1;
    this.invuln = Math.max(0.7, INVULN - this.level!.difficulty * 0.35);
    this.damageFlash = 1;
    this.combo = 0;
    this.comboTimer = 0;
    this.charge = Math.max(0, this.charge - 0.35);
    this.shake.add(16, 0.5);
    const lv = this.level!;
    this.shocks.spawn(this.cx, this.cy, this.R * 1.4, rgba('#ff2d55', 0.95), 0.55, 5);
    this.particles.burst(this.cx, this.cy, 30, {
      color: ['#ff2d55', '#ff8fa3', '#ffffff'],
      speed: 300, life: 0.6, size: 3.2,
    });
    sfx.damage();

    if (navigator.vibrate) {
      try { navigator.vibrate(70); } catch { /* ignore */ }
    }

    if (this.hearts <= 0) {
      this.hearts = 0;
      this.mode = 'dead';
      this.pulse = 1;
      this.bullets = [];
      sfx.lose();
      this.onDead(this.result(false));
    }
  }

  private finishLevel(victory: boolean) {
    if (this.mode !== 'playing' && this.mode !== 'clear') return;
    this.mode = 'clear';
    const lv = this.level!;
    const bonus = 900 + this.hearts * 260;
    this.score += bonus;
    this.floaters.spawn(this.cx, this.cy - this.R * 0.3, `+${bonus}`, '#ffffff', 22);
    this.pulse = 1;
    this.shocks.spawn(this.cx, this.cy, this.R * 1.6, rgba(lv.biome.accent2, 1), 0.9, 5);
    this.particles.burst(this.cx, this.cy, 70, {
      color: [lv.biome.accent, lv.biome.accent2, '#ffffff'],
      speed: 380, life: 1.1, size: 3.4,
    });
    sfx.win();
    this.onClear(this.result(victory));
  }

  private result(victory: boolean): LevelResult {
    const stars = victory ? (this.hits === 0 ? 3 : this.hits === 1 ? 2 : 1) : 0;
    return {
      level: this.level?.index ?? 1,
      score: this.score,
      stars,
      hits: this.hits,
      maxCombo: this.maxCombo,
      time: this.levelTime,
      victory,
    };
  }

  multiplier(): number {
    return Math.min(8, 1 + Math.floor(this.combo / 4));
  }

  /* ---------------- pickups ---------------- */

  private dropPickup(x: number, y: number, force = false) {
    const table: PowerId[] = ['wide', 'slow', 'twin', 'heal', 'nova', 'wide', 'slow', 'nova'];
    const type = table[Math.floor(Math.random() * table.length)];
    if (!force && this.hearts >= MAX_HEARTS && type === 'heal') return;
    const a = rand(0, TAU);
    const sp = rand(20, 60);
    this.pickups.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      type, t: 0, life: 12,
    });
  }

  private updatePickups(dt: number) {
    for (const p of this.pickups) {
      p.t += dt;
      p.life -= dt;
      const dx = this.cx - p.x;
      const dy = this.cy - p.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < this.R * 0.42) {
        const pull = 260 / d;
        p.vx += (dx / d) * pull * dt * 8;
        p.vy += (dy / d) * pull * dt * 8;
      }
      p.vx *= Math.pow(0.96, dt * 60);
      p.vy *= Math.pow(0.96, dt * 60);
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (d < this.coreR + this.R * 0.075) {
        this.applyPower(p.type);
        p.life = 0;
      }
    }
    this.pickups = this.pickups.filter((p) => p.life > 0);
  }

  private applyPower(type: PowerId) {
    const lv = this.level!;
    sfx.pickup();
    this.floaters.spawn(this.cx, this.cy - this.coreR - 20, POWER_LABEL[type], POWER_COLOR[type], 15);
    this.shocks.spawn(this.cx, this.cy, this.R * 0.9, rgba(POWER_COLOR[type], 0.9), 0.45, 3);
    this.particles.burst(this.cx, this.cy, 18, {
      color: [POWER_COLOR[type], '#ffffff'], speed: 200, life: 0.5, size: 2.8,
    });

    if (type === 'heal') {
      this.hearts = Math.min(MAX_HEARTS, this.hearts + 1);
      return;
    }
    if (type === 'nova') {
      let killed = 0;
      for (const b of this.bullets) if (b.hostile) b.life = 0;
      for (const e of this.enemies) {
        if (e.dead) continue;
        e.hp -= 2;
        e.flash = 1;
        if (e.hp <= 0) { this.killEnemy(e, true); killed++; }
      }
      this.shocks.spawn(this.cx, this.cy, this.R * 1.5, rgba('#fbbf24', 1), 0.7, 6);
      this.pulse = 1;
      this.shake.add(10, 0.4);
      sfx.nova();
      return;
    }
    this.effects.set(type, POWER_TIME[type]);
    void lv;
  }

  /* ---------------- HUD ---------------- */

  hud(): HudState {
    const lv = this.level;
    const total = this.waveStates.reduce((n, w) => n + w.wave.count, 0) || 1;
    const spawned = this.waveStates.reduce((n, w) => n + Math.min(w.spawned, w.wave.count), 0);
    const effects: HudState['effects'] = [];
    for (const [id, t] of this.effects) effects.push({ id, t, max: POWER_TIME[id] });
    return {
      level: lv?.index ?? 0,
      levelName: lv?.name ?? '',
      biome: lv?.biome.name ?? '',
      hearts: this.hearts,
      maxHearts: MAX_HEARTS,
      score: this.score,
      combo: Math.floor(this.combo),
      multiplier: this.multiplier(),
      charge: this.charge,
      overcharged: this.overcharge > 0,
      progress: spawned / total,
      bossHp: this.boss ? Math.max(0, this.boss.hp / this.boss.maxHp) : 0,
      bossVisible: !!this.boss,
      bashCd: this.bashCd,
      bashReady: this.bashCd <= 0,
      effects,
    };
  }

  /* ---------------- render ---------------- */

  renderAttract(ctx: CanvasRenderingContext2D, dt: number) {
    this.drift += dt;
    const lv = buildLevel(1);
    const t = this.drift;
    this.bg.update(dt);
    this.bg.draw(ctx, lv.biome, 0.4 + Math.sin(t * 0.8) * 0.2, 0.5);

    const sr = this.shieldR * 0.86;
    this.bg.drawArena(ctx, lv.biome, sr, 0.35);

    // twin shields sweeping in opposite directions
    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'lighter';
    const sweep: [number, number, number][] = [
      [t * 0.55, 1.0, 0.5],
      [Math.PI - t * 0.38, 1.0, 0.28],
    ];
    for (const [a, span, alpha] of sweep) {
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, sr, a, a + span);
      ctx.strokeStyle = rgba(lv.biome.accent2, alpha);
      ctx.lineWidth = this.shieldThick * 0.75;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, sr, a, a + span);
      ctx.strokeStyle = rgba(lv.biome.accent2, alpha * 0.3);
      ctx.lineWidth = this.shieldThick * 2.4;
      ctx.stroke();
    }
    ctx.restore();

    // shards drifting in from the edge
    for (let i = 0; i < 5; i++) {
      const a = t * (0.22 + i * 0.045) + (i / 5) * TAU;
      const rr = sr * (1.06 + (i % 2) * 0.09);
      const x = this.cx + Math.cos(a) * rr;
      const y = this.cy + Math.sin(a) * rr;
      drawGlow(ctx, lv.biome.enemy, x, y, this.R * 0.055, 0.45);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(a * 2.4);
      ctx.beginPath();
      const s = this.R * 0.032;
      ctx.moveTo(0, -s); ctx.lineTo(s * 0.72, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.72, 0);
      ctx.closePath();
      ctx.strokeStyle = rgba(lv.biome.enemy, 0.9);
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    if (Math.random() < dt * 9) {
      const a = Math.random() * TAU;
      const rr = sr * (0.98 + Math.random() * 0.12);
      this.particles.spawn({
        x: this.cx + Math.cos(a) * rr,
        y: this.cy + Math.sin(a) * rr,
        vx: Math.cos(a) * rand(20, 60),
        vy: Math.sin(a) * rand(20, 60),
        life: rand(0.5, 1.1),
        size: rand(1.6, 3.4),
        color: Math.random() < 0.5 ? lv.biome.accent2 : lv.biome.accent,
      });
    }
    this.particles.update(dt, 1);
    this.particles.draw(ctx);
    this.shocks.update(dt, 1);
    this.shocks.draw(ctx);

    this.drawCore(ctx, lv.biome.core, lv.biome.accent, 0.5 + Math.sin(t * 1.6) * 0.5);
    this.bg.drawVignette(ctx, this.w, this.h, 0.72);
  }

  render(ctx: CanvasRenderingContext2D) {
    const lv = this.level;
    if (!lv) {
      this.renderAttract(ctx, 1 / 60);
      return;
    }
    const biome = lv.biome;

    this.bg.draw(ctx, biome, this.pulse, 1);

    ctx.save();
    ctx.translate(this.shake.offsetX, this.shake.offsetY);

    this.bg.drawArena(ctx, biome, this.shieldR, this.pulse);

    this.drawPickups(ctx);
    this.drawEnemies(ctx, biome);
    this.drawBullets(ctx, biome);
    this.drawShields(ctx, biome);
    this.drawCore(ctx, biome.core, biome.accent, this.pulse);

    this.particles.draw(ctx);
    this.shocks.draw(ctx);
    this.floaters.draw(ctx);

    ctx.restore();

    if (this.slowVisual > 0.05) {
      ctx.fillStyle = rgba('#3b82f6', this.slowVisual * 0.07);
      ctx.fillRect(0, 0, this.w, this.h);
    }

    this.bg.drawVignette(ctx, this.w, this.h, 0.62 + (1 - clamp(this.hearts / START_HEARTS, 0, 1)) * 0.22);

    if (this.damageFlash > 0) {
      ctx.fillStyle = rgba('#ff2d55', this.damageFlash * 0.3);
      ctx.fillRect(0, 0, this.w, this.h);
    }
  }

  private drawCore(ctx: CanvasRenderingContext2D, color: string, accent: string, pulse: number) {
    const { cx, cy } = this;
    const r = this.coreR;
    const t = this.bg.time;
    const inv = this.invuln > 0 ? (Math.sin(t * 40) > 0 ? 0.35 : 1) : 1;

    drawGlow(ctx, color, cx, cy, r * 5.4, (0.3 + pulse * 0.35) * inv);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = inv;

    const g = ctx.createRadialGradient(cx, cy - r * 0.3, r * 0.1, cx, cy, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.45, color);
    g.addColorStop(1, rgba(accent, 0.35));
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();

    // rotating containment ring
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.55, t * 1.1, t * 1.1 + 2.1);
    ctx.strokeStyle = rgba(color, 0.7);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.55, t * 1.1 + Math.PI, t * 1.1 + Math.PI + 2.1);
    ctx.stroke();

    // satellites
    for (let i = 0; i < 3; i++) {
      const a = t * 1.7 + (i / 3) * TAU;
      const sx = cx + Math.cos(a) * r * 2.15;
      const sy = cy + Math.sin(a) * r * 2.15;
      drawGlow(ctx, accent, sx, sy, r * 0.45, 0.9);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  private drawShields(ctx: CanvasRenderingContext2D, biome: { accent: string; accent2: string; core: string }) {
    const span = this.effects.has('wide') ? WIDE_SPAN : BASE_SPAN;
    const arcs = [this.angle];
    if (this.effects.has('twin')) arcs.push(this.angle + Math.PI);
    const over = this.overcharge > 0;
    const hot = this.shieldFlash;

    ctx.save();
    ctx.lineCap = 'round';

    // bash sweep: a bright arc thrown outward along the shield for a moment
    if (this.bashAnim > 0) {
      const k = this.bashAnim;
      const reach = this.shieldR + this.R * BASH_REACH * (1 - k * 0.35);
      const half = span / 2 + BASH_ARC;
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const r = this.shieldR + (reach - this.shieldR) * (i / 3 + k * 0.34);
        ctx.beginPath();
        ctx.arc(this.cx, this.cy, r, this.angle - half, this.angle + half);
        ctx.strokeStyle = rgba(biome.accent2, 0.5 * k);
        ctx.lineWidth = this.shieldThick * (1.9 - i * 0.4);
        ctx.stroke();
      }
    }

    for (const base of arcs) {
      const a0 = base - span / 2;
      const a1 = base + span / 2;
      const x0 = this.cx + Math.cos(a0) * this.shieldR;
      const y0 = this.cy + Math.sin(a0) * this.shieldR;
      const x1 = this.cx + Math.cos(a1) * this.shieldR;
      const y1 = this.cy + Math.sin(a1) * this.shieldR;

      // outer bloom
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, this.shieldR, a0, a1);
      ctx.strokeStyle = rgba(over ? '#ffffff' : biome.accent2, 0.12 + hot * 0.28);
      ctx.lineWidth = this.shieldThick * 2.7;
      ctx.stroke();

      // body
      const lg = ctx.createLinearGradient(x0, y0, x1, y1);
      lg.addColorStop(0, rgba(biome.accent, 0.75));
      lg.addColorStop(0.5, rgba(over ? '#ffffff' : biome.core, 0.98));
      lg.addColorStop(1, rgba(biome.accent, 0.75));
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, this.shieldR, a0, a1);
      ctx.strokeStyle = lg;
      ctx.lineWidth = this.shieldThick;
      ctx.stroke();

      // hot inner line
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, this.shieldR - this.shieldThick * 0.42, a0 + 0.02, a1 - 0.02);
      ctx.strokeStyle = rgba('#ffffff', 0.55 + hot * 0.45);
      ctx.lineWidth = Math.max(1.2, this.shieldThick * 0.18);
      ctx.stroke();

      // energy ticks inside the arc
      const n = Math.max(4, Math.floor(span * 7));
      for (let i = 0; i <= n; i++) {
        const a = a0 + (i / n) * span;
        const inner = this.shieldR - this.shieldThick * 0.9;
        const outer = this.shieldR + this.shieldThick * 0.9;
        ctx.beginPath();
        ctx.moveTo(this.cx + Math.cos(a) * inner, this.cy + Math.sin(a) * inner);
        ctx.lineTo(this.cx + Math.cos(a) * outer, this.cy + Math.sin(a) * outer);
        ctx.strokeStyle = rgba(biome.accent2, 0.18 + Math.sin(this.bg.time * 6 + i) * 0.08);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // emitters
      for (const a of [a0, a1]) {
        const x = this.cx + Math.cos(a) * this.shieldR;
        const y = this.cy + Math.sin(a) * this.shieldR;
        drawGlow(ctx, over ? '#ffffff' : biome.core, x, y, this.shieldThick * 1.6, 0.85);
      }
    }
    ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
  }

  private drawBullets(ctx: CanvasRenderingContext2D, biome: { accent2: string }) {
    for (const b of this.bullets) {
      const col = b.hostile ? b.color : b.color;
      // trail
      const tr = b.trail;
      if (tr.length >= 6) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        for (let i = 0; i < tr.length - 3; i += 2) {
          const k = i / (tr.length - 2);
          ctx.beginPath();
          ctx.moveTo(tr[i], tr[i + 1]);
          ctx.lineTo(tr[i + 2], tr[i + 3]);
          ctx.strokeStyle = rgba(col, k * 0.4);
          ctx.lineWidth = b.r * 1.5 * k + 0.5;
          ctx.stroke();
        }
        ctx.restore();
      }
      drawGlow(ctx, col, b.x, b.y, b.r * 4.2, 0.55);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(b.x, b.y);
      ctx.rotate(b.spin);
      ctx.beginPath();
      if (b.hostile) {
        // shard
        ctx.moveTo(0, -b.r);
        ctx.lineTo(b.r * 0.72, 0);
        ctx.lineTo(0, b.r);
        ctx.lineTo(-b.r * 0.72, 0);
        ctx.closePath();
      } else {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU;
          const rr = i % 2 === 0 ? b.r * 1.25 : b.r * 0.55;
          const px = Math.cos(a) * rr;
          const py = Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }
      ctx.fillStyle = b.hostile ? rgba(col, 0.95) : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = rgba('#ffffff', 0.85);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }
    void biome;
  }

  private drawEnemies(ctx: CanvasRenderingContext2D, biome: { enemy: string; accent: string; bg: string }) {
    for (const e of this.enemies) {
      if (e.dead) continue;
      const col = e.flash > 0 ? '#ffffff' : biome.enemy;
      drawGlow(
        ctx, col, e.x, e.y,
        e.r * (e.kind === 'boss' ? 2.6 : 3.1),
        e.kind === 'boss' ? 0.4 : 0.36,
      );

      // ---- world-space telegraphs: everything here is a promise, not damage ----
      const dCore = Math.hypot(e.x - this.cx, e.y - this.cy) || 1;

      // a sniper paints the exact line it is about to fire down
      if (e.kind === 'lancer' && e.aim > 0) {
        const k = Math.min(1, e.aim);
        ctx.save();
        ctx.setLineDash([6, 7]);
        ctx.lineDashOffset = -e.t * 90;
        ctx.strokeStyle = rgba('#ffffff', 0.15 + k * 0.65);
        ctx.lineWidth = 1 + k * 2.2;
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(this.cx, this.cy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // the boss's lance beam: same idea, much louder
      if (e.kind === 'boss' && e.bossMode === 4 && e.aim > 0) {
        const k = Math.min(1, e.aim);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = rgba('#ff5d7a', 0.2 + k * 0.55);
        ctx.lineWidth = 2 + k * 9;
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(this.cx, this.cy);
        ctx.stroke();
        ctx.strokeStyle = rgba('#ffffff', k * 0.8);
        ctx.lineWidth = 1 + k * 2;
        ctx.stroke();
        ctx.restore();
      }

      // squad volley: a shrinking ring that lands on the same frame as a partner's
      if (e.volley > 0) {
        const k = clamp(1 - e.volley / VOLLEY_TELEGRAPH, 0, 1);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = rgba('#ffffff', 0.25 + k * 0.6);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (2.4 - k * 1.0), 0, TAU);
        ctx.stroke();
        ctx.restore();
      }

      // repositioning: show which way it is swinging, so a flank is fair
      if (e.flankCd > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = rgba(biome.accent, 0.5);
        ctx.lineWidth = 1.6;
        const a0 = Math.atan2(e.y - this.cy, e.x - this.cx);
        const dir = Math.sign(angleDiff(e.slot, a0)) || 1;
        ctx.beginPath();
        ctx.arc(this.cx, this.cy, dCore, a0, a0 + dir * 0.34, dir < 0);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(e.x, e.y);

      if (e.kind === 'charger' && e.state === 'dash' && e.stateT < 0.62) {
        const k = 1 - e.stateT / 0.62;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.beginPath();
        ctx.arc(0, 0, e.r * (1.5 + (1 - k) * 1.6), 0, TAU);
        ctx.strokeStyle = rgba('#ffffff', k * 0.8);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      ctx.rotate(e.rot * (e.kind === 'spinner' ? 1 : 0.2));
      ctx.beginPath();
      const r = e.r;
      switch (e.kind) {
        case 'drifter':
          ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0); ctx.closePath();
          break;
        case 'shooter': {
          const a = Math.atan2(this.cy - e.y, this.cx - e.x) - e.rot * 0.2;
          ctx.rotate(a);
          ctx.moveTo(r, 0); ctx.lineTo(-r * 0.8, r * 0.82); ctx.lineTo(-r * 0.35, 0); ctx.lineTo(-r * 0.8, -r * 0.82);
          ctx.closePath();
          break;
        }
        case 'lancer': {
          // a long needle: reads instantly as "this one shoots from far away"
          const a = Math.atan2(this.cy - e.y, this.cx - e.x) - e.rot * 0.2;
          ctx.rotate(a);
          ctx.moveTo(r * 1.7, 0);
          ctx.lineTo(r * 0.1, r * 0.66);
          ctx.lineTo(-r * 0.8, r * 0.3);
          ctx.lineTo(-r * 0.8, -r * 0.3);
          ctx.lineTo(r * 0.1, -r * 0.66);
          ctx.closePath();
          break;
        }
        case 'splitter': {
          ctx.moveTo(-r * 0.95, -r * 0.86);
          ctx.lineTo(-r * 0.2, -r * 0.74);
          ctx.lineTo(-r * 0.2, r * 0.74);
          ctx.lineTo(-r * 0.95, r * 0.86);
          ctx.closePath();
          ctx.moveTo(r * 0.2, -r * 0.74);
          ctx.lineTo(r * 0.95, -r * 0.86);
          ctx.lineTo(r * 0.95, r * 0.86);
          ctx.lineTo(r * 0.2, r * 0.74);
          ctx.closePath();
          break;
        }
        case 'charger':
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * TAU;
            const px = Math.cos(a) * r;
            const py = Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
          break;
        case 'spinner':
          for (let i = 0; i < 3; i++) {
            const a = (i / 3) * TAU;
            ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
            ctx.lineTo(Math.cos(a + 1.05) * r * 0.5, Math.sin(a + 1.05) * r * 0.5);
            ctx.lineTo(Math.cos(a + 2.1) * r * 0.5, Math.sin(a + 2.1) * r * 0.5);
            ctx.closePath();
          }
          break;
        case 'tank':
          ctx.rect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
          break;
        case 'boss': {
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * TAU;
            const rr = i % 2 === 0 ? r : r * 0.78;
            const px = Math.cos(a) * rr;
            const py = Math.sin(a) * rr;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.closePath();
          break;
        }
      }
      ctx.fillStyle = rgba(biome.bg, 0.9);
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = e.kind === 'boss' ? 3 : 2;
      ctx.stroke();
      ctx.restore();

      // inner core
      drawGlow(ctx, col, e.x, e.y, e.r * 0.85, 0.95);

      if (e.kind === 'boss') {
        // rotating outer rings
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(0, 0, e.r * (1.25 + i * 0.22), e.rot * (i % 2 ? -1 : 1), e.rot * (i % 2 ? -1 : 1) + 1.7 + i * 0.5);
          ctx.strokeStyle = rgba(e.bossEnraged ? '#ff5d7a' : biome.accent, 0.5 - i * 0.12);
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        // inner core plating so the silhouette reads
        ctx.rotate(-e.rot * 0.55);
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          const px = Math.cos(a) * e.r * 0.5;
          const py = Math.sin(a) * e.r * 0.5;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle = rgba(col, 0.8);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // hp pips for multi-hit enemies
      if (e.maxHp > 1 && e.kind !== 'boss') {
        const pips = e.maxHp;
        for (let i = 0; i < pips; i++) {
          const px = e.x - ((pips - 1) * 6) / 2 + i * 6;
          const py = e.y + e.r + 9;
          ctx.beginPath();
          ctx.arc(px, py, 1.9, 0, TAU);
          ctx.fillStyle = i < e.hp ? rgba(biome.enemy, 0.95) : rgba(biome.enemy, 0.18);
          ctx.fill();
        }
      }
    }
  }

  private drawPickups(ctx: CanvasRenderingContext2D) {
    for (const p of this.pickups) {
      const col = POWER_COLOR[p.type];
      const fade = p.life < 2 ? Math.abs(Math.sin(p.t * 9)) : 1;
      drawGlow(ctx, col, p.x, p.y, this.R * 0.075, 0.55 * fade);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.t * 1.4);
      ctx.globalAlpha = fade;
      const s = this.R * 0.03;
      ctx.beginPath();
      ctx.moveTo(0, -s); ctx.lineTo(s, 0); ctx.lineTo(0, s); ctx.lineTo(-s, 0); ctx.closePath();
      ctx.fillStyle = rgba('#05060d', 0.85);
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 1;
      // glyph
      ctx.fillStyle = col;
      ctx.font = `800 ${Math.round(this.R * 0.026)}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(POWER_LABEL[p.type][0], p.x, p.y + 0.5);
    }
  }
}
