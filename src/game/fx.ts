import { clamp, hexToRgb, rand, TAU, easeOutCubic } from './util';

/* ------------------------------------------------------------------ */
/*  Cached radial-glow sprites                                         */
/*  Drawing a pre-rendered canvas with 'lighter' is ~40x cheaper than   */
/*  shadowBlur and gives the bloom look on phones.                     */
/* ------------------------------------------------------------------ */

const glowCache = new Map<string, HTMLCanvasElement>();
const GLOW_SIZE = 96;

export function glow(color: string): HTMLCanvasElement {
  let c = glowCache.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = GLOW_SIZE;
  const g = c.getContext('2d')!;
  const [r, gg, b] = hexToRgb(color);
  const half = GLOW_SIZE / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(255,255,255,0.95)`);
  grad.addColorStop(0.14, `rgba(${r},${gg},${b},1)`);
  grad.addColorStop(0.42, `rgba(${r},${gg},${b},0.42)`);
  grad.addColorStop(1, `rgba(${r},${gg},${b},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
  glowCache.set(color, c);
  return c;
}

export function drawGlow(
  ctx: CanvasRenderingContext2D,
  color: string,
  x: number,
  y: number,
  radius: number,
  alpha = 1,
  additive = true,
) {
  if (radius <= 0.2 || alpha <= 0.004) return;
  const prev = ctx.globalCompositeOperation;
  const prevA = ctx.globalAlpha;
  if (additive) ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.drawImage(glow(color), x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = prevA;
  ctx.globalCompositeOperation = prev;
}

/* ------------------------------------------------------------------ */
/*  Particles                                                          */
/* ------------------------------------------------------------------ */

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  endSize: number;
  color: string;
  drag: number;
  gravity: number;
  additive: boolean;
}

export class Particles {
  private pool: Particle[] = [];
  private cursor = 0;
  limit: number;

  constructor(limit = 1100) {
    this.limit = limit;
    for (let i = 0; i < limit; i++) {
      this.pool.push({
        active: false,
        x: 0, y: 0, vx: 0, vy: 0,
        life: 0, maxLife: 1,
        size: 1, endSize: 0,
        color: '#fff', drag: 0.9, gravity: 0, additive: true,
      });
    }
  }

  spawn(opts: {
    x: number; y: number;
    vx?: number; vy?: number;
    life?: number; size?: number; endSize?: number;
    color?: string; drag?: number; gravity?: number; additive?: boolean;
  }) {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.limit;
    p.active = true;
    p.x = opts.x;
    p.y = opts.y;
    p.vx = opts.vx ?? 0;
    p.vy = opts.vy ?? 0;
    p.maxLife = p.life = opts.life ?? 0.6;
    p.size = opts.size ?? 3;
    p.endSize = opts.endSize ?? 0;
    p.color = opts.color ?? '#ffffff';
    p.drag = opts.drag ?? 0.94;
    p.gravity = opts.gravity ?? 0;
    p.additive = opts.additive ?? true;
  }

  burst(
    x: number, y: number, count: number, opts: {
      color: string | string[]; speed?: number; life?: number;
      size?: number; spread?: number; dir?: number; gravity?: number; drag?: number;
    },
  ) {
    const colors = Array.isArray(opts.color) ? opts.color : [opts.color];
    const spread = opts.spread ?? TAU;
    const base = opts.dir ?? 0;
    for (let i = 0; i < count; i++) {
      const a = base + rand(-spread / 2, spread / 2);
      const s = (opts.speed ?? 160) * rand(0.35, 1);
      this.spawn({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: (opts.life ?? 0.6) * rand(0.6, 1.2),
        size: (opts.size ?? 3) * rand(0.6, 1.3),
        color: colors[Math.floor(Math.random() * colors.length)],
        gravity: opts.gravity ?? 0,
        drag: opts.drag ?? 0.93,
      });
    }
  }

  update(dt: number, timeScale: number) {
    const d = dt * timeScale;
    for (const p of this.pool) {
      if (!p.active) continue;
      p.life -= d;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy += p.gravity * d;
      const dragF = Math.pow(p.drag, d * 60);
      p.vx *= dragF;
      p.vy *= dragF;
      p.x += p.vx * d;
      p.y += p.vy * d;
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    for (const p of this.pool) {
      if (!p.active) continue;
      const t = p.life / p.maxLife;
      const size = p.endSize + (p.size - p.endSize) * t;
      drawGlow(ctx, p.color, p.x, p.y, size * 2.2, t * t, p.additive);
    }
  }

  clear() {
    for (const p of this.pool) p.active = false;
  }
}

/* ------------------------------------------------------------------ */
/*  Shockwave rings                                                    */
/* ------------------------------------------------------------------ */

interface Wave {
  active: boolean;
  x: number; y: number;
  r: number; maxR: number;
  life: number; maxLife: number;
  color: string; width: number;
}

export class Shockwaves {
  private pool: Wave[] = [];
  private cursor = 0;

  constructor(n = 40) {
    for (let i = 0; i < n; i++) {
      this.pool.push({ active: false, x: 0, y: 0, r: 0, maxR: 0, life: 0, maxLife: 1, color: '#fff', width: 3 });
    }
  }

  spawn(x: number, y: number, maxR: number, color: string, duration = 0.5, width = 3) {
    const w = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    w.active = true;
    w.x = x; w.y = y;
    w.r = 0; w.maxR = maxR;
    w.maxLife = w.life = duration;
    w.color = color; w.width = width;
  }

  update(dt: number, timeScale: number) {
    for (const w of this.pool) {
      if (!w.active) continue;
      w.life -= dt * timeScale;
      if (w.life <= 0) { w.active = false; continue; }
      const t = 1 - w.life / w.maxLife;
      w.r = w.maxR * easeOutCubic(t);
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    const prev = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    for (const w of this.pool) {
      if (!w.active) continue;
      const t = w.life / w.maxLife;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, TAU);
      ctx.strokeStyle = w.color;
      ctx.globalAlpha = t * t;
      ctx.lineWidth = w.width * (0.4 + t);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w.x, w.y, Math.max(0, w.r - w.width * 1.6), 0, TAU);
      ctx.globalAlpha = t * t * 0.4;
      ctx.lineWidth = w.width * 2.6;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = prev;
  }

  clear() {
    for (const w of this.pool) w.active = false;
  }
}

/* ------------------------------------------------------------------ */
/*  Floating score text                                                */
/* ------------------------------------------------------------------ */

interface FloatText {
  active: boolean;
  x: number; y: number; vy: number;
  life: number; maxLife: number;
  text: string; color: string; size: number;
}

export class Floaters {
  private pool: FloatText[] = [];
  private cursor = 0;

  constructor(n = 30) {
    for (let i = 0; i < n; i++) {
      this.pool.push({ active: false, x: 0, y: 0, vy: 0, life: 0, maxLife: 1, text: '', color: '#fff', size: 16 });
    }
  }

  spawn(x: number, y: number, text: string, color: string, size = 16) {
    const f = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    f.active = true;
    f.x = x; f.y = y; f.vy = -46;
    f.maxLife = f.life = 0.95;
    f.text = text; f.color = color; f.size = size;
  }

  update(dt: number, timeScale: number) {
    for (const f of this.pool) {
      if (!f.active) continue;
      f.life -= dt * timeScale;
      if (f.life <= 0) { f.active = false; continue; }
      f.y += f.vy * dt * timeScale;
      f.vy *= Math.pow(0.96, dt * 60);
    }
  }

  draw(ctx: CanvasRenderingContext2D) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of this.pool) {
      if (!f.active) continue;
      const t = f.life / f.maxLife;
      ctx.globalAlpha = Math.min(1, t * 1.8);
      ctx.font = `800 ${f.size}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = f.color;
      ctx.shadowColor = f.color;
      ctx.shadowBlur = 12;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }

  clear() {
    for (const f of this.pool) f.active = false;
  }
}

/* ------------------------------------------------------------------ */
/*  Screen shake                                                       */
/* ------------------------------------------------------------------ */

export class Shake {
  private mag = 0;
  private t = 0;
  offsetX = 0;
  offsetY = 0;

  add(magnitude: number, duration = 0.32) {
    this.mag = Math.max(this.mag, magnitude);
    this.t = Math.max(this.t, duration);
  }

  update(dt: number) {
    if (this.t <= 0) {
      this.offsetX = 0;
      this.offsetY = 0;
      this.mag = 0;
      return;
    }
    this.t -= dt;
    const k = Math.max(0, this.t);
    this.offsetX = rand(-1, 1) * this.mag * k;
    this.offsetY = rand(-1, 1) * this.mag * k;
  }

  reset() {
    this.mag = 0;
    this.t = 0;
    this.offsetX = 0;
    this.offsetY = 0;
  }
}
